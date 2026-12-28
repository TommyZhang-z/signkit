// Build a dependency-free, origin-specific npm archive from an explicit allowlist.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import meta from "../packages/cli/package.json" with { type: "json" };
import app from "../package.json" with { type: "json" };
const origin = (
  process.env.APP_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL
    : "http://localhost:3000")
).replace(/\/$/, "");
const u = new URL(origin);
if (
  u.origin !== origin ||
  !(
    u.protocol === "https:" ||
    (u.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))
  )
)
  throw new Error("APP_URL must be an HTTPS origin or loopback.");
if (meta.version !== app.version)
  throw new Error("Align CLI and app versions before building.");
const out = resolve("public");
const name = "signkit-" + meta.version + ".tgz";
const latest = "signkit-latest.tgz";
const skill = readFileSync("skills/signkit/SKILL.md", "utf8");

function publish(filename, bytes) {
  writeFileSync(join(out, filename), bytes);
  writeFileSync(
    join(out, filename + ".sha256"),
    createHash("sha256").update(bytes).digest("hex") + "  " + filename + "\n",
  );
}

const files = {
  "packages/cli/package.json": "package.json",
  "packages/cli/signkit.mjs": "signkit.mjs",
  "packages/cli/setup.mjs": "setup.mjs",
  LICENSE: "LICENSE",
  "skills/signkit/SKILL.md": "skill/SKILL.md",
  "skills/signkit/agents/openai.yaml": "skill/agents/openai.yaml",
};
function pack(version, archive) {
  const sources = { ...files };
  if (!["0.3.0", "0.4.0"].includes(version))
    sources["packages/cli/credentials.mjs"] = "credentials.mjs";
  const root = mkdtempSync(join(tmpdir(), "signkit-pack-"));
  try {
    // Only source files are archived. Self-hosted builds must use their own origin.
    if (archive)
      execFileSync("tar", [
        "-xzf",
        archive,
        "-C",
        root,
        ...Object.keys(sources),
      ]);
    const stage = join(root, "package");
    mkdirSync(join(stage, "skill/agents"), { recursive: true });
    for (const [source, dest] of Object.entries(sources))
      copyFileSync(archive ? join(root, source) : source, join(stage, dest));
    writeFileSync(join(stage, "instance.json"), JSON.stringify({ origin }));
    const [pack] = JSON.parse(
      execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--offline"], {
        cwd: stage,
        encoding: "utf8",
      }),
    );
    if (pack.version !== version || pack.name !== meta.name)
      throw Error("Unexpected CLI release: " + version);
    return readFileSync(join(stage, pack.filename));
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}
const current = pack(meta.version);
publish(name, current);
publish(latest, current);
for (const file of readdirSync("packages/releases")) {
  const version = /^(\d+\.\d+\.\d+)\.tar\.gz$/.exec(file)?.[1];
  if (!version || version === meta.version) continue;
  publish(
    "signkit-" + version + ".tgz",
    pack(version, join("packages/releases", file)),
  );
}
const page = (file) =>
  readFileSync("docs/" + file, "utf8")
    .replaceAll("{{ORIGIN}}", origin)
    .replaceAll("{{TARBALL}}", origin + "/" + name)
    .replaceAll("{{LATEST}}", origin + "/" + latest);
const guide = page("install.md"),
  index = page("llms.txt");
for (const [file, body] of Object.entries({
  "skill.md": skill,
  "install.md": guide,
  "llms.txt": index,
  "llms-full.txt": [index, guide, skill].join("\n"),
}))
  writeFileSync(join(out, file), body);
console.log("Prepared SignKit CLI " + meta.version + " and agent guides.");
