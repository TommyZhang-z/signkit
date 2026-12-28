import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  readFile,
  mkdir,
  lstat,
  readlink,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline/promises";
import meta from "./package.json" with { type: "json" };

const skillFiles = ["SKILL.md", "agents/openai.yaml"];
const cliFiles = [
  "package.json",
  "setup.mjs",
  "signkit.mjs",
  "credentials.mjs",
];
const digest = (buf) => createHash("sha256").update(buf).digest("hex");
const exists = (path) =>
  lstat(path).catch((e) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
function execute(cmd, ...args) {
  return spawnSync(cmd, args, {
    encoding: "utf8",
    timeout: 30000,
    stdio: ["ignore", "pipe", "pipe"],
  });
}
async function targets(choice, dryRun) {
  const detected = ["codex", "claude", "gemini"].filter(
    (name) => execute(name, "--version").status === 0,
  );
  if (
    !choice &&
    detected.length > 1 &&
    process.stdin.isTTY &&
    !dryRun &&
    !process.argv.includes("--json")
  ) {
    const rl = createInterface({
      input: process.stdin,
      output: process.stderr,
    });
    try {
      choice = (
        await rl.question("Install for " + detected.join(", ") + " or all? ")
      ).trim();
    } finally {
      rl.close();
    }
  }
  if (!choice && detected.length === 1) choice = detected[0];
  if (dryRun && !choice) return detected;
  const clients =
    choice === "all"
      ? detected
      : choice === "both"
        ? ["codex", "claude"]
        : [choice];
  if (!choice || !clients.length || !clients.every((c) => detected.includes(c)))
    throw new Error(
      "Choose an installed CLI with --client codex, claude, gemini or all.",
    );
  return clients;
}
function registration(client, origin, bin) {
  const endpoint = origin + "/api/mcp";
  const args = [bin, "mcp", "--url", origin];
  const legacyHeader = "Bearer ${SIGNKIT_MCP_KEY}";
  const local = (config) =>
    config.command === process.execPath &&
    JSON.stringify(config.args) === JSON.stringify(args);
  if (client === "gemini") {
    let existing;
    try {
      const settings = join(
        process.env.GEMINI_CLI_HOME || homedir(),
        ".gemini",
        "settings.json",
      );
      existing = JSON.parse(readFileSync(settings, "utf8")).mcpServers?.signkit;
    } catch (e) {
      if (e.code === "ENOENT") return "missing";
      throw new Error("Review Gemini user settings before installing.");
    }
    if (!existing) return "missing";
    if (local(existing)) return "ready";
    if (
      (existing.httpUrl === endpoint ||
        (existing.type === "http" && existing.url === endpoint)) &&
      existing.headers?.Authorization === legacyHeader &&
      Object.keys(existing.headers).length === 1 &&
      Object.keys(existing).every((k) =>
        ["type", "url", "httpUrl", "headers"].includes(k),
      )
    )
      return "legacy";
  } else {
    const codex = client === "codex";
    const found = execute(
      client,
      "mcp",
      "get",
      "signkit",
      ...(codex ? ["--json"] : []),
    );
    if (found.status !== 0) {
      if (
        !found.error &&
        /no mcp server|no server found|no server named|does not exist/i.test(
          found.stdout + found.stderr,
        )
      )
        return "missing";
      throw new Error(
        "Check " + client + " mcp get signkit before installing.",
      );
    }
    if (codex) {
      const config = JSON.parse(found.stdout),
        t = config.transport;
      if (config.enabled && local(t)) return "ready";
      if (
        config.enabled &&
        t.url === endpoint &&
        t.bearer_token_env_var === "SIGNKIT_MCP_KEY" &&
        !t.http_headers &&
        !t.env_http_headers &&
        !t.http_headers_helper &&
        !config.enabled_tools &&
        !config.disabled_tools &&
        !config.startup_timeout_sec &&
        !config.tool_timeout_sec
      )
        return "legacy";
    } else if (found.stdout.includes("Scope: User config")) {
      const lines = found.stdout.split("\n").map((l) => l.trim());
      if (
        lines.includes("Command: " + process.execPath) &&
        lines.includes("Args: " + args.join(" "))
      )
        return "ready";
      if (
        lines.includes("URL: " + endpoint) &&
        lines.includes("Authorization: " + legacyHeader)
      )
        return "legacy";
    }
  }
  throw new Error(
    "A different signkit registration exists in " +
      client +
      ". Review it before changing it.",
  );
}
function register(client, origin, bin, legacy) {
  const scope = client === "codex" ? [] : ["--scope", "user"];
  const args =
    client === "gemini"
      ? [process.execPath, bin, "mcp", "--", "--url", origin]
      : ["--", process.execPath, bin, "mcp", "--url", origin];
  const replace = client === "claude" && legacy;
  if (
    replace &&
    execute(client, "mcp", "remove", "signkit", ...scope).status !== 0
  )
    throw new Error("Could not replace the old Claude registration.");
  if (
    execute(client, "mcp", "add", ...scope, "signkit", ...args).status !== 0
  ) {
    if (replace)
      execute(
        client,
        "mcp",
        "add",
        ...scope,
        "--transport",
        "http",
        "signkit",
        origin + "/api/mcp",
        "--header",
        "Authorization: Bearer ${SIGNKIT_MCP_KEY}",
      );
    throw new Error(
      "Could not add signkit to " +
        client +
        ". Check the client settings and retry setup.",
    );
  }
}
async function preflight(folder, newFiles) {
  const current = await exists(folder);
  if (!current) return;
  if (!current.isDirectory())
    throw new Error("Existing path is not a directory: " + folder);
  let hashes = {};
  try {
    hashes = JSON.parse(
      await readFile(join(folder, ".signkit-files.json"), "utf8"),
    );
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  for (const [name, bytes] of newFiles) {
    const file = join(folder, name);
    const stat = await exists(file);
    if (!stat) continue;
    if (!stat.isFile()) throw new Error("Cannot replace " + file);
    const hash = digest(await readFile(file));
    if (hash !== hashes[name] && hash !== digest(bytes))
      throw new Error("Existing file differs. Review it first: " + file);
  }
}
async function install(folder, files) {
  const hashes = {};
  for (const [name, bytes] of files) {
    const path = join(folder, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes, {
      mode: name === "signkit.mjs" ? 0o755 : 0o644,
    });
    hashes[name] = digest(bytes);
  }
  await writeFile(join(folder, ".signkit-files.json"), JSON.stringify(hashes));
}
export async function setup({ origin, client, dryRun, verify }) {
  const clients = await targets(client, dryRun);
  const home = homedir();
  const root = join(home, ".local", "share", "signkit");
  const bin = join(home, ".local", "bin", "signkit");
  const endpoint = origin + "/api/mcp";
  const skills = clients.map((c) =>
    join(
      c === "codex"
        ? process.env.CODEX_HOME || join(home, ".codex")
        : c === "gemini"
          ? join(process.env.GEMINI_CLI_HOME || home, ".gemini")
          : process.env.CLAUDE_CONFIG_DIR || join(home, ".claude"),
      "skills",
      "signkit",
    ),
  );
  const plan = { version: meta.version, clients, endpoint, bin, skills };
  if (dryRun) return { ...plan, dryRun: true };
  if (process.platform === "win32")
    throw new Error(
      "Use WSL for setup, or register the HTTP MCP server manually on Windows.",
    );
  const source = import.meta.dirname;
  const packaged = await exists(join(source, "skill"));
  const skillRoot = packaged
    ? join(source, "skill")
    : resolve(source, "../../skills/signkit");
  const skill = await Promise.all(
    skillFiles.map(async (f) => [f, await readFile(join(skillRoot, f))]),
  );
  const files = await Promise.all(
    cliFiles.map(async (f) => [f, await readFile(join(source, f))]),
  );
  files.push(
    ["instance.json", JSON.stringify({ origin })],
    ...skill.map(([f, b]) => ["skill/" + f, b]),
  );
  const dest = join(root, "signkit.mjs");
  const old = await exists(bin);
  if (old && (!old.isSymbolicLink() || (await readlink(bin)) !== dest))
    throw new Error("Refusing to replace an unrelated executable: " + bin);
  if (
    (await exists(join(root, "instance.json"))) &&
    JSON.parse(await readFile(join(root, "instance.json"), "utf8")).origin !==
      origin
  )
    throw new Error(
      "Another SignKit instance is installed. Review the existing setup first.",
    );
  await preflight(root, files);
  for (const folder of skills) await preflight(folder, skill);
  const states = clients.map((client) => ({
    client,
    state: registration(client, origin, bin),
  }));
  await install(root, files);
  await mkdir(dirname(bin), { recursive: true });
  if (!old) await symlink(dest, bin);
  for (const folder of skills) await install(folder, skill);
  for (const { client, state } of states)
    if (state !== "ready") register(client, origin, bin, state === "legacy");
  // Authentication is optional. A stale credential or an offline service cannot block installation.
  const status = await verify().catch(() => ({
    connected: false,
    auth: "unverified",
  }));
  return {
    ...plan,
    installed: true,
    ...status,
    added: states.filter((x) => x.state === "missing").map((x) => x.client),
    upgraded: states.filter((x) => x.state === "legacy").map((x) => x.client),
    next: status.connected
      ? "Restart the selected clients."
      : "Restart the selected clients. Before your first request, run " +
        bin +
        " login in a private terminal.",
  };
}
