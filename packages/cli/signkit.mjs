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
// Never pass URLs, credential headers or platform error descriptions into diagnostics.
async function network(stage, url, options) {
  try {
    return await fetch(url, options);
  } catch (e) {
    const cause = e.cause?.code ?? e.cause?.errors?.[0]?.code;
    const code =
      typeof cause === "string" && /^[A-Z_0-9]{2,45}$/.test(cause)
        ? cause
        : e.name === "TimeoutError"
          ? "TIMEOUT"
          : "NETWORK_ERROR";
    const hint = ["ENOTFOUND", "EAI_AGAIN"].includes(code)
      ? "DNS lookup failed"
      : /TIMEOUT|TIMEDOUT/.test(code)
        ? "Connection timed out"
        : /CERT|TLS|SSL/.test(code)
          ? "Check TLS and certificate trust"
          : /EACCES|EPERM/.test(code)
            ? "Check network permissions in this environment"
            : "Check network access, proxy settings and sandbox policy in this environment";
    throw Object.assign(
      Error(
        stage +
          " failed (" +
          code +
          "). " +
          hint +
          "." +
          (stage === "PDF upload"
            ? " Check upload network access before retrying."
            : ""),
      ),
      { stage, code },
    );
  }
}
async function probeUpload(origin, endpoint) {
  if (!endpoint) return { status: "not_advertised" };
  try {
    const u = new URL(endpoint);
    const trusted =
      u.origin === origin ||
      (u.protocol === "https:" &&
        u.hostname.endsWith(".convex.site") &&
        !u.port);
    if (
      !trusted ||
      u.username ||
      u.password ||
      u.hash ||
      u.search ||
      !["/upload", "/api/upload"].includes(u.pathname)
    )
      return { status: "skipped" };
    const r = await network("Upload preflight", u, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const cors =
      u.origin === origin ||
      r.headers.get("access-control-allow-origin") === origin;
    return { status: r.ok && cors ? "ok" : "failed", http: r.status, cors };
  } catch (e) {
    return {
      status: "failed",
      code: e.stage ? e.code : "INVALID_ENDPOINT",
      hint: e.stage ? e.message : "Check the upload endpoint.",
    };
  }
}
// Both CLI operations and stdio use the same stateless SignKit HTTP endpoint.
function transport(origin, key) {
  const headers = {
    "Content-Type": "application/json",
    ...(key ? { Authorization: "Bearer " + key } : {}),
    Accept: "application/json, text/event-stream",
  };
  const post = async (message, auth = key) => {
    const res = await network("MCP", origin + "/api/mcp", {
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
// Local-only tool. Never forward a local path or shell command to the remote server.
function localTool() {
  if (!process.env.SIGNKIT_IMPORT_DIR && process.platform !== "darwin") return;
  return {
    name: "import_local_pdf",
    description:
      "Import local PDF files into one private draft. On Mac omit filenames to let the sender select PDFs in the system picker. Filenames are accepted only for the operator-configured SIGNKIT_IMPORT_DIR. No email.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 160 },
        filenames: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 5,
        },
      },
      additionalProperties: false,
    },
    annotations: {
      destructiveHint: false,
      openWorldHint: true,
      readOnlyHint: false,
    },
  };
}
async function localFiles(options, origin) {
  const { realpath } = await import("node:fs/promises");
  const { isAbsolute, join } = await import("node:path");
  const { filenames, title } = options;
  check(
    !Object.keys(options).some((k) => !["filenames", "title"].includes(k)) &&
      (title === undefined ||
        (typeof title === "string" && title.trim() && title.length <= 160)),
    "Invalid local import.",
  );
  if (filenames !== undefined) {
    const dir = process.env.SIGNKIT_IMPORT_DIR;
    check(
      dir &&
        isAbsolute(dir) &&
        Array.isArray(filenames) &&
        filenames.length &&
        filenames.length <= 5,
      "No import directory.",
    );
    const root = await realpath(dir);
    check(root !== "/", "Unsafe import directory.");
    return filenames.map((name) => {
      check(
        typeof name === "string" &&
          /^[^.\\/\x00-\x1f][^\\/\x00-\x1f]*\.pdf$/i.test(name),
        "Use a PDF filename.",
      );
      return join(root, name);
    });
  }
  check(process.platform === "darwin", "System picker unavailable.");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const { stdout } = await promisify(execFile)(
    "/usr/bin/osascript",
    [
      "-l",
      "JavaScript",
      "-e",
      'function run(argv){const app=Application.currentApplication();app.includeStandardAdditions=true;const selected=app.chooseFile({withPrompt:"Upload PDFs to "+argv[0]+" as a private SignKit draft",ofType:["com.adobe.pdf"],multipleSelectionsAllowed:true});return JSON.stringify(selected.map(p=>p.toString()))}',
      origin,
    ],
    { timeout: 120000 },
  );
  const paths = JSON.parse(stdout);
  check(
    Array.isArray(paths) &&
      paths.length &&
      paths.length <= 5 &&
      paths.every((p) => isAbsolute(p) && /\.pdf$/i.test(p)),
    "Choose 1–5 PDFs.",
  );
  return paths;
}
async function readLocal(paths) {
  const { constants } = await import("node:fs");
  const batch = [];
  let remaining = 20 * 1024 ** 2;
  for (const path of paths) {
    const fd = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const info = await fd.stat();
      check(
        info.isFile() &&
          info.nlink === 1 &&
          info.size <= remaining &&
          info.size >= 5,
        "Invalid local PDF.",
      );
      const bytes = Buffer.alloc(info.size);
      let offset = 0;
      while (offset < bytes.length) {
        const r = await fd.read(bytes, offset, bytes.length - offset, offset);
        check(r.bytesRead, "File changed.");
        offset += r.bytesRead;
      }
      check(bytes.subarray(0, 5).toString() === "%PDF-", "Invalid PDF.");
      batch.push({ path, bytes });
      remaining -= bytes.length;
    } finally {
      await fd.close();
    }
  }
  return batch;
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
      if (
        request.method === "tools/call" &&
        request.params?.name === "import_local_pdf"
      ) {
        if (request.id === undefined) continue;
        const reply = (result) =>
          send({ jsonrpc: "2.0", id: request.id, result });
        try {
          const options = request.params.arguments ?? {};
          const paths = await localFiles(options, origin);
          const batch = await readLocal(paths);
          const doc = await create(
            await connect(origin, key),
            paths[0],
            { title: options.title },
            false,
            batch,
          );
          reply({ content: [{ type: "text", text: JSON.stringify(doc) }] });
        } catch {
          reply({
            isError: true,
            content: [
              {
                type: "text",
                text: "Local import cancelled or failed. Select 1–5 regular PDFs (20 MiB combined) in the Mac picker or use filenames in a configured import directory. Check draft status before retrying.",
              },
            ],
          });
        }
        continue;
      }
      const response = await post(request, key);
      if (
        request.method === "tools/list" &&
        response?.result?.tools &&
        !response.result.nextCursor &&
        localTool()
      ) {
        response.result.tools.push(localTool());
      }
      if (response) send(response);
    } catch (e) {
      if (request.id !== undefined)
        send({
          jsonrpc: "2.0",
          id: request.id,
          error: {
            code: -32000,
            message:
              e.code === "UNAUTHORIZED" || e.stage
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
    async doctor(probe = false) {
      const { tools: available } = await rpc("tools/list", {});
      check(
        tools.every((name) => available.some((t) => t.name === name)),
        "Some required tools are unavailable.",
      );
      const features = {
        browserUpload: available.some(
          (t) => t.name === "create_upload_session",
        ),
        pagePreview: available.some((t) => t.name === "get_document_preview"),
      };
      let checks = {};
      if (probe) {
        const result = await rpc("tools/call", {
          name: "get_usage",
          arguments: { diagnostics: true },
        });
        check(
          !result.isError,
          "Authenticated get_usage failed. Check your workspace permissions.",
        );
        let endpoint;
        try {
          endpoint = (
            result.structuredContent ?? JSON.parse(result.content?.[0]?.text)
          ).uploadEndpoint;
        } catch {}
        const uploadPreflight = await probeUpload(origin, endpoint);
        checks = {
          authenticated: true,
          uploadPreflight,
          uploadTested: false,
          ...(uploadPreflight.status === "failed"
            ? {
                next: "Check upload network access.",
              }
            : {}),
        };
      }
      return {
        connected: true,
        cliVersion: meta.version,
        features,
        ...checks,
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
      const res = await network("Signed download", url, {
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
async function create(client, path, values, prepare, batch) {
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
  for (const { path, bytes: provided } of batch ??
    paths.map((path) => ({ path }))) {
    let bytes = provided;
    if (!bytes) {
      const info = await stat(path);
      total += info.size;
      check(
        info.isFile() && total <= 20 * 1024 ** 2,
        "Choose a PDF of at most 20 MB.",
      );
      bytes = await readFile(path);
    }
    check(bytes.subarray(0, 5).toString() === "%PDF-", "Choose a PDF.");
    const { url } = await client.call("create_upload");
    const target = new URL(url);
    check(
      target.protocol === "https:" ||
        ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname),
      "Insecure upload target.",
    );
    const res = await network("PDF upload", target, {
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
  const verify = async (probe = false) => {
    const key = await credential(origin);
    return key
      ? (await connect(origin, key)).doctor(probe)
      : { origin, connected: false, auth: "login_required", next: loginHint };
  };
  if (command === "login") return login(origin, v.credentials, verifyKey);
  if (command === "logout") return logout(origin);
  if (command === "doctor") return verify(true);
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
    json
      ? JSON.stringify({
          error: message,
          ...(error.stage ? { stage: error.stage, code: error.code } : {}),
        })
      : "SignKit: " + message,
  );
  process.exitCode = 1;
}
