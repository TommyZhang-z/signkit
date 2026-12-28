import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const run = promisify(execFile);
const key = "local-fixture-key";
function cli(origin: string, ...args: string[]) {
  return run(
    process.execPath,
    ["packages/cli/signkit.mjs", "--json", "--url", origin, ...args],
    { env: { ...process.env, SIGNKIT_MCP_KEY: key } },
  );
}
test("CLI blocks unconfirmed external actions, missing versions and insecure endpoints before connecting", async () => {
  for (const cmd of ["send", "remind", "link", "revoke"]) {
    await assert.rejects(
      cli("https://example.invalid", cmd, "id"),
      /--confirm/,
    );
  }
  await assert.rejects(
    cli("https://example.invalid", "send", "id", "--confirm"),
    /--version/,
  );
  await assert.rejects(cli("http://example.invalid", "list"), /HTTPS origin/);
  await assert.rejects(
    cli("https://example.invalid", "list", "--key", key),
    (e) => {
      const stderr = (e as { stderr: string }).stderr;
      return !stderr.includes(key) && !!JSON.parse(stderr).error;
    },
  );
});
test("CLI keeps the token off file uploads, suppresses emailed links and checks signed downloads", async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), "signkit-cli-test-"));
  const source = join(tmp, "a.pdf"),
    dest = join(tmp, "out.pdf");
  const data = Buffer.from("%PDF-1.7\nSynthetic test");
  await writeFile(source, data);
  let origin = "",
    tamper = false,
    foreign = false,
    uploads = 0,
    downloads = 0;
  const server = createServer(async (req, res) => {
    const body: Buffer[] = [];
    for await (const chunk of req) body.push(chunk);
    const payload = Buffer.concat(body);
    if (req.url === "/upload") {
      assert.equal(req.headers.authorization, undefined);
      assert.deepEqual(payload, data);
      uploads++;
      return res.end(JSON.stringify({ storageId: "storage" }));
    }
    assert.equal(req.headers.authorization, "Bearer " + key);
    if (req.url === "/api/download") {
      downloads++;
      res.setHeader("Content-Type", "application/pdf");
      return res.end(tamper ? Buffer.from("corrupt") : data);
    }
    const { method, id, params } = JSON.parse(payload.toString());
    if (method === "notifications/initialized") {
      res.writeHead(202);
      return res.end();
    }
    const result = (value: unknown) =>
      res.end(JSON.stringify({ jsonrpc: "2.0", id, result: value }));
    if (method === "initialize")
      return result({
        serverInfo: { name: "signkit" },
        protocolVersion: "2025-11-25",
      });
    const value = (
      {
        create_upload: { url: origin + "/upload" },
        create_draft: { _id: "draft", state: "draft", updated: 123 },
        request_signature: {
          email: "accepted",
          url: origin + "/sign#private-token",
        },
        download_signed_pdf: {
          url: (foreign ? "https://example.invalid" : origin) + "/api/download",
          sha256: createHash("sha256").update(data).digest("hex"),
        },
      } as Record<string, unknown>
    )[params.name];
    return result({ content: [{ type: "text", text: JSON.stringify(value) }] });
  });
  t.after(async () => {
    server.close();
    await rm(tmp, { recursive: true, force: true });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  origin = "http://127.0.0.1:" + addr.port;
  await assert.rejects(
    cli(
      origin,
      "prepare",
      source,
      "--to",
      "a@example.org",
      "--name",
      "A",
      "--field",
      "1,.8,.2,.5,.1",
    ),
    /coordinates/,
  );
  assert.equal(uploads, 0);
  const draft = JSON.parse((await cli(origin, "upload", source)).stdout);
  assert.equal(uploads, 1);
  const send = await cli(
    origin,
    "send",
    draft._id,
    "--version",
    String(draft.updated),
    "--confirm",
  );
  assert.equal(JSON.parse(send.stdout).email, "accepted");
  assert.doesNotMatch(send.stdout, /private-token/);
  const download = () => cli(origin, "download", "draft", "--out", dest);
  foreign = true;
  await assert.rejects(download(), /Unexpected download origin/);
  assert.equal(downloads, 0);
  foreign = false;
  tamper = true;
  await assert.rejects(download(), /checksum mismatch/);
  await assert.rejects(readFile(dest), { code: "ENOENT" });
  tamper = false;
  await download();
  assert.deepEqual(await readFile(dest), data);
  await assert.rejects(download(), /already exists/);
});

test("doctor identifies an unreachable MCP endpoint without printing secrets", async () => {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await assert.rejects(
    cli("http://127.0.0.1:" + addr.port, "doctor"),
    (err: { stderr: string }) => {
      assert.ok(!err.stderr.includes(key));
      const parsed = JSON.parse(err.stderr);
      assert.equal(parsed.stage, "MCP");
      assert.equal(parsed.code, "ECONNREFUSED");
      return true;
    },
  );
});
