import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import {
  mkdtemp,
  writeFile,
  readFile,
  rm,
  stat,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const run = promisify(execFile);
test("setup works offline without credentials and the installed bridge picks up login and logout", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "signkit-setup-"));
  const env = {
    NODE_ENV: "test" as const,
    HOME: home,
    PATH: home + ":" + process.env.PATH,
    CODEX_HOME: join(home, ".codex"),
  };
  t.after(() => rm(home, { force: true, recursive: true }));
  // A local CLI double records the requested registration, never touching real clients.
  await writeFile(
    join(home, "codex"),
    `#!/bin/sh
case "$1 $2" in
  "--version ") echo codex ;;
  "mcp get") echo 'No MCP server named signkit' >&2; exit 1 ;;
  "mcp add") printf '%s\\n' "$@" > "$HOME/registration" ;;
  *) exit 1 ;;
esac\n`,
    { mode: 0o755 },
  );
  const key = "sk_" + randomBytes(32).toString("hex");
  const names = [
    "get_usage",
    "list_documents",
    "get_document",
    "create_upload",
    "create_draft",
    "prepare_draft",
    "request_signature",
    "signing_link",
    "send_reminder",
    "revoke_request",
    "download_signed_pdf",
  ];
  let calls = 0;
  const server = createServer(async (req, res) => {
    calls++;
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const { id, method } = JSON.parse(Buffer.concat(chunks).toString());
    const auth = req.headers.authorization;
    if (
      (auth && auth !== "Bearer " + key) ||
      (!auth && method === "tools/call")
    ) {
      res.writeHead(401);
      return res.end();
    }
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
          ? {
              tools: names.map((name) => ({
                name,
                inputSchema: { type: "object" },
              })),
            }
          : { content: [{ type: "text", text: "ok" }] };
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.close();
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const origin = "http://127.0.0.1:" + addr.port;
  const { stdout } = await run(
    process.execPath,
    [
      "packages/cli/signkit.mjs",
      "--url",
      origin,
      "setup",
      "--client",
      "codex",
      "--json",
    ],
    { env },
  );
  const setup = JSON.parse(stdout);
  assert.ok(
    setup.installed && !setup.connected && setup.auth === "login_required",
  );
  assert.equal(calls, 0);
  const registration = (await readFile(join(home, "registration"), "utf8"))
    .trim()
    .split("\n");
  assert.deepEqual(registration, [
    "mcp",
    "add",
    "signkit",
    "--",
    process.execPath,
    setup.bin,
    "mcp",
    "--url",
    origin,
  ]);
  const cli = async (...args: string[]) => {
    const r = await run(process.execPath, [setup.bin, ...args, "--json"], {
      env,
    });
    assert.ok(!(r.stdout + r.stderr).includes(key));
    return JSON.parse(r.stdout);
  };
  const client = new Client({ name: "test-agent", version: "1" });
  const usage = () => client.callTool({ name: "get_usage", arguments: {} });
  try {
    await client.connect(
      new StdioClientTransport({
        command: registration[4],
        args: registration.slice(5),
        env,
      }),
    );
    const available = (await client.listTools()).tools.map((t) => t.name);
    assert.deepEqual(
      available,
      process.platform === "darwin" ? [...names, "import_local_pdf"] : names,
    );
    const before = calls;
    assert.ok((await usage()).isError);
    assert.equal(before, calls);
    const txt = join(home, "key.txt");
    const write = (url: string, k: string) =>
      writeFile(txt, "SIGNKIT_URL=" + url + "\nSIGNKIT_MCP_KEY=" + k + "\n", {
        mode: 0o600,
      });
    const login = () => cli("login", "--credentials", txt);
    await write("https://wrong.invalid", key);
    await assert.rejects(login(), /TXT/);
    assert.equal(calls, before);
    await write(origin, key);
    assert.ok((await login()).saved);
    const folder = join(home, ".config/signkit");
    const files = await readdir(folder);
    assert.equal(files.length, 1);
    assert.equal((await stat(join(folder, files[0]))).mode & 0o777, 0o600);
    assert.equal(
      (await cli("doctor", "--url", "https://wrong.invalid")).auth,
      "login_required",
    );
    await write(origin, "sk_" + "0".repeat(64));
    await assert.rejects(login(), /rejected/);
    assert.ok((await cli("doctor")).connected);
    assert.ok(!(await usage()).isError);
    await cli("logout");
    assert.equal((await cli("doctor")).auth, "login_required");
    assert.ok((await usage()).isError);
    assert.deepEqual(await readdir(folder), []);
  } finally {
    await client.close();
  }
});
