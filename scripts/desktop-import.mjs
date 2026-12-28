// Run against the development workspace only. No signature requests or invitations.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtemp, rm, writeFile, symlink, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import assert from "node:assert/strict";
import * as b from "../lib/backend.ts";
assert.equal(process.env.APP_URL, "http://localhost:3000");
assert.ok(process.env.CONVEX_DEPLOYMENT?.startsWith("dev:"));
const dir = await mkdtemp(join(tmpdir(), "signkit-import-"));
const client = new Client({ name: "SignKitTest", version: "1" });
let draft;
try {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([480, 620]);
  page.drawText("Service Agreement", { x: 46, y: 546, size: 24 });
  page.drawText("Signature", { x: 46, y: 238, size: 12 });
  page.drawLine({ start: { x: 46, y: 260 }, end: { x: 275, y: 260 } });
  pdf.addPage();
  await writeFile(join(dir, "example.pdf"), await pdf.save());
  await symlink("example.pdf", join(dir, "link.pdf"));
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["packages/cli/signkit.mjs", "mcp", "--url", process.env.APP_URL],
      env: {
        SIGNKIT_MCP_KEY: process.env.SIGNKIT_MCP_KEY,
        SIGNKIT_IMPORT_DIR: dir,
      },
    }),
  );
  assert.ok(
    (await client.listTools()).tools.some((t) => t.name === "import_local_pdf"),
  );
  const run = (...filenames) =>
    client.callTool({ name: "import_local_pdf", arguments: { filenames } });
  for (const f of [
    "link.pdf",
    "../example.pdf",
    "/example.pdf",
    ".hidden.pdf",
    "test.txt",
  ])
    assert.ok((await run(f)).isError);
  const r = await run("example.pdf");
  assert.ok(!r.isError, r.content[0].text.slice(0, 120));
  draft = JSON.parse(r.content[0].text);
  assert.equal(draft.state, "draft");
  const image = await client.callTool({
    name: "get_document_preview",
    arguments: { id: draft._id, page: 1, longEdge: 720 },
  });
  assert.equal(image.content[1].mimeType, "image/jpeg");
  await mkdir("output/v08", { recursive: true });
  await writeFile(
    "output/v08/desktop.jpg",
    Buffer.from(image.content[1].data, "base64"),
  );
  console.log(
    "Stdio directory restrictions, local PDF import, real dev MCP JPEG result OK.",
  );
} finally {
  await client.close();
  await rm(dir, { recursive: true, force: true });
  if (draft) await b.cancel("owner", draft._id);
}
