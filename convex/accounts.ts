import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  account,
  active,
  admin,
  authorize,
  scope,
  service,
  settings,
} from "./access";

export const resolve = query({
  args: { ...service, digest: v.string() },
  handler: async (ctx, a) => {
    authorize(a.key);
    const key = await ctx.db
      .query("keys")
      .withIndex("digest", (q) => q.eq("digest", a.digest))
      .unique();
    if (!key) return null;
    const user = await account(ctx, key.tenant);
    return user?.disabled || (!user && key.tenant !== "owner")
      ? null
      : key.tenant;
  },
});
export const usage = query({
  args: { ...scope, now: v.number() },
  handler: async (ctx, a) => {
    authorize(a.key);
    const user = await active(ctx, a.tenant);
    const config = await settings(ctx);

    return {
      name: user?.name ?? "Owner",
      admin: a.tenant === "owner",
      used: user?.used ?? 0,
      reserved: user?.reserved ?? 0,
      quota: user?.quota ?? null,
      days: config?.days ?? 30,
      setup: config?.setup ?? false,
    };
  },
});
export const keys = query({
  args: { ...scope, target: v.string() },
  handler: async (ctx, a) => {
    admin(a);
    const keys = await ctx.db
      .query("keys")
      .withIndex("tenant", (q) => q.eq("tenant", a.target))
      .order("desc")
      .take(25);
    return keys.map(({ _id, label, suffix, _creationTime }) => ({
      id: _id,
      label,
      suffix,
      created: _creationTime,
    }));
  },
});
const quota = v.union(v.number(), v.null());
export const issue = mutation({
  args: {
    ...scope,
    target: v.string(),
    create: v.optional(v.object({ name: v.string(), quota })),
    digest: v.string(),
    label: v.string(),
    suffix: v.string(),
  },
  handler: async (ctx, a) => {
    admin(a);
    const tenant = a.target;
    const user = await account(ctx, tenant);
    if (a.create) {
      if (user || tenant === "owner") throw new ConvexError("Account exists.");
      await ctx.db.insert("accounts", {
        tenant,
        name: a.create.name,
        quota: a.create.quota,
        disabled: false,
        reserved: 0,
        used: 0,
      });
    } else await active(ctx, tenant);
    const existing = await ctx.db
      .query("keys")
      .withIndex("tenant", (q) => q.eq("tenant", tenant))
      .take(25);
    if (existing.length >= 25)
      throw new ConvexError("Revoke an unused key first.");
    return ctx.db.insert("keys", {
      tenant,
      label: a.label,
      suffix: a.suffix,
      digest: a.digest,
    });
  },
});
export const revoke = mutation({
  args: { ...scope, id: v.id("keys"), target: v.string() },
  handler: async (ctx, a) => {
    admin(a);
    const key = await ctx.db.get("keys", a.id);
    if (key?.tenant !== a.target) throw new ConvexError("Unauthorized");
    await ctx.db.delete("keys", a.id);
  },
});
export const members = query({
  args: { ...scope, now: v.number(), after: v.optional(v.string()) },
  handler: async (ctx, a) => {
    admin(a);
    const members = await ctx.db
      .query("accounts")
      .withIndex("tenant", (q) => q.gt("tenant", a.after ?? ""))
      .take(51);
    return {
      more: members.length > 50,
      items: members
        .slice(0, 50)
        .map(({ tenant, name, disabled, quota, used, reserved }) => ({
          tenant,
          name,
          disabled,
          quota,
          used,
          reserved,
        })),
    };
  },
});
export const update = mutation({
  args: { ...scope, target: v.string(), quota, disabled: v.boolean() },
  handler: async (ctx, a) => {
    admin(a);
    const user = await account(ctx, a.target);
    if (!user || (a.disabled && a.target === "owner"))
      throw new ConvexError("Invalid account.");
    await ctx.db.patch("accounts", user._id, {
      quota: a.quota,
      disabled: a.disabled,
    });
  },
});
export const configure = mutation({
  args: { ...scope, days: v.number() },
  handler: async (ctx, a) => {
    admin(a);
    if (!Number.isInteger(a.days) || a.days < 1 || a.days > 3650)
      throw new ConvexError("Invalid retention.");
    const config = await settings(ctx);
    if (config)
      await ctx.db.patch("settings", config._id, { days: a.days, setup: true });
    else await ctx.db.insert("settings", { days: a.days, setup: true });
    if (!(await account(ctx, "owner")))
      await ctx.db.insert("accounts", {
        tenant: "owner",
        name: "Owner",
        quota: null,
        disabled: false,
        reserved: 0,
        used: 0,
      });
  },
});
