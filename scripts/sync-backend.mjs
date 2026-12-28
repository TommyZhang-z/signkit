import { spawnSync } from "node:child_process";
import { setting } from "../lib/instance.mjs";
for (const name of ["SIGNKIT_SERVICE_KEY", "APP_URL"]) {
  const r = spawnSync(
    process.execPath,
    ["node_modules/convex/bin/main.js", "env", "set", name],
    { input: setting(name), stdio: ["pipe", "ignore", "pipe"] },
  );
  if (r.status !== 0)
    throw new Error(
      "Could not set " + name + " on the selected Convex deployment.",
    );
}
