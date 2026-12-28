#!/usr/bin/env node
import { createInterface } from "node:readline";
import {
  credential,
  fromFile,
  login,
  logout,
  loginHint,
} from "./credentials.mjs";
import { parseArgs } from "node:util";
import { open, readFile, writeFile, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { createHash } from "node:crypto";
import { setup } from "./setup.mjs";
import meta from "./package.json" with { type: "json" };

const help = [
  "SignKit " + meta.version + "   ·   Node 22.13+",
  "signkit mcp [--credentials FILE.txt]   (local stdio to remote HTTPS)",
  "signkit setup [--client codex|claude|gemini|all|both] [--dry-run]",
  "signkit login [--credentials FILE.txt] | logout",
  "signkit doctor | usage | list | status [ID]",
  "signkit create-account NAME --quota-mib NUMBER|unlimited --out FILE.txt --confirm (owner only)",
  "signkit upload FILE [--attach FILE ...] [--title TITLE]",
  "signkit prepare FILE --name NAME --to EMAIL --field page,x,y,w,h [--field ...]",
  "signkit send ID --version UPDATED --confirm [--link-only]",
  "signkit remind ID --confirm | revoke ID --confirm | link ID --confirm",
  "signkit download ID --out FILE [--file INDEX] [--audit | --audit-only]",
  "Use --json for machine output and --url ORIGIN for a trusted SignKit instance.",
  "Setup requires no key. Use signkit login before first use. Never pass keys as arguments.",
].join("\n");
const str = { type: "string" },
  flag = { type: "boolean" };
const options = {
  url: str,
  credentials: str,
  attach: { ...str, multiple: true },
  file: str,
  audit: flag,
  "audit-only": flag,
  "quota-mib": str,
  client: str,
  title: str,
  name: str,
  to: str,
  field: { ...str, multiple: true },
  out: str,
  version: str,
  json: flag,
  confirm: flag,
  "link-only": flag,
  "dry-run": flag,
  help: flag,
};
function check(condition, message) {
  if (!condition) throw new Error(message);
}
async function baseURL(value) {
  if (!value) {
    try {
      value = JSON.parse(
        await readFile(new URL("./instance.json", import.meta.url), "utf8"),
      ).origin;
    } catch {}
  }
  check(value, "Provide --url https://your-host or set SIGNKIT_URL.");
  const u = new URL(value);
  check(
    u.origin === value.replace(/\/$/, "") &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))),
    "Use an HTTPS origin, or HTTP on localhost.",
  );
  return u.origin;
}
const tools = [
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
// Both CLI operations and stdio use the same stateless SignKit HTTP endpoint.
function transport(origin, key) {
  const headers = {
    "Content-Type": "application/json",
    ...(key ? { Authorization: "Bearer " + key } : {}),
    Accept: "application/json, text/event-stream",
  };
  const post = async (message, auth = key) => {
    const res = await fetch(origin + "/api/mcp", {
      method: "POST",
      headers: auth ? { ...headers, Authorization: "Bearer " + auth } : headers,
      redirect: "error",
      signal: AbortSignal.timeout(65000),
      body: JSON.stringify(message),
    });
    if (res.status === 401)
      throw Object.assign(Error("SignKit rejected the MCP key. " + loginHint), {
        code: "UNAUTHORIZED",
      });
    check(
      res.ok,
      "MCP HTTP " +
        res.status +
        ". Check document status before retrying any action.",
    );
    if (message.id === undefined) return;
    const data = await res.json();
    check(
      data.jsonrpc === "2.0" && data.id === message.id,
      "Invalid MCP reply.",
    );
    if (
      message.method === "initialize" &&
      typeof data.result?.protocolVersion === "string"
    )
      headers["MCP-Protocol-Version"] = data.result.protocolVersion;
    return data;
  };
  return { post, headers };
}
async function bridge(origin, file) {
  const fixed = file ? await fromFile(origin, file) : undefined;
  const { post } = transport(origin);
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const send = (data) => process.stdout.write(JSON.stringify(data) + "\n");
  for await (const line of lines) {
    if (!line.trim()) continue;
    let request;
    try {
      request = JSON.parse(line);
    } catch {
      send({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Invalid JSON" },
      });
      continue;
    }
    if (
      request?.jsonrpc !== "2.0" ||
      typeof request.method !== "string" ||
      (request.id !== undefined &&
        !["string", "number"].includes(typeof request.id))
    ) {
      send({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid MCP request" },
      });
      continue;
    }
    try {
      // Reload for each call so a client started before login can stay open.
      const key = fixed ?? (await credential(origin));
      if (!key && request.method === "tools/call") {
        if (request.id !== undefined)
          send({
            jsonrpc: "2.0",
            id: request.id,
            result: {
              isError: true,
              content: [
                { type: "text", text: "SignKit is installed. " + loginHint },
              ],
            },
          });
        continue;
      }
      const response = await post(request, key);
      if (response) send(response);
    } catch (e) {
      if (request.id !== undefined)
        send({
          jsonrpc: "2.0",
          id: request.id,
          error: {
            code: -32000,
            message:
              e.code === "UNAUTHORIZED"
                ? e.message
                : "SignKit connection failed. Check the endpoint, key and document status before retrying.",
          },
        });
    }
  }
}
async function connect(origin, key) {
  if (!key) throw Error(loginHint);
  const { post, headers } = transport(origin, key);
  let counter = 0;
  async function rpc(method, params, notify = false) {
    const id = notify ? undefined : ++counter;
    const data = await post({ jsonrpc: "2.0", id, method, params });
    if (notify) return;
    check(
      data.id === id && data.result && !data.error,
      "MCP request failed. Check the arguments and current document version.",
    );
    return data.result;
  }
  const init = await rpc("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "signkit-cli", version: meta.version },
  });
  check(init.serverInfo?.name === "signkit", "Unexpected MCP server.");

  await rpc("notifications/initialized", {}, true);
  return {
    async doctor() {
      const { tools: available } = await rpc("tools/list", {});
      check(
        tools.every((name) => available.some((t) => t.name === name)),
        "Some required tools are unavailable.",
      );
      return {
        connected: true,
        origin,
        version: init.serverInfo.version,
        tools: available.length,
      };
    },
    async call(name, args = {}) {
      const response = await rpc("tools/call", { name, arguments: args });
      const text = response.content?.[0]?.text;
      check(!response.isError, text || "Tool failed.");
      const result = response.structuredContent ?? JSON.parse(text);
      check(!result.error, result.error);
      return result;
    },
    async download(id, out, flags) {
      const {
        url,
        sha256: single,
        files,
      } = await this.call("download_signed_pdf", { id });
      const index = flags.file == null ? undefined : Number(flags.file);
      const only = !!flags["audit-only"],
        audit = only || !!flags.audit;
      check(
        index === undefined ||
          (!only && Number.isInteger(index) && files?.[index]),
        "Use a zero-based PDF index.",
      );
      const zip =
        !only && (audit || (index === undefined && files?.length > 1));
      check(
        !zip || /\.zip$/i.test(out),
        "Multiple files require a .zip destination.",
      );
      check(url === origin + "/api/download", "Unexpected download origin.");
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: headers.Authorization,
        },
        body: JSON.stringify({
          id,
          fileIndex: index,
          indices: only ? [] : undefined,
          audit,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(300000),
      });
      check(
        res.ok &&
          res.headers
            .get("content-type")
            ?.startsWith(zip ? "application/zip" : "application/pdf"),
        "Download failed.",
      );
      const pdf = Buffer.from(await res.arrayBuffer());
      const sha256 =
        zip || only
          ? res.headers.get("X-SignKit-SHA256")
          : index === undefined
            ? single
            : files[index].signedHash;
      check(
        createHash("sha256").update(pdf).digest("hex") === sha256,
        "Signed PDF checksum mismatch.",
      );
      await writeFile(out, pdf, { flag: "wx", mode: 0o600 });
      return { file: resolve(out), sha256 };
    },
  };
}
function parseField(value) {
  const parts = value.split(",");
  const [page, x, y, w, h] = parts.map(Number);
  check(
    parts.length === 5 &&
      parts.every((v) => v.trim() && Number.isFinite(Number(v))) &&
      Number.isInteger(page) &&
      page >= 1 &&
      page <= 200 &&
      x >= 0 &&
      y >= 0 &&
      w >= 0.05 &&
      h >= 0.015 &&
      x + w <= 1.00001 &&
      y + h <= 1.00001,
    "Use --field page,x,y,w,h with one-based pages and normalized coordinates.",
  );
  return { page, x, y, w, h };
}
async function create(client, path, values, prepare) {
  const { name, to } = values,
    fields = (values.field || []).map(parseField);
  if (prepare)
    check(
      name?.trim() &&
        name.length <= 160 &&
        to &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) &&
        fields.length > 0 &&
        fields.length <= 40,
      "Specify --name, --to and 1–40 --field values.",
    );
  const title = (values.title ?? basename(path).replace(/\.pdf$/i, "")).trim();
  check(title && title.length <= 160, "Provide a title of 1–160 characters.");
  const paths = [path, ...(values.attach ?? [])];
  check(paths.length <= 5, "Choose at most five PDFs.");
  const files = [];
  let total = 0;
  for (const path of paths) {
    const info = await stat(path);
    total += info.size;
    check(
      info.isFile() && total <= 20 * 1024 ** 2,
      "Choose a PDF of at most 20 MB.",
    );
    const bytes = await readFile(path);
    check(bytes.subarray(0, 5).toString() === "%PDF-", "Choose a PDF.");
    const { url } = await client.call("create_upload");
    const target = new URL(url);
    check(
      target.protocol === "https:" ||
        ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname),
      "Insecure upload target.",
    );
    const res = await fetch(target, {
      method: "POST",
      redirect: "error",
      body: bytes,
      headers: { "Content-Type": "application/pdf" },
      signal: AbortSignal.timeout(300000),
    });
    check(
      res.ok,
      res.status === 413 ? "Storage quota exceeded." : "Upload failed.",
    );
    const { storageId } = await res.json();
    files.push({ name: basename(path).slice(0, 160), storageId });
  }
  const doc = await client.call("create_draft", {
    title,
    files,
    ...(files.length === 1 ? { storageId: files[0].storageId } : {}),
  });
  if (!prepare) return doc;
  try {
    return await client.call("prepare_draft", {
      id: doc._id,
      version: doc.updated,
      title,
      name: name.trim(),
      email: to,
      fields,
    });
  } catch {
    throw new Error(
      "Draft " +
        doc._id +
        " was created. Check its pages and recipient before editing it in SignKit.",
    );
  }
}
async function run() {
  const {
    values: v,
    positionals: [command, arg, ...rest],
  } = parseArgs({ options, allowPositionals: true });
  if (!command || v.help || command === "help") return v.json ? { help } : help;
  const args = {
    mcp: ["credentials"],
    login: ["credentials"],
    logout: [],
    setup: ["client", "dry-run"],
    doctor: [],
    usage: [],
    "create-account": ["quota-mib", "out", "confirm"],
    list: [],
    status: [],
    upload: ["title", "attach"],
    prepare: ["title", "field", "to", "name"],
    send: ["confirm", "link-only", "version"],
    link: ["confirm"],
    remind: ["confirm"],
    revoke: ["confirm"],
    download: ["out", "file", "audit", "audit-only"],
  };
  check(Object.hasOwn(args, command), "Unknown command. See signkit --help.");
  check(
    Object.keys(v).every((k) => ["url", "json", ...args[command]].includes(k)),
    "Unexpected flag for " + command + ". See signkit --help.",
  );
  check(
    !rest.length &&
      (!["login", "logout", "mcp", "setup", "usage", "list", "doctor"].includes(
        command,
      ) ||
        !arg),
    "Unexpected arguments.",
  );
  if (
    ![
      "login",
      "logout",
      "mcp",
      "setup",
      "usage",
      "list",
      "doctor",
      "status",
    ].includes(command)
  )
    check(arg, "Missing file or document ID.");
  if (["send", "remind", "revoke", "link"].includes(command))
    check(v.confirm, "Review the request and specify --confirm.");
  if (command === "send")
    check(
      Number.isSafeInteger(Number(v.version)) && Number(v.version) > 0,
      "Provide --version from the reviewed draft updated value.",
    );
  if (command === "download") check(v.out, "Provide --out FILE.");
  if (command === "create-account") {
    check(
      !v.url && process.env.APP_URL && process.env.SIGNKIT_OWNER_KEY,
      "Use APP_URL and SIGNKIT_OWNER_KEY from the private operator environment. Do not override --url.",
    );
    const origin = await baseURL(process.env.APP_URL);
    check(
      v.confirm && v.out?.endsWith(".txt"),
      "Review the account and provide --out FILE.txt and --confirm.",
    );
    const q = v["quota-mib"];
    check(
      q === "unlimited" || /^\d{1,8}$/.test(q ?? ""),
      "Specify --quota-mib NUMBER or unlimited.",
    );
    const file = await open(v.out, "wx", 0o600);
    try {
      const res = await fetch(origin + "/api/admin", {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + process.env.SIGNKIT_OWNER_KEY,
        },
        body: JSON.stringify({
          op: "create",
          name: arg,
          quota: q === "unlimited" ? null : Number(q) * 1048576,
        }),
      });
      check(
        res.ok && res.headers.get("content-type")?.startsWith("text/plain"),
        "Account creation failed. Check Settings before retrying.",
      );
      const text = await res.text();
      check(
        /^SIGNKIT_MCP_KEY=sk_[0-9a-f]{64}$/m.test(text),
        "Unexpected export.",
      );
      await file.writeFile(text);
      return { account: res.headers.get("x-signkit-account"), file: v.out };
    } finally {
      await file.close();
    }
  }
  const origin = await baseURL(v.url || process.env.SIGNKIT_URL);
  if (command === "mcp") return bridge(origin, v.credentials);
  const verifyKey = async (key) => (await connect(origin, key)).doctor();
  const verify = async () => {
    const key = await credential(origin);
    return key
      ? verifyKey(key)
      : { origin, connected: false, auth: "login_required", next: loginHint };
  };
  if (command === "login") return login(origin, v.credentials, verifyKey);
  if (command === "logout") return logout(origin);
  if (command === "doctor") return verify();
  if (command === "setup")
    return setup({
      origin,
      client: v.client,
      dryRun: v["dry-run"],
      verify,
    });
  const c = await connect(origin, await credential(origin));
  switch (command) {
    case "usage":
      return c.call("get_usage");
    case "list":
    case "status":
      return arg
        ? c.call("get_document", { id: arg })
        : c.call("list_documents");
    case "prepare":
    case "upload":
      return create(c, arg, v, command === "prepare");
    case "download":
      return c.download(arg, v.out, v);
    case "send": {
      const r = await c.call("request_signature", {
        id: arg,
        version: Number(v.version),
        sendEmail: !v["link-only"],
        confirmed: true,
      });
      if (v["link-only"]) return r;
      check(
        r.email === "accepted",
        "Check the request before retrying. Email acceptance was not confirmed.",
      );
      return { id: arg, email: r.email, expires: r.expires };
    }
    case "link":
      return c.call("signing_link", { id: arg });
    case "remind":
      return c.call("send_reminder", { id: arg, confirmed: true });
    case "revoke":
      return c.call("revoke_request", { id: arg, confirmed: true });
  }
}
const json = process.argv.includes("--json");
try {
  const result = await run();
  if (result === undefined) {
    /* stdio already wrote the JSON-RPC replies. */
  } else if (json) console.log(JSON.stringify(result));
  else if (typeof result === "string") console.log(result);
  else if (Array.isArray(result)) console.table(result);
  else console.log(JSON.stringify(result, null, 2));
} catch (error) {
  const message = (
    error.code === "EEXIST"
      ? "Destination already exists. Choose another path."
      : error.message
  )
    .replaceAll(process.env.SIGNKIT_MCP_KEY || "\0", "[redacted]")
    .replace(/(?:sk_)?[a-f0-9]{64}/gi, "[redacted]");
  console.error(
    json ? JSON.stringify({ error: message }) : "SignKit: " + message,
  );
  process.exitCode = 1;
}
