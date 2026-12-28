import { v, ConvexError } from "convex/values";
import {
  mutation,
  query,
  internalMutation,
  type MutationCtx,
} from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { details } from "./schema";

const key = { key: v.string() };
const byId = { ...key, id: v.id("documents") };
export function authorize(value: string) {
  if (
    !process.env.SIGNKIT_SERVICE_KEY ||
    value !== process.env.SIGNKIT_SERVICE_KEY
  )
    throw new ConvexError("Unauthorized");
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
    updated: at,
    audit: [...doc.audit, { at, event }],
  });
}
export const list = query({
  args: key,
  handler: async (ctx, a) => {
    authorize(a.key);
    return ctx.db
      .query("documents")
      .withIndex("updated")
      .order("desc")
      .take(250);
  },
});
export const get = query({
  args: byId,
  handler: async (ctx, a) => {
    authorize(a.key);
    return ctx.db.get(a.id);
  },
});
export const upload = mutation({
  args: key,
  handler: async (ctx, a) => {
    authorize(a.key);
    return ctx.storage.generateUploadUrl();
  },
});
export const file = query({
  args: { ...key, id: v.id("_storage") },
  handler: async (ctx, a) => {
    authorize(a.key);
    const meta = await ctx.db.system.get(a.id);
    if (!meta || meta.size > 20 * 1024 * 1024 + 1024 * 1024) return null;
    return ctx.storage.getUrl(a.id);
  },
});
export const create = mutation({
  args: {
    ...key,
    ...details,
    original: v.id("_storage"),
    originalHash: v.string(),
    pages: v.number(),
  },
  handler: async (ctx, { key, ...data }) => {
    authorize(key);
    const existing = await ctx.db
      .query("documents")
      .withIndex("original", (q) => q.eq("original", data.original))
      .first();
    if (existing) return existing._id;
    const at = Date.now();
    return ctx.db.insert("documents", {
      ...data,
      state: "draft",
      updated: at,
      audit: [{ at, event: "Draft created" }],
    });
  },
});
export const prepare = mutation({
  args: { ...byId, ...details, activate: v.boolean(), version: v.number() },
  handler: async (ctx, { key, id, activate, version, ...data }) => {
    authorize(key);
    const doc = await ctx.db.get(id);
    if (!doc || doc.state !== "draft" || doc.updated !== version)
      throw new ConvexError("The document changed. Refresh and try again.");
    await record(ctx, doc, activate ? "Signing link created" : "Draft saved", {
      ...data,
      ...(activate
        ? { state: "pending" as const, expires: Date.now() + 30 * 86400000 }
        : {}),
    });
  },
});
export const cancel = mutation({
  args: byId,
  handler: async (ctx, a) => {
    authorize(a.key);
    const doc = await ctx.db.get(a.id);
    if (!doc) throw new ConvexError("Document not found.");
    if (doc.state === "draft") {
      await ctx.storage.delete(doc.original);
      await ctx.db.delete(doc._id);
    } else if (doc.state === "pending")
      await record(ctx, doc, "Signing link revoked", { state: "void" });
    else throw new ConvexError("This document is already closed.");
  },
});
export const opened = mutation({
  args: byId,
  handler: async (ctx, a) => {
    authorize(a.key);
    const doc = await ctx.db.get(a.id);
    if (doc?.state === "pending" && !doc.viewed && doc.expires! > Date.now())
      await record(ctx, doc, "Signing link opened", { viewed: Date.now() });
  },
});
export const finish = mutation({
  args: {
    ...byId,
    signed: v.id("_storage"),
    signedHash: v.string(),
    method: v.string(),
  },
  handler: async (ctx, a) => {
    authorize(a.key);
    const doc = await ctx.db.get(a.id);
    if (
      !doc ||
      doc.state !== "pending" ||
      !doc.expires ||
      doc.expires <= Date.now()
    ) {
      await ctx.storage.delete(a.signed);
      return false;
    }
    await record(
      ctx,
      doc,
      "Electronic signature consent accepted · Signed (" + a.method + ")",
      { state: "completed", signed: a.signed, signedHash: a.signedHash },
    );
    return true;
  },
});
export const mailed = mutation({
  args: { ...byId, mailId: v.string() },
  handler: async (ctx, a) => {
    authorize(a.key);
    const doc = await ctx.db.get(a.id);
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
