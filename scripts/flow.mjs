// Exercises development only. Creates a revoked request and a completed one.
import assert from "node:assert/strict";
import { PDFDocument, degrees } from "pdf-lib";
import sharp from "sharp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createHash } from "node:crypto";
const base = process.env.APP_URL;
assert.equal(base, "http://localhost:3000");
assert.ok(process.env.CONVEX_DEPLOYMENT?.startsWith("dev:"));
const headers = { Authorization: "Bearer " + process.env.SIGNKIT_MCP_KEY };
const client = new Client({ name: "signkit-flow", version: "1" });
await client.connect(
  new StreamableHTTPClientTransport(new URL(base + "/api/mcp"), {
    requestInit: { headers },
  }),
);
async function call(name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  assert.ok(!r.isError, name + ": " + (r.isError ? r.content[0].text : ""));
  return JSON.parse(r.content[0].text);
}
async function sign(token, op, extra = {}) {
  return fetch(base + "/api/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, op, ...extra }),
  });
}
async function prepare() {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  pdf.addPage().setRotation(degrees(90));
  const { url } = await call("create_upload");
  const { storageId } = await (
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: await pdf.save(),
    })
  ).json();
  const { _id: id, updated: version } = await call("create_draft", {
    title: "Integration test",
    storageId,
  });
  const fields = [1, 2].map((page) => ({
    page,
    x: 0.1,
    y: 0.25,
    w: 0.32,
    h: 0.1,
  }));
  const d = await call("prepare_draft", {
    id,
    version,
    title: "Integration test",
    fields,
    name: "Example",
    email: "example@example.invalid",
  });
  const invite = await call("request_signature", {
    id,
    version: d.updated,
    confirmed: true,
    sendEmail: false,
  });
  return { id, token: invite.url.split("#")[1] };
}
try {
  const a = await prepare();
  assert.equal((await sign(a.token + "x", "view")).status, 400);
  await call("revoke_request", { id: a.id, confirmed: true });
  assert.equal((await sign(a.token, "pdf")).status, 400);
  console.log("Tampered and revoked links rejected.");
  const { id, token } = await prepare();
  assert.equal((await sign(token, "view")).status, 200);
  const signature = (
    await sharp({
      create: { width: 90, height: 10, channels: 4, background: "navy" },
    })
      .png()
      .toBuffer()
  ).toString("base64");
  const data = { method: "drawn", signature, consent: true };
  assert.equal(
    (await sign(token, "sign", { ...data, consent: false })).status,
    400,
  );
  const responses = await Promise.all([
    sign(token, "sign", data),
    sign(token, "sign", data),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 400]);
  assert.equal((await sign(token, "sign", data)).status, 400);
  const result = await call("get_document", { id });
  assert.equal(result.state, "completed");
  assert.equal(
    result.audit.filter((e) => e.event.includes("Signed")).length,
    1,
  );
  const { url, sha256 } = await call("download_signed_pdf", { id });
  assert.equal(url, base + "/api/download");
  const file = await fetch(url, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  assert.equal(
    createHash("sha256")
      .update(Buffer.from(await file.arrayBuffer()))
      .digest("hex"),
    sha256,
  );
  console.log(
    "Consent, concurrent signing, replay rejection and signed PDF digest verified.",
  );
} finally {
  await client.close();
}
