import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { version } from "../packages/cli/package.json";

test("a clean deployment serves pinned and latest installers for its own origin", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "signkit-publish-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of [
    "scripts/agent-assets.mjs",
    "packages/cli",
    "packages/releases",
    "skills/signkit",
    "docs/install.md",
    "docs/llms.txt",
    "package.json",
    "LICENSE",
  ])
    cpSync(path, join(dir, path), { recursive: true });
  const origin = "https://sign.example.org";
  const out = join(dir, "public");
  mkdirSync(out);
  execFileSync(process.execPath, ["scripts/agent-assets.mjs"], {
    cwd: dir,
    env: { ...process.env, APP_URL: origin },
  });
  const guide = readFileSync(join(out, "install.md"), "utf8");
  assert.ok(guide.includes(origin + "/signkit-latest.tgz setup"));
  assert.ok(!guide.includes("{{"));
  for (const tag of new Set([
    "0.3.0",
    "0.4.0",
    "0.5.0",
    "0.6.0",
    version,
    "latest",
  ])) {
    const name = "signkit-" + tag + ".tgz",
      file = join(out, name);
    const data = readFileSync(file);
    assert.equal(
      readFileSync(file + ".sha256", "utf8"),
      createHash("sha256").update(data).digest("hex") + "  " + name + "\n",
    );
    const metadata = (name: string) =>
      JSON.parse(
        execFileSync("tar", ["-xOf", file, "package/" + name + ".json"], {
          encoding: "utf8",
        }),
      );
    assert.deepEqual(metadata("instance"), { origin });
    assert.equal(metadata("package").version, tag === "latest" ? version : tag);
    if (tag === "latest")
      assert.deepEqual(
        data,
        readFileSync(join(out, "signkit-" + version + ".tgz")),
      );
  }
});
