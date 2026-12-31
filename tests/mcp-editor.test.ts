import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/mcp/route";

test("native attachments stay available while the chat editor requires a draft", async (t) => {
  const previous = process.env.SIGNKIT_MCP_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.SIGNKIT_MCP_KEY;
    else process.env.SIGNKIT_MCP_KEY = previous;
  });
  process.env.SIGNKIT_MCP_KEY = "a".repeat(64);
  async function rpc(method: string, params = {}) {
    const response = await POST(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: {
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          authorization: "Bearer " + process.env.SIGNKIT_MCP_KEY,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
    );
    const body = await response.json();
    assert.ok(!body.error, body.error?.message);
    return body.result;
  }
  const { tools } = await rpc("tools/list");
  const tool = (name: string) =>
    tools.find((item: { name: string }) => item.name === name);
  const native = tool("create_draft_from_files");
  assert.deepEqual(native._meta["openai/fileParams"], ["files"]);
  assert.deepEqual(native._meta.ui.visibility, ["model"]);
  const editor = tool("show_signkit");
  assert.ok(editor.inputSchema.required.includes("id"));
  const show = (args: { id?: string }) =>
    rpc("tools/call", { name: editor.name, arguments: args });
  assert.equal((await show({})).isError, true);
  const id = "a".repeat(24);
  assert.deepEqual((await show({ id })).structuredContent, {
    mode: "review",
    id,
  });
  const { contents } = await rpc("resources/read", {
    uri: editor._meta.ui.resourceUri,
  });
  assert.match(contents[0].text, /save_draft_fields/);
  assert.doesNotMatch(
    contents[0].text,
    /type=["']file|uploadFile|selectFiles|create_draft_from_files|create_upload/,
  );
});
