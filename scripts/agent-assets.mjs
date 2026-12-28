// Build a dependency-free, origin-specific npm archive from an explicit allowlist.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  writeFileSync,
  readFileSync,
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
const stage = mkdtempSync(join(tmpdir(), "signkit-pack-"));
const skill = readFileSync("skills/signkit/SKILL.md", "utf8");
try {
  mkdirSync(join(stage, "skill/agents"), { recursive: true });
  for (const file of ["package.json", "signkit.mjs", "setup.mjs"])
    copyFileSync("packages/cli/" + file, join(stage, file));
  copyFileSync("LICENSE", join(stage, "LICENSE"));
  writeFileSync(join(stage, "instance.json"), JSON.stringify({ origin }));
  writeFileSync(join(stage, "skill/SKILL.md"), skill);
  copyFileSync(
    "skills/signkit/agents/openai.yaml",
    join(stage, "skill/agents/openai.yaml"),
  );
  const [pack] = JSON.parse(
    execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--offline"], {
      cwd: stage,
      encoding: "utf8",
    }),
  );
  const bytes = readFileSync(join(stage, pack.filename));
  writeFileSync(join(out, name), bytes);
  writeFileSync(
    join(out, name + ".sha256"),
    createHash("sha256").update(bytes).digest("hex") + "  " + name + "\n",
  );
} finally {
  rmSync(stage, { force: true, recursive: true });
}
const page = (file) =>
  readFileSync("docs/" + file, "utf8")
    .replaceAll("{{ORIGIN}}", origin)
    .replaceAll("{{TARBALL}}", origin + "/" + name);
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
