// Development-only synthetic test. No invitation or email delivery.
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
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { unzipSync } from "fflate";
const json = { "Content-Type": "application/json" };
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const original = [];
async function make(i) {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("Attachment " + i);
  pdf.addPage().setRotation(degrees(90));
  const bytes = await pdf.save();
  original.push(bytes);
  return bytes;
}
async function upload(i) {
  const { url } = await call("create_upload");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/pdf" },
    body: await make(i),
  });
  assert.ok(response.ok);
  return {
    name: "合同 " + i + ".pdf",
    storageId: (await response.json()).storageId,
  };
}
try {
  const tools = (await client.listTools()).tools;
  const native = tools.find((t) => t.name === "create_draft_from_files");
  assert.deepEqual(native._meta["openai/fileParams"], ["files"]);
  assert.deepEqual(native.inputSchema.properties.files.items.required.sort(), [
    "download_url",
    "file_id",
  ]);
  const files = [await upload(1), await upload(2)];
  const title = "Two separate PDFs";
  const draft = await call("create_draft", { title, files });
  assert.ok(!draft.attachments && !draft.original);
  const id = draft._id;
  const preview = await client.callTool({
    name: "get_document_preview",
    arguments: { id, fileIndex: 1, page: 2, longEdge: 720 },
  });
  assert.ok(!preview.isError);
  const [meta, image] = preview.content;
  const info = JSON.parse(meta.text);
  assert.equal(info.fileIndex, 1);
  assert.equal(info.page, 2);
  assert.equal(info.rotation, 90);
  assert.equal(info.width, 720);
  assert.equal(image.type, "image");
  assert.equal(image.mimeType, "image/jpeg");
  const actual = await sharp(Buffer.from(image.data, "base64")).metadata();
  assert.equal(actual.width, info.width);
  assert.equal(actual.height, info.height);
  for (const args of [
    { fileIndex: 2, page: 1 },
    { fileIndex: 0, page: 3 },
  ]) {
    const result = await client.callTool({
      name: "get_document_preview",
      arguments: { id, ...args },
    });
    assert.ok(
      result.isError && !result.content.some((c) => c.type === "image"),
    );
  }
  const participants = [
    "signer",
    "signer",
    "reviewer",
    "reviewer",
    "receiver",
  ].map((role, i) => ({
    id: "p" + i,
    name: "Example " + i,
    email: "test" + i + "@example.invalid",
    role,
    ...(i === 3 ? { receive: true } : {}),
  }));
  const field = {
    page: 1,
    x: 0.1,
    y: 0.1,
    w: 0.25,
    h: 0.09,
    recipientId: "p0",
  };
  const fields = [
    { ...field, pages: "all", type: "initials", fileIndex: 1 },
    { ...field, type: "name" },
    { ...field, y: 0.4, type: "text" },
    { ...field, y: 0.6, type: "date" },
    { ...field, y: 0.8, type: "signature" },
    {
      ...field,
      recipientId: "p1",
      x: 0.5,
      fileIndex: 1,
      type: "signature",
      pages: [1, 2],
    },
  ];
  const d = await call("prepare_draft", {
    id,
    version: draft.updated,
    title,
    participants,
    fields,
  });
  const invite = await call("request_signature", {
    id,
    version: d.updated,
    confirmed: true,
    sendEmail: false,
  });
  assert.equal(invite.links.length, 4);
  const tokens = invite.links.map((p) => p.url.split("#")[1]);
  const view = async (token) => (await sign(token, "view")).json();
  assert.equal((await view(tokens[1])).fields.length, 1);
  assert.equal((await view(tokens[2])).fields.length, 0);
  assert.equal((await sign(tokens[2], "pdf", { fileIndex: 1 })).status, 200);
  assert.equal((await sign(tokens[2], "download")).status, 400);
  const signature = (
    await sharp({
      create: { width: 90, height: 15, channels: 4, background: "navy" },
    })
      .png()
      .toBuffer()
  ).toString("base64");
  const data = { method: "drawn", signature, consent: true };
  assert.equal((await sign(tokens[2], "sign", data)).status, 400);
  assert.equal((await sign(tokens[0], "sign", data)).status, 400);
  const signed = await Promise.all([
    sign(tokens[0], "sign", {
      ...data,
      values: ["AB", "测试", "Approved", "2026-12-28", ""],
    }),
    sign(tokens[1], "sign", data),
  ]);
  const outcomes = await Promise.all(signed.map((r) => r.json()));
  assert.deepEqual(
    outcomes.map((r) => r.completed).sort(),
    [false, true],
    JSON.stringify(outcomes),
  );
  assert.equal((await sign(tokens[1], "sign", data)).status, 400);
  const final = await call("get_audit_log", { id });
  assert.equal(
    final.events.filter((e) => e.event.includes("Signed")).length,
    2,
  );
  const receipt = await view(tokens[2]);
  assert.equal(receipt.canDownload, false);
  assert.equal(receipt.state, "completed");
  assert.equal((await sign(tokens[2], "pdf")).status, 403);
  assert.equal(
    (await sign(tokens[2], "download", { indices: [], audit: true })).status,
    403,
  );
  const copies = await call("signing_link", { id });
  assert.deepEqual(
    copies.links.map((l) => l.recipientId),
    ["p0", "p1", "p3", "p4"],
  );
  const receiver = copies.links.at(-1).url.split("#")[1];
  const download = async (token, indices, audit) => {
    const r = await sign(token, "download", { indices, audit });
    assert.equal(r.status, 200);
    return new Uint8Array(await r.arrayBuffer());
  };
  const zip = unzipSync(await download(receiver, [1, 0], true));
  assert.equal(Object.keys(zip).length, 3);
  for (const [i, f] of final.sources.entries()) {
    const bytes = await download(tokens[3], [i], false);
    assert.equal(digest(bytes), f.signedHash);
    assert.equal(digest(original[i]), f.hash);
    assert.equal(digest(Object.values(zip)[i]), f.signedHash);
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 2);
    const task = getDocument({ data: bytes, verbosity: 0 });
    const loaded = await task.promise;
    for (const page of [1, 2]) {
      const operators = await (await loaded.getPage(page)).getOperatorList();
      assert.equal(
        operators.fnArray.filter((n) => n === OPS.paintImageXObject).length,
        i === 1 ? 2 : page === 1 ? 4 : 0,
      );
    }
    await task.destroy();
  }
  assert.ok(
    (await PDFDocument.load(zip["SignKit audit log.pdf"])).getPageCount() >= 1,
  );
  assert.ok(
    (
      await PDFDocument.load(await download(tokens[0], [], true))
    ).getPageCount() >= 1,
  );
  console.log(
    "Concurrent signers, roles, independent PDFs, verified hashes, ZIP and standalone audit PDF OK.",
  );
  const fallback = await call("create_draft_from_files", {
    title: "Unavailable file",
    files: [
      { file_id: "test", download_url: "https://example.invalid/attachment" },
    ],
  });
  assert.equal(fallback.status, "waiting");
  const cancel = await call("cancel_upload_session", {
    sessionId: fallback.sessionId,
    confirmed: true,
  });
  assert.equal(cancel.status, "cancelled");
  const { url, sessionId } = await call("create_upload_session", { count: 2 });
  const status = () => call("get_upload_status", { sessionId });
  assert.equal((await status()).status, "waiting");
  const ticket = url.split("#")[1];
  const transfer = (op) =>
    fetch(base + "/api/transfer", {
      method: "POST",
      headers: { ...json, origin: base },
      body: JSON.stringify({
        ticket,
        op,
        names: ["Browser.pdf", "Appendix.pdf"],
      }),
    });
  const target = await (await transfer("check")).json();
  assert.equal(target.urls.length, 2);
  for (const [i, url] of target.urls.entries())
    assert.ok(
      (
        await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/pdf" },
          body: original[i],
        })
      ).ok,
    );
  assert.equal((await status()).uploadedFiles, 2);
  const created = await (await transfer("create")).json();
  const done = await status();
  assert.equal(done.status, "completed");
  assert.equal(done.documentId, created.id);
  assert.ok(created.id);
  assert.equal(
    (await call("get_document", { id: created.id })).sources.length,
    2,
  );
  assert.equal((await transfer("create")).status, 400);
  console.log(
    "Page image, native attachment fallback, cancellation and single-use browser session OK.",
  );
} finally {
  await client.close();
}
