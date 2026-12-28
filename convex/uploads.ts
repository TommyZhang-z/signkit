import { mutation, internalMutation } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { active, authorize, adjust, full, scope } from "./access";
export const ticket = mutation({
  args: { ...scope, token: v.string() },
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
    if (staged.length >= 5)
      throw new ConvexError("Too many open uploads. Try again in 15 minutes.");
    await ctx.db.insert("uploads", {
      tenant: a.tenant,
      token: a.token,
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
    if (!ticket || ticket.until <= Date.now() || ticket.claimed) return null;
    await active(ctx, ticket.tenant);
    await ctx.db.patch("uploads", ticket._id, { claimed: true });
    return ticket._id;
  },
});
export const attach = internalMutation({
  args: { id: v.id("uploads"), file: v.id("_storage") },
  handler: async (ctx, a) => {
    const ticket = await ctx.db.get("uploads", a.id);
    if (!ticket || ticket.until <= Date.now()) return false;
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
