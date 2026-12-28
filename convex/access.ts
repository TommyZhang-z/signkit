import { ConvexError, v } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
export const service = { key: v.string() };
export const scope = { ...service, tenant: v.string() };
export function authorize(value: string) {
  if (
    !process.env.SIGNKIT_SERVICE_KEY ||
    value !== process.env.SIGNKIT_SERVICE_KEY
  )
    throw new ConvexError("Unauthorized");
}
export const day = 86400000;
export const settings = (ctx: QueryCtx) => ctx.db.query("settings").unique();
export const account = (ctx: QueryCtx, tenant: string) =>
  ctx.db
    .query("accounts")
    .withIndex("tenant", (q) => q.eq("tenant", tenant))
    .unique();
export function admin(a: { key: string; tenant: string }) {
  authorize(a.key);
  if (a.tenant !== "owner") throw new ConvexError("Unauthorized");
}
export async function active(ctx: QueryCtx, tenant: string) {
  const a = await account(ctx, tenant);
  if (a?.disabled || (!a && tenant !== "owner"))
    throw new ConvexError("Unauthorized");
  return a;
}

// Changes to storage and the counters always commit in one Convex transaction.
// Reductions remain possible after an administrator lowers the limit.
export async function adjust(
  ctx: MutationCtx,
  tenant: string,
  bytes: number,
  reservation = 0,
  legacy = false,
) {
  const user = await account(ctx, tenant);
  if (!user && tenant !== "owner") throw new ConvexError("Unauthorized");
  const used = (user?.used ?? 0) + bytes,
    reserved = (user?.reserved ?? 0) + reservation;
  if (used < 0 || reserved < 0)
    throw new ConvexError("Invalid storage accounting.");
  if (
    !legacy &&
    bytes + reservation > 0 &&
    user?.quota != null &&
    used + reserved > user.quota
  )
    return false;
  if (user) await ctx.db.patch("accounts", user._id, { used, reserved });
  else
    await ctx.db.insert("accounts", {
      tenant,
      name: "Owner",
      quota: null,
      disabled: false,
      used,
      reserved,
    });
  return true;
}
export const full =
  "Storage quota reached. Free space or ask the operator to increase your limit.";
