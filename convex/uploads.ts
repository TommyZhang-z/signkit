import { mutation, internalMutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { ConvexError, v } from "convex/values";
import { active, authorize, adjust, full, scope } from "./access";
async function authorizedParent(ctx: QueryCtx, t: Doc<"uploads">) {
  if (!t.parent || t.parent === "owner") return true;
  const key = await ctx.db
    .query("keys")
    .withIndex("digest", (q) => q.eq("digest", t.parent!))
    .unique();
  return key?.tenant === t.tenant;
}
export const ticket = mutation({
  args: {
    ...scope,
    token: v.string(),
    additional: v.optional(v.array(v.string())),
    browser: v.optional(v.boolean()),
    parent: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    authorize(a.key);
    const now = Date.now();
    const user = await active(ctx, a.tenant);
    if (user?.quota != null && user.used + user.reserved >= user.quota)
      throw new ConvexError(full);
    const staged = await ctx.db
      .query("uploads")
      .withIndex("tenant", (q) => q.eq("tenant", a.tenant).gt("until", now))
      .take(5);
    const tokens = [a.token, ...(a.additional ?? [])];
    if (staged.length + tokens.length > 5)
      throw new ConvexError("Too many open uploads. Try again in 15 minutes.");
    for (const token of tokens)
      await ctx.db.insert("uploads", {
        tenant: a.tenant,
        token,
        browser: a.browser,
        parent: a.parent,
        until: now + 900000,
        claimed: false,
      });
  },
});
export const claim = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, a) => {
    const ticket = await ctx.db
      .query("uploads")
      .withIndex("token", (q) => q.eq("token", a.token))
      .unique();
    if (
      !ticket ||
      ticket.until <= Date.now() ||
      ticket.claimed ||
      !(await authorizedParent(ctx, ticket))
    )
      return null;
    await active(ctx, ticket.tenant);
    await ctx.db.patch("uploads", ticket._id, { claimed: true });
    return ticket._id;
  },
});
export const attach = internalMutation({
  args: { id: v.id("uploads"), file: v.id("_storage") },
  handler: async (ctx, a) => {
    const ticket = await ctx.db.get("uploads", a.id);
    if (
      !ticket ||
      ticket.until <= Date.now() ||
      !(await authorizedParent(ctx, ticket))
    )
      return false;
    const meta = await ctx.db.system.get(a.file);
    await active(ctx, ticket.tenant);
    if (!meta || !(await adjust(ctx, ticket.tenant, meta.size))) {
      await ctx.db.delete("uploads", ticket._id);
      return false;
    }

    await ctx.db.patch("uploads", a.id, { file: a.file, size: meta.size });
    return true;
  },
});

export const browser = query({
  args: { key: v.string(), token: v.string(), now: v.number() },
  handler: async (ctx, a) => {
    authorize(a.key);
    const t = await ctx.db
      .query("uploads")
      .withIndex("token", (q) => q.eq("token", a.token))
      .unique();
    if (!t?.browser || t.until <= a.now) return null;
    const user = await active(ctx, t.tenant);
    if (!(await authorizedParent(ctx, t))) return null;
    return {
      tenant: t.tenant,
      name: user?.name ?? "Owner",
      file: t.file,
      claimed: t.claimed,
    };
  },
});
