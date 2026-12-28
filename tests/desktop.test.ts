import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { randomBytes } from "node:crypto";

test("desktop stdio uses the account TXT only at its exact origin and relays MCP without logging the key", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "signkit-stdio-"));
  const file = join(dir, "account.txt");
  const key = "sk_" + randomBytes(32).toString("hex");
  const calls: string[] = [];
  const server = createServer(async (req, res) => {
    assert.equal(req.url, "/api/mcp");
    assert.equal(req.headers.authorization, "Bearer " + key);
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const { method, id, params } = JSON.parse(Buffer.concat(chunks).toString());
    calls.push(method);
    if (method !== "initialize")
      assert.equal(req.headers["mcp-protocol-version"], "2025-11-25");
    if (id === undefined) {
      res.writeHead(202);
      return res.end();
    }
    const result =
      method === "initialize"
        ? {
            protocolVersion: "2025-11-25",
            capabilities: { tools: {} },
            serverInfo: { name: "signkit", version: "1" },
          }
        : method === "tools/list"
          ? { tools: [{ name: "get_usage", inputSchema: { type: "object" } }] }
          : { content: [{ type: "text", text: params.name }] };
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const url = "http://127.0.0.1:" + addr.port;
  for (const valid of [false, true]) {
    await writeFile(
      file,
      "SIGNKIT_URL=" +
        (valid ? url : "https://other.invalid") +
        "\nSIGNKIT_MCP_KEY=" +
        key +
        "\n",
      { mode: 0o600 },
    );
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [
        "packages/cli/signkit.mjs",
        "mcp",
        "--credentials",
        file,
        "--url",
        url,
      ],
      stderr: "pipe",
    });
    let errors = "";
    transport.stderr?.on("data", (c) => (errors += c));
    const client = new Client({ name: "test-agent", version: "1" });
    try {
      if (!valid) {
        await assert.rejects(client.connect(transport));
        assert.deepEqual(calls, []);
        continue;
      }
      await client.connect(transport);
      assert.equal((await client.listTools()).tools[0].name, "get_usage");
      assert.deepEqual(
        (await client.callTool({ name: "get_usage", arguments: {} })).content,
        [{ type: "text", text: "get_usage" }],
      );
      assert.deepEqual(calls, [
        "initialize",
        "notifications/initialized",
        "tools/list",
        "tools/call",
      ]);
    } finally {
      await client.close();
      assert.ok(!errors.includes(key));
    }
  }
});
