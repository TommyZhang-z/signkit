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
  assert.equal(tools.length, 11);
  const result = await client.callTool({
    name: "list_documents",
    arguments: {},
  });
  assert.ok(!result.isError);
  assert.equal(JSON.parse(result.content[0].text).length, items.length);
  console.log("MCP handshake, 11 tools and list_documents OK.");
} finally {
  await client.close();
}
