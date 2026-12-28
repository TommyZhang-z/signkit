import { v, ConvexError } from "convex/values";
import {
  mutation,
  query,
  internalMutation,
  type MutationCtx,
} from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { details } from "./schema";

import {
  authorize,
  adjust,
  full,
  day,
  service,
  scope,
  settings,
} from "./access";
import type { QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
const byId = { ...scope, id: v.id("documents") };
const live = (d: Document, now: number) => !d.deleteAt || d.deleteAt > now;
async function owned(
  ctx: QueryCtx,
  a: { id: Id<"documents">; tenant: string },
  now: number,
) {
  const doc = await ctx.db.get("documents", a.id);
  return doc && (doc.tenant ?? "owner") === a.tenant && live(doc, now)
    ? doc
    : null;
}
type Document = Doc<"documents">;
async function record(
  ctx: MutationCtx,
  doc: Document,
  event: string,
  changes: Partial<Document>,
) {
  const at = Date.now();
  await ctx.db.patch(doc._id, {
    ...changes,
    updated: Math.max(at, doc.updated + 1),
    audit: [...doc.audit, { at, event }],
  });
}
export const list = query({
  args: { ...scope, now: v.number() },
  handler: async (ctx, a) => {
    authorize(a.key);
    const docs = await ctx.db
      .query("documents")
      .withIndex("workspace", (q) =>
        q.eq("tenant", a.tenant === "owner" ? undefined : a.tenant),
      )
      .order("desc")
      .take(250);
    return docs.filter((d) => live(d, a.now));
  },
});
export const get = query({
  args: { ...byId, now: v.number() },
  handler: async (ctx, a) => {
    authorize(a.key);
    return owned(ctx, a, a.now);
  },
});
// Only used by the signing route, which verifies the recipient MAC before returning any data.
export const recipient = query({
  args: { ...service, id: v.id("documents"), now: v.number() },
  handler: async (ctx, a) => {
    authorize(a.key);
    const doc = await ctx.db.get("documents", a.id);
    return doc && live(doc, a.now) ? doc : null;
  },
});
async function staged(
  ctx: QueryCtx,
  file: Id<"_storage">,
  tenant: string,
  now: number,
) {
  const row = await ctx.db
    .query("uploads")
    .withIndex("file", (q) => q.eq("file", file))
    .unique();
  if (!row || row.tenant !== tenant || row.until <= now)
    throw new ConvexError("Upload unavailable.");
  return row;
}
export const file = query({
  args: {
    ...scope,
    id: v.id("_storage"),
    document: v.optional(v.id("documents")),
    now: v.number(),
  },
  handler: async (ctx, a) => {
    authorize(a.key);
    if (a.document) {
      const doc = await owned(ctx, { id: a.document, tenant: a.tenant }, a.now);
      if (!doc || (doc.original !== a.id && doc.signed !== a.id)) return null;
    } else await staged(ctx, a.id, a.tenant, a.now);
    const meta = await ctx.db.system.get(a.id);
    if (!meta || meta.size > 21 * 1024 * 1024) return null;
    return ctx.storage.getUrl(a.id);
  },
});
export const create = mutation({
  args: {
    ...scope,
    ...details,
    original: v.id("_storage"),
    originalHash: v.string(),
    pages: v.number(),
  },
  handler: async (ctx, { key, tenant, ...data }) => {
    authorize(key);
    const at = Date.now();
    const upload = await staged(ctx, data.original, tenant, at);

    await ctx.db.delete("uploads", upload._id);
    const deleteAt = at + ((await settings(ctx))?.days ?? 30) * day;
    return ctx.db.insert("documents", {
      tenant: tenant === "owner" ? undefined : tenant,
      deleteAt,
      bytes: upload.size,
      ...data,
      state: "draft",
      updated: at,
      audit: [{ at, event: "Draft created" }],
    });
  },
});
export const prepare = mutation({
  args: { ...byId, ...details, activate: v.boolean(), version: v.number() },
  handler: async (ctx, { key, tenant, id, activate, version, ...data }) => {
    authorize(key);
    const doc = await owned(ctx, { id, tenant }, Date.now());
    if (!doc || doc.state !== "draft" || doc.updated !== version)
      throw new ConvexError("The document changed. Refresh and try again.");
    const reserve = 1048576;
    if (activate && !(await adjust(ctx, tenant, 0, reserve)))
      throw new ConvexError(full);
    await record(ctx, doc, activate ? "Signing link created" : "Draft saved", {
      ...data,
      ...(activate
        ? {
            reserve,
            state: "pending" as const,
            expires: Math.min(Date.now() + 30 * day, doc.deleteAt ?? Infinity),
          }
        : {}),
    });
  },
});
export const cancel = mutation({
  args: byId,
  handler: async (ctx, a) => {
    authorize(a.key);
    const doc = await owned(ctx, a, Date.now());
    if (!doc) throw new ConvexError("Document not found.");
    if (doc.state === "draft") {
      await adjust(ctx, a.tenant, -(doc.bytes ?? 0));
      await ctx.storage.delete(doc.original);
      await ctx.db.delete(doc._id);
    } else if (doc.state === "pending") {
      await adjust(ctx, a.tenant, 0, -(doc.reserve ?? 0));
      await record(ctx, doc, "Signing link revoked", {
        state: "void",
        reserve: undefined,
      });
    } else throw new ConvexError("This document is already closed.");
  },
});
export const opened = mutation({
  args: byId,
  handler: async (ctx, a) => {
    authorize(a.key);
    const doc = await owned(ctx, a, Date.now());
    if (doc?.state === "pending" && !doc.viewed && doc.expires! > Date.now())
      await record(ctx, doc, "Signing link opened", { viewed: Date.now() });
  },
});
export const finish = mutation({
  args: {
    ...byId,
    delta: v.bytes(),
    signedHash: v.string(),
    method: v.string(),
  },
  handler: async (ctx, a) => {
    authorize(a.key);
    const doc = await owned(ctx, a, Date.now());
    if (
      !doc ||
      doc.state !== "pending" ||
      !doc.expires ||
      doc.expires <= Date.now()
    ) {
      return false;
    }
    if (!a.delta.byteLength || a.delta.byteLength > 1048576) return false;
    const missingOriginal =
      doc.bytes === undefined
        ? ((await ctx.db.system.get(doc.original))?.size ?? 0)
        : 0;
    if (
      !(await adjust(
        ctx,
        a.tenant,
        a.delta.byteLength + missingOriginal,
        -(doc.reserve ?? 0),
        doc.bytes === undefined,
      ))
    )
      return "full";
    const signed = await ctx.storage.store(
      new Blob([a.delta], { type: "application/octet-stream" }),
    );
    await record(
      ctx,
      doc,
      "Electronic signature consent accepted · Signed (" + a.method + ")",
      {
        bytes: (doc.bytes ?? missingOriginal) + a.delta.byteLength,
        reserve: undefined,
        state: "completed",
        delta: true,
        signed,
        signedHash: a.signedHash,
        deleteAt: Math.max(
          doc.protectedUntil ??
            (doc.deleteAt === undefined ? Date.now() + 30 * day : 0),
          Date.now() + ((await settings(ctx))?.days ?? 30) * day,
        ),
      },
    );
    return true;
  },
});
export const mailed = mutation({
  args: { ...byId, mailId: v.string() },
  handler: async (ctx, a) => {
    authorize(a.key);
    const doc = await owned(ctx, a, Date.now());
    if (doc && doc.mailId !== a.mailId)
      await record(ctx, doc, "Invitation accepted by Resend", {
        mailId: a.mailId,
        delivery: "sent",
      });
  },
});
export const delivery = internalMutation({
  args: { mailId: v.string(), status: v.string() },
  handler: async (ctx, a) => {
    const doc = await ctx.db
      .query("documents")
      .withIndex("mail", (q) => q.eq("mailId", a.mailId))
      .first();
    if (
      doc &&
      doc.delivery !== a.status &&
      !doc.audit.some((e) => e.event === "Email " + a.status)
    )
      await record(ctx, doc, "Email " + a.status, { delivery: a.status });
  },
});

// Reserve before sending, including concurrent retries and failed attempts.
export const reserveMail = internalMutation({
  args: { id: v.id("documents"), tenant: v.string() },
  handler: async (ctx, a) => {
    const doc = await owned(ctx, a, Date.now());
    if (
      !doc ||
      doc.state !== "pending" ||
      !doc.expires ||
      doc.expires <= Date.now() ||
      (doc.lastEmail ?? 0) > Date.now() - 60000 ||
      doc.audit.filter((e) => e.event === "Invitation accepted by Resend")
        .length >= 10
    )
      return null;
    await ctx.db.patch("documents", a.id, { lastEmail: Date.now() });
    return doc;
  },
});
