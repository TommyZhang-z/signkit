import { createHmac } from "node:crypto";
// The Marketplace template needs just one high entropy root secret.
// Explicit independent keys always win, including upgrades from v0.2.
export function setting(name) {
  const value = process.env[name]?.trim();
  if (value) return value;
  if (name === "APP_URL" && process.env.VERCEL_PROJECT_PRODUCTION_URL)
    return "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const owner = process.env.SIGNKIT_OWNER_KEY?.trim();
  if (
    owner &&
    owner.length >= 32 &&
    ["SIGNKIT_SERVICE_KEY", "SIGNKIT_SIGNING_KEY", "SIGNKIT_MCP_KEY"].includes(
      name,
    )
  )
    return createHmac("sha256", owner)
      .update("signkit/v1/" + name)
      .digest("hex");
  throw new Error("Missing " + name);
}
