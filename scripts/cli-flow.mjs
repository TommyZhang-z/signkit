// Exercise binary upload and download on a throwaway development document.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const { APP_URL: base, CONVEX_DEPLOYMENT } = process.env;
assert.equal(base, "http://localhost:3000");
assert.ok(CONVEX_DEPLOYMENT?.startsWith("dev:"));
const stage = mkdtempSync(join(tmpdir(), "signkit-pdf-"));
const file = join(stage, "input.pdf"),
  output = join(stage, "result.pdf");
const cli = (...args) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        process.env.TEST_CLI || "packages/cli/signkit.mjs",
        "--url",
        base,
        "--json",
        ...args,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ),
  );
try {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  pdf.addPage();
  writeFileSync(file, await pdf.save());
  const d = cli(
    "prepare",
    file,
    "--name",
    "Sample Signer",
    "--to",
    "sample@example.invalid",
    "--field",
    "1,0.2,0.5,0.3,0.1",
    "--field",
    "2,0.2,0.7,0.3,0.1",
  );
  assert.equal(d.fields.length, 2);
  assert.equal(d.state, "draft");
  const id = d._id;
  assert.equal(cli("status", id).state, "draft");
  const { url } = cli(
    "send",
    id,
    "--version",
    String(d.updated),
    "--confirm",
    "--link-only",
  );
  assert.equal(new URL(url).origin, base);
  const signature = (
    await sharp({
      create: { width: 90, height: 10, channels: 4, background: "navy" },
    })
      .png()
      .toBuffer()
  ).toString("base64");
  const signed = await fetch(base + "/api/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      op: "sign",
      token: url.split("#")[1],
      method: "drawn",
      signature,
      consent: true,
    }),
  });
  assert.equal(signed.status, 200);
  const result = cli("download", id, "--out", output);
  assert.equal(
    result.sha256,
    createHash("sha256").update(readFileSync(output)).digest("hex"),
  );
  assert.ok(
    cli("list").some((doc) => doc.id === id && doc.state === "completed"),
  );
  console.log(
    "CLI draft, review, link-only activation, test signature, download and digest OK.",
  );
} finally {
  rmSync(stage, { recursive: true, force: true });
}
