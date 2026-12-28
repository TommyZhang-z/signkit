import { mutation, internalMutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { ConvexError, v } from "convex/values";
import { active, authorize, adjust, full, scope } from "./access";
export async function authorizedParent(
  ctx: QueryCtx,
  t: Pick<Doc<"uploads">, "tenant" | "parent">,
) {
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
    const until = now + 900000;
    if (a.browser && (!a.parent || !(await authorizedParent(ctx, a))))
      throw new ConvexError("Unauthorized");
    const sessionId = a.browser
      ? await ctx.db.insert("uploadSessions", {
          tenant: a.tenant,
          parent: a.parent!,
          until,
          expected: tokens.length,
          purgeAt: until + 86400000,
        })
      : undefined;
    for (const [slot, token] of tokens.entries())
      await ctx.db.insert("uploads", {
        tenant: a.tenant,
        token,
        browser: a.browser,
        parent: a.parent,
        until,
        sessionId,
        slot: sessionId ? slot : undefined,
        claimed: false,
      });
    return sessionId ? { sessionId, expiresAt: until } : null;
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
      sessionId: t.sessionId,
      slot: t.slot,
      name: user?.name ?? "Owner",
      file: t.file,
      claimed: t.claimed,
    };
  },
});

const sessionArgs = {
  ...scope,
  parent: v.string(),
  sessionId: v.id("uploadSessions"),
};
async function ownedSession(
  ctx: QueryCtx,
  a: { tenant: string; parent: string; sessionId: Id<"uploadSessions"> },
) {
  const s = await ctx.db.get("uploadSessions", a.sessionId);
  if (
    !s ||
    s.tenant !== a.tenant ||
    s.parent !== a.parent ||
    !(await authorizedParent(ctx, s))
  )
    return null;
  await active(ctx, a.tenant);
  return s;
}
const slots = (ctx: QueryCtx, id: Id<"uploadSessions">) =>
  ctx.db
    .query("uploads")
    .withIndex("session", (q) => q.eq("sessionId", id))
    .take(5);
async function describe(ctx: QueryCtx, s: Doc<"uploadSessions">, now: number) {
  const meta = {
    sessionId: s._id,
    expectedFiles: s.expected,
    expiresAt: s.until,
  };
  if (s.document) {
    const doc = await ctx.db.get("documents", s.document);
    if (
      !doc ||
      (doc.tenant ?? "owner") !== s.tenant ||
      (doc.deleteAt && doc.deleteAt <= now)
    )
      return { ...meta, status: "unavailable" };
    return {
      ...meta,
      status: "completed",
      uploadedFiles: s.expected,
      documentId: s.document,
      documentState: doc.state,
    };
  }
  if (s.cancelled || now >= s.until)
    return { ...meta, status: s.cancelled ? "cancelled" : "expired" };
  const rows = await slots(ctx, s._id);
  return {
    ...meta,
    uploadedFiles: rows.filter((r) => r.file).length,
    status:
      rows.length !== s.expected
        ? "failed"
        : rows.some((r) => r.claimed)
          ? "uploading"
          : "waiting",
  };
}
export const status = query({
  args: { ...sessionArgs, now: v.number() },
  handler: async (ctx, a) => {
    authorize(a.key);
    const s = await ownedSession(ctx, a);
    return s ? describe(ctx, s, a.now) : null;
  },
});
export const cancelSession = mutation({
  args: sessionArgs,
  handler: async (ctx, a) => {
    authorize(a.key);
    const s = await ownedSession(ctx, a);
    if (!s) return null;
    const now = Date.now();
    if (s.document || s.cancelled || s.until <= now)
      return describe(ctx, s, now);
    for (const row of await slots(ctx, s._id)) {
      if (row.file) await ctx.storage.delete(row.file);
      if (row.size) await adjust(ctx, s.tenant, -row.size);
      await ctx.db.delete("uploads", row._id);
    }
    await ctx.db.patch("uploadSessions", s._id, { cancelled: true });
    return describe(ctx, { ...s, cancelled: true }, now);
  },
});
