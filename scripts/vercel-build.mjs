import { execFileSync } from "node:child_process";
import { setting } from "../lib/instance.mjs";
const run = (bin, ...args) => execFileSync(bin, args, { stdio: "inherit" });
// Existing deployments can continue to deploy Convex independently.
if (process.env.VERCEL_ENV === "production" && process.env.CONVEX_DEPLOY_KEY) {
  if (setting("SIGNKIT_OWNER_KEY").length < 32)
    throw new Error("Generate a long, random SIGNKIT_OWNER_KEY.");
  process.env.APP_URL = setting("APP_URL");
  run(
    process.execPath,
    "node_modules/convex/bin/main.js",
    "deploy",
    "--cmd-url-env-var-name",
    "NEXT_PUBLIC_CONVEX_URL",
    "--cmd",
    "npm run build",
    "-y",
  );
  run(process.execPath, "scripts/sync-backend.mjs");
} else {
  if (
    process.env.VERCEL_ENV === "production" &&
    !process.env.NEXT_PUBLIC_CONVEX_URL
  )
    throw new Error("Connect Convex to the project and redeploy.");
  run("npm", "run", "build");
}
