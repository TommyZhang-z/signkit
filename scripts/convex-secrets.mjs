// Node 22+, using the project's installed Convex CLI and existing login.
import { parseArgs, parseEnv } from "node:util";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

const { values, positionals: names } = parseArgs({
  options: {
    file: { type: "string", short: "f" },
    prod: { type: "boolean" },
    "dry-run": { type: "boolean" },
    deployment: { type: "string" },
    help: { type: "boolean" },
  },
  allowPositionals: true,
});
const usage =
  "npm run secrets -- --file .env.resend [--prod | --deployment NAME] [--dry-run] RESEND_API_KEY RESEND_FROM";
if (values.help) {
  console.log(usage);
  process.exit(0);
}
function fail(message) {
  console.error(message);
  process.exit(1);
}
if (!values.file || !names.length || (values.prod && values.deployment))
  fail(usage);
const deployment = values.prod ? "prod" : (values.deployment ?? "dev");
if (!/^[\w][\w.:\-/]*$/.test(deployment)) fail("Invalid deployment.");
let vars;
try {
  vars = parseEnv(readFileSync(values.file, "utf8"));
} catch {
  fail("Cannot read the input env file.");
}
for (const key of names) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) fail("Invalid variable name.");
  if (!Object.hasOwn(vars, key) || !vars[key].trim())
    fail("Missing or empty variable: " + key);
  if (vars[key].includes("\0")) fail("Invalid variable: " + key);
}
const require = createRequire(import.meta.url);
const cli = resolve(
  dirname(require.resolve("convex/package.json")),
  "bin/main.js",
);
console.log("Convex deployment:", deployment);
for (const key of new Set(names)) {
  if (values["dry-run"]) {
    console.log("Would set", key);
    continue;
  }
  // No secret in argv, terminal output, shell expansion, or temporary files.
  const r = spawnSync(
    process.execPath,
    [cli, "env", "set", key, "--deployment", deployment],
    {
      input: vars[key],
      stdio: ["pipe", "ignore", "pipe"],
      timeout: 90000,
    },
  );
  if (r.status !== 0)
    fail(
      "Could not set " +
        key +
        ". Check your Convex login and deployment. Earlier writes may have succeeded.",
    );
  console.log("Set", key);
}
