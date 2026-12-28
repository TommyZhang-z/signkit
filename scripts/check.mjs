import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const {
  APP_URL: base,
  SIGNKIT_OWNER_KEY: key,
  SIGNKIT_MCP_KEY: apiKey,
} = process.env;
assert.ok(base && key && apiKey);
const post = (path, body, cookie = "") =>
  fetch(base + "/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie, origin: base },
    body: JSON.stringify(body),
  });
assert.equal((await fetch(base)).status, 200);
assert.equal(
  (await fetch(base + "/pdf/pdf.worker.min.mjs", { method: "HEAD" })).status,
  200,
);
assert.equal((await post("workspace", { op: "list" })).status, 401);
assert.equal((await post("mcp", {})).status, 401);
// Only discovery can be performed before entering an agent key.
const rpc = (body, authorization) =>
  fetch(base + "/api/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      accept: "application/json, text/event-stream",
      ...(authorization ? { authorization } : {}),
    },
    body: JSON.stringify(body),
  });
const list = { jsonrpc: "2.0", method: "tools/list", id: 1 };
const usage = {
  jsonrpc: "2.0",
  method: "tools/call",
  id: 2,
  params: { name: "get_usage", arguments: {} },
};
assert.equal((await (await rpc(list)).json()).result.tools.length, 20);
assert.equal((await rpc(list, "Bearer invalid")).status, 401);
assert.equal((await rpc(usage)).status, 401);
assert.equal((await rpc([list, usage])).status, 401);
console.log(
  "Anonymous MCP discovery OK. Workspace calls require authentication.",
);
const res = await post("workspace", { op: "login", key });
assert.equal(res.status, 200);
const cookie = res.headers.get("set-cookie").split(";")[0];
const dashboard = await post("workspace", { op: "list" }, cookie);
assert.equal(dashboard.status, 200);
const { items, emailReady } = await dashboard.json();
console.log("Workspace and authorization OK. Resend configured:", emailReady);
const client = new Client({ name: "signkit-check", version: "1" });
try {
  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + "/api/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + apiKey } },
    }),
  );
  const tools = (await client.listTools()).tools;
  assert.equal(tools.length, 20);
  for (const name of [
    "show_signkit",
    "save_draft_fields",
    "get_document_preview",
    "create_upload_session",
    "get_upload_status",
    "cancel_upload_session",
  ])
    assert.ok(tools.some((t) => t.name === name));
  const result = await client.callTool({
    name: "list_documents",
    arguments: {},
  });
  assert.ok(!result.isError);
  assert.equal(JSON.parse(result.content[0].text).length, items.length);
  console.log("MCP handshake, 20 tools and list_documents OK.");
} finally {
  await client.close();
}
