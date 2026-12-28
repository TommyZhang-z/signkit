// Synthetic, dev-only host integration. No external file host, browser upload or email.
// Exercise the real MCP route and Convex. Replace DNS/HTTPS only for two fixture origins.
import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import dns from "node:dns/promises";
import https from "node:https";
import { PassThrough } from "node:stream";
import { PDFDocument } from "pdf-lib";
import { randomBytes } from "node:crypto";
import { Webhook } from "standardwebhooks";
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
assert.equal(process.env.APP_URL, "http://localhost:3000");
assert.ok(process.env.CONVEX_DEPLOYMENT?.startsWith("dev:"));
const source = await PDFDocument.create();
source.addPage().drawText("SignKit attachment test");
source.addPage().drawText("Page 2");
const bytes = Buffer.from(await source.save());
const original = { request: https.request, lookup: dns.lookup };
const files = "files.oaiusercontent.com",
  events = "chatgpt.com";
const secret = "whsec_" + randomBytes(32).toString("base64");
let challenges = 0;
dns.lookup = (host, ...args) =>
  [files, events].includes(host)
    ? Promise.resolve([{ address: "1.1.1.1", family: 4 }])
    : original.lookup(host, ...args);
https.request = (opts, cb, ...args) => {
  if (![files, events].includes(opts.servername))
    return original.request(opts, cb, ...args);
  assert.equal(opts.hostname, "1.1.1.1");
  assert.equal(opts.headers.authorization, undefined);
  const req = new PassThrough(),
    res = new PassThrough();
  res.statusCode = 200;
  res.headers = {};
  req.end = (body) => {
    cb(res);
    if (opts.servername === files) return res.end(bytes);
    const event = new Webhook(secret).verify(body, opts.headers);
    assert.equal(event.type, "verification");
    challenges++;
    res.end(JSON.stringify({ challenge: event.challenge }));
  };
  return req;
};
syncBuiltinESMExports();
const { POST } = await import("../app/api/mcp/route.ts");
const b = await import("../lib/backend.ts");
let seq = 0;
async function rpc(method, params = {}) {
  const res = await POST(
    new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        authorization: "Bearer " + process.env.SIGNKIT_MCP_KEY,
      },
      body: JSON.stringify({ id: ++seq, jsonrpc: "2.0", method, params }),
    }),
  );
  const response = await res.json();
  assert.ok(!response.error, response.error?.message);
  return response.result;
}
async function tool(name, args) {
  const res = await rpc("tools/call", { name, arguments: args });
  assert.ok(!res.isError, res.content[0].text.slice(0, 100));
  return JSON.parse(res.content[0].text);
}
let draft;
try {
  const sub = {
    name: "envelope.completed",
    arguments: {},
    delivery: { mode: "webhook", url: "https://chatgpt.com/fixture", secret },
    cursor: null,
  };
  assert.equal((await rpc("events/list")).events.length, 6);
  const first = await rpc("events/subscribe", sub);
  try {
    const renewed = await rpc("events/subscribe", { ...sub, ttlMs: 60000 });
    assert.equal(renewed.id, first.id);
    assert.equal(challenges, 1);
  } finally {
    await rpc("events/unsubscribe", sub);
  }
  draft = await tool("create_draft_from_files", {
    title: "Test attachment",
    files: [
      {
        file_id: "fixture",
        file_name: "Example.pdf",
        download_url: "https://files.oaiusercontent.com/fixture",
        mime_type: "application/pdf",
      },
    ],
  });
  assert.equal(draft.pages, 2);
  assert.equal(draft.state, "draft");
  const id = draft._id;
  const preview = await rpc("tools/call", {
    name: "get_document_preview",
    arguments: { id, page: 1 },
  });
  const image = Buffer.from(preview.content[1].data, "base64");
  assert.equal((await sharp(image).metadata()).format, "jpeg");
  const view = await rpc("tools/call", {
    name: "show_signkit",
    arguments: { id },
  });
  assert.equal(view.structuredContent.id, id);
  const args = {
    id,
    version: draft.updated,
    fields: [{ type: "signature", page: 1, x: 0.1, y: 0.6, w: 0.3, h: 0.06 }],
  };
  const saved = await tool("save_draft_fields", args);
  assert.equal(saved.fields.length, 1);
  assert.ok(
    (await rpc("tools/call", { name: "save_draft_fields", arguments: args }))
      .isError,
  );
  assert.equal((await tool("get_document", { id })).state, "draft");
  await mkdir("output/v08", { recursive: true });
  await writeFile("output/v08/attachment.jpg", image);
  console.log(
    "Fixture attachment, dev storage, real JPEG preview, draft edit, conflict, signed verification, renewal and unsubscribe OK",
  );
} finally {
  https.request = original.request;
  dns.lookup = original.lookup;
  syncBuiltinESMExports();
  if (draft) await b.cancel("owner", draft._id);
}
