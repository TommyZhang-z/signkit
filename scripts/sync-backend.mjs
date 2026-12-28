import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { setting } from "../lib/instance.mjs";
for (const name of ["SIGNKIT_SERVICE_KEY", "APP_URL", "SIGNKIT_OWNER_DIGEST"]) {
  const r = spawnSync(
    process.execPath,
    ["node_modules/convex/bin/main.js", "env", "set", name],
    {
      input:
        name === "SIGNKIT_OWNER_DIGEST"
          ? createHash("sha256")
              .update(setting("SIGNKIT_MCP_KEY"))
              .digest("hex")
          : setting(name),
      stdio: ["pipe", "ignore", "pipe"],
    },
  );
  if (r.status !== 0)
    throw new Error(
      "Could not set " + name + " on the selected Convex deployment.",
    );
}
