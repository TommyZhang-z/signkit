import { lookup } from "node:dns/promises";
import { request } from "node:https";
import ipaddr from "ipaddr.js";
import { z } from "zod";
import { Problem, inspect } from "./pdf";
import { MAX } from "./model";
import { uploadUrl, createMany } from "./backend";

export const nativeFiles = z
  .array(
    z.object({
      download_url: z.string(),
      file_id: z.string().min(1),
      mime_type: z.string().optional(),
      file_name: z.string().optional(),
    }),
  )
  .min(1)
  .max(5);

export function fileTarget(input: string) {
  if (!URL.canParse(input))
    throw new AttachmentUnavailable("invalid_url: Could not retrieve the native attachment.");
  const url = new URL(input);
  const host = url.hostname;
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    !["oaiusercontent.com", "openai.com", "chatgpt.com"].some(
      (domain) => host === domain || host.endsWith("." + domain),
    )
  )
    throw new AttachmentUnavailable(
      "host_rejected: Unsupported attachment host.",
    );
  return url;
}
// Pin the actual connection to the public address we checked. No redirects, cookies or bearer tokens.
async function readFile(input: string, remaining: number, deadline: number) {
  const url = fileTarget(input);
  const results = await lookup(url.hostname, { all: true });
  if (
    !results.length ||
    results.some((r) => ipaddr.process(r.address).range() !== "unicast")
  )
    throw new Error();
  const address = results.find((r) => r.family === 4) ?? results[0];
  return new Promise<Buffer>((resolve, reject) => {
    const req = request(
      {
        hostname: address.address,
        servername: url.hostname,
        headers: { host: url.hostname },
        agent: false,
        path: url.pathname + url.search,
        signal: AbortSignal.timeout(
          Math.min(12000, Math.max(1, deadline - Date.now())),
        ),
      },
      (res) => {
        if (
          res.statusCode !== 200 ||
          Number(res.headers["content-length"]) > remaining
        ) {
          res.destroy();
          reject(
            new AttachmentUnavailable(
              res.statusCode === 200
                ? "size_limit: Maximum 20 MiB combined."
                : "download_http_" + res.statusCode + ": Could not retrieve the native attachment.",
            ),
          );
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("error", reject);
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > remaining)
            res.destroy(
              new AttachmentUnavailable("size_limit: Maximum 20 MiB combined."),
            );
          else chunks.push(chunk);
        });
        res.on("end", () => resolve(Buffer.concat(chunks)));
      },
    );
    req.on("error", reject);
    req.end();
  });
}
export class AttachmentUnavailable extends Problem {}
export async function importFiles(
  tenant: string,
  title: string,
  files: z.infer<typeof nativeFiles>,
) {
  const inputs = [];
  let remaining = MAX;
  const deadline = Date.now() + 30000;
  for (const [i, f] of files.entries()) {
    if (Date.now() >= deadline)
      throw new AttachmentUnavailable("timeout: Could not retrieve the native attachment.");
    const bytes = await readFile(f.download_url, remaining, deadline).catch(
      (e) => {
        if (e instanceof AttachmentUnavailable) throw e;
        throw new AttachmentUnavailable(
          (e?.code === "ABORT_ERR" ? "timeout" : "download_failed") +
            ": Could not retrieve the native attachment.",
        );
      },
    );
    remaining -= bytes.length;
    await inspect(bytes);
    inputs.push({
      name:
        f.file_name
          ?.split(/[\\/]/)
          .pop()
          ?.replace(/[\x00-\x1f]/g, " ")
          .trim()
          .slice(0, 160) || "Document " + (i + 1) + ".pdf",
      bytes,
    });
  }
  const uploaded = [];
  for (const f of inputs) {
    const res = await fetch(await uploadUrl(tenant), {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: new Uint8Array(f.bytes),
      redirect: "error",
    });
    if (!res.ok) throw new Problem("Upload failed. Check your storage quota.");
    uploaded.push({ name: f.name, storageId: (await res.json()).storageId });
  }
  return createMany(tenant, title, uploaded);
}
