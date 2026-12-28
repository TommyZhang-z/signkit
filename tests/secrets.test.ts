import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("secrets dry-run selects names without reading values aloud and validates all keys first", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "signkit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "vars");
  writeFileSync(file, 'ONE="test secret"\nTWO=ignoreme\nEMPTY=\n', {
    mode: 0o600,
  });
  const run = (...args: string[]) =>
    spawnSync(
      process.execPath,
      ["scripts/convex-secrets.mjs", "-f", file, "--dry-run", ...args],
      { encoding: "utf8" },
    );
  const result = run("--prod", "ONE");
  assert.equal(result.status, 0);
  assert.match(result.stdout, /prod/);
  assert.match(result.stdout, /ONE/);
  assert.doesNotMatch(
    result.stdout + result.stderr,
    /ignoreme|TWO|test secret/,
  );
  for (const bad of ["EMPTY", "MISSING", "1BAD"]) {
    const fail = run("ONE", bad);
    assert.notEqual(fail.status, 0);
    assert.equal(fail.stdout, "");
  }
});
