// Run only against a disposable Docker deployment. Uses no email and no external PDFs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { PDFDocument, PDFName } from "pdf-lib";
import sharp from "sharp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const { APP_URL: base, SIGNKIT_OWNER_KEY: owner, SIGNKIT_PORT } = process.env;
assert.equal(base, "http://localhost:" + SIGNKIT_PORT);
assert.ok(owner && SIGNKIT_PORT);
const post = (path, body, key) =>
  fetch(base + path, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: "Bearer " + key } : {}),
    },
    body: JSON.stringify(body),
  });
const admin = (op, args = {}) => post("/api/admin", { op, ...args }, owner);
async function account(name, quota) {
  const res = await admin("create", { name, quota });
  assert.equal(res.status, 200);
  const target = res.headers.get("x-signkit-account");
  const key = (await res.text()).match(
    /^SIGNKIT_MCP_KEY=(sk_[0-9a-f]{64})$/m,
  )?.[1];
  assert.ok(key);
  const client = new Client({ name: "isolation", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + "/api/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + key } },
    }),
  );
  async function call(tool, args = {}, fail = false) {
    const r = await client.callTool({ name: tool, arguments: args });
    assert.equal(
      !!r.isError,
      fail,
      tool + (r.isError ? " " + r.content[0].text : ""),
    );
    if (!fail) return JSON.parse(r.content[0].text);
  }
  return { call, key, target, client };
}
const MiB = 1048576;
const a = await account("Demo A", 21 * MiB),
  b = await account("Demo B", null);
const pdf = await PDFDocument.create();
pdf.addPage();
const stream = pdf.context.stream(new Uint8Array(20 * MiB - 2048).fill(65));
pdf.catalog.set(PDFName.of("Fixture"), pdf.context.register(stream));
const bytes = Buffer.from(await pdf.save());
assert.ok(bytes.length < 20 * MiB && bytes.length > 19 * MiB);
const upload = async (url) =>
  fetch(url, {
    method: "POST",
    body: bytes,
    headers: { "Content-Type": "application/pdf" },
  });
try {
  assert.equal(
    (await post("/api/admin", { op: "members" }, a.key)).status,
    401,
  );
  const { url } = await a.call("create_upload");
  const response = await upload(url);
  assert.equal(response.status, 200);
  const { storageId } = await response.json();
  assert.equal((await a.call("get_usage")).used, bytes.length);
  assert.equal((await b.call("get_usage")).used, 0);
  await b.call("create_draft", { title: "Denied", storageId }, true);
  const doc = await a.call("create_draft", { title: "Demo", storageId });
  const id = doc._id;
  assert.equal((await a.call("get_usage")).used, bytes.length);
  assert.deepEqual(await b.call("list_documents"), []);
  await b.call("get_document", { id }, true);
  await b.call("revoke_request", { id, confirmed: true }, true);
  const prepared = await a.call("prepare_draft", {
    id,
    version: doc.updated,
    title: "Demo",
    name: "Example",
    email: "test@example.invalid",
    fields: [{ page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 }],
  });
  const send = {
    id,
    version: prepared.updated,
    confirmed: true,
    sendEmail: false,
  };
  assert.ok(
    (
      await admin("update", {
        target: a.target,
        quota: bytes.length,
        disabled: false,
      })
    ).ok,
  );
  await a.call("request_signature", send, true);
  await a.call("create_upload", {}, true);
  assert.ok(
    (
      await admin("update", {
        target: a.target,
        quota: 21 * MiB,
        disabled: false,
      })
    ).ok,
  );
  const link = await a.call("request_signature", send);
  assert.equal((await a.call("get_usage")).reserved, MiB);
  const signature = (
    await sharp({
      create: { width: 120, height: 30, channels: 4, background: "navy" },
    })
      .png()
      .toBuffer()
  ).toString("base64");
  const token = link.url.split("#")[1];
  const signed = await post("/api/sign", {
    op: "sign",
    token,
    method: "drawn",
    signature,
    consent: true,
  });
  if (!signed.ok) throw new Error("Sign failed " + (await signed.json()).error);
  const usage = await a.call("get_usage");
  const item = await a.call("get_document", { id });
  assert.equal(usage.reserved, 0);
  assert.ok(usage.used > bytes.length && usage.used - bytes.length < 50000);
  assert.ok(item.deleteAt > doc.deleteAt);
  assert.equal((await post("/api/download", { id }, b.key)).status, 404);
  const file = Buffer.from(
    await (await post("/api/download", { id }, a.key)).arrayBuffer(),
  );
  assert.ok(file.subarray(0, bytes.length).equals(bytes));
  assert.equal(
    createHash("sha256").update(file).digest("hex"),
    item.signedHash,
  );
  assert.equal(file.length, usage.used);
  assert.equal((await PDFDocument.load(file)).getPageCount(), 1);
  console.log({
    original: bytes.length,
    delta: usage.used - bytes.length,
    stored: usage.used,
  });
  const keys = await (await admin("keys", { target: a.target })).json();
  assert.ok((await admin("revoke", { target: a.target, id: keys[0].id })).ok);
  assert.equal((await post("/api/download", { id }, a.key)).status, 401);
  assert.ok(
    (await admin("update", { target: b.target, disabled: true, quota: null }))
      .ok,
  );
  assert.equal((await post("/api/mcp", {}, b.key)).status, 401);
  console.log(
    "Isolation, byte quotas, activation, reconstruction, revocation and suspension OK.",
  );
} finally {
  await a.client.close();
  await b.client.close();
}
