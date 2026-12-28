import { emit } from "./events";
import { v, ConvexError } from "convex/values";
import {
  mutation,
  query,
  internalMutation,
  type MutationCtx,
} from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { details, source, attachment } from "./schema";
import { internal } from "./_generated/api";
import { authorizedParent } from "./uploads";
import { receives } from "../lib/parties";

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
  person?: NonNullable<Document["participants"]>[number],
  hashes?: string[],
) {
  const at = Date.now();
  await ctx.db.patch(doc._id, {
    ...changes,
    updated: Math.max(at, doc.updated + 1),
    audit: [
      ...doc.audit,
      {
        at,
        event,
        person: person?.id,
        role: person?.role,
        hash: changes.signedHash ?? changes.partialHash,
        hashes,
      },
    ],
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
      if (
        !doc ||
        (doc.original !== a.id &&
          doc.signed !== a.id &&
          !doc.layers?.includes(a.id) &&
          !doc.attachments?.some(
            (f) => f.original === a.id || f.layers?.includes(a.id),
          ))
      )
        return null;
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
    sources: v.optional(v.array(source)),
    attachments: v.optional(v.array(attachment)),
    original: v.id("_storage"),
    originalHash: v.string(),
    pages: v.number(),
  },
  handler: async (ctx, { key, tenant, ...data }) => {
    authorize(key);
    const at = Date.now();
    let bytes = 0;
    let session: Doc<"uploadSessions"> | null = null;
    const files = [data, ...(data.attachments ?? [])];
    for (const [slot, f] of files.entries()) {
      const upload = await staged(ctx, f.original, tenant, at);
      if (slot === 0 && upload.sessionId) {
        session = await ctx.db.get("uploadSessions", upload.sessionId);
        if (
          !session ||
          session.tenant !== tenant ||
          session.expected !== files.length ||
          session.until <= at ||
          session.cancelled ||
          session.document ||
          !(await authorizedParent(ctx, session))
        )
          throw new ConvexError("Upload unavailable.");
      }
      if (
        upload.sessionId !== session?._id ||
        (session && upload.slot !== slot)
      )
        throw new ConvexError("Upload unavailable.");
      bytes += upload.size ?? 0;
      await ctx.db.delete("uploads", upload._id);
    }
    if (bytes > 20 * 1024 * 1024)
      throw new ConvexError("Envelope exceeds 20 MB.");
    const deleteAt = at + ((await settings(ctx))?.days ?? 30) * day;
    const id = await ctx.db.insert("documents", {
      tenant: tenant === "owner" ? undefined : tenant,
      deleteAt,
      bytes,
      ...data,
      state: "draft",
      updated: at,
      audit: [
        {
          at,
          event: "Draft created",
          hash: data.originalHash,
          hashes: data.sources?.map((s) => s.hash),
        },
      ],
    });
    if (session)
      await ctx.db.patch("uploadSessions", session._id, { document: id });
    return id;
  },
});
export const prepare = mutation({
  args: {
    ...byId,
    ...details,
    activate: v.boolean(),
    autoMail: v.optional(v.boolean()),
    version: v.number(),
  },
  handler: async (ctx, { key, tenant, id, activate, version, ...data }) => {
    authorize(key);
    const doc = await owned(ctx, { id, tenant }, Date.now());
    if (!doc || doc.state !== "draft" || doc.updated !== version)
      throw new ConvexError("The document changed. Refresh and try again.");
    const reserve =
      1048576 *
      (data.participants?.filter((p) => p.role === "signer").length ?? 1);
    if (activate && !(await adjust(ctx, tenant, 0, reserve)))
      throw new ConvexError(full);
    if (activate) await emit(ctx, doc, "envelope.sent");
    await record(ctx, doc, activate ? "Signing link created" : "Draft saved", {
      ...data,
      participants: data.participants,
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
      for (const f of [doc, ...(doc.attachments ?? [])])
        await ctx.storage.delete(f.original);
      await ctx.db.delete(doc._id);
    } else if (doc.state === "pending") {
      await adjust(ctx, a.tenant, 0, -(doc.reserve ?? 0));
      await emit(ctx, doc, "envelope.revoked");
      await record(ctx, doc, "Signing link revoked", {
        state: "void",
        reserve: undefined,
      });
    } else throw new ConvexError("This document is already closed.");
  },
});
export const opened = mutation({
  args: { ...byId, party: v.optional(v.string()) },
  handler: async (ctx, a) => {
    authorize(a.key);
    const doc = await owned(ctx, a, Date.now());
    if (!doc) return;
    const p = doc.participants?.find((p) => p.id === a.party);
    if (doc.state === "completed" && p && receives(p) && !p.finalViewedAt) {
      p.finalViewedAt = Date.now();
      await record(
        ctx,
        doc,
        p.name + " opened the final copy",
        { participants: doc.participants },
        p,
      );
      return;
    }
    if (doc.state !== "pending" || doc.expires! <= Date.now()) return;
    if (doc.participants) {
      if (!p || p.viewedAt || p.role === "receiver") return;
      p.viewedAt = Date.now();
      await emit(ctx, doc, "envelope.viewed", p.id);
      await record(
        ctx,
        doc,
        p.name + " (" + p.role + ") opened the document",
        { participants: doc.participants, viewed: doc.viewed ?? p.viewedAt },
        p,
      );
    } else if (!doc.viewed) {
      await emit(ctx, doc, "envelope.viewed");
      await record(ctx, doc, "Signing link opened", { viewed: Date.now() });
    }
  },
});
export const finish = mutation({
  args: {
    ...byId,
    party: v.optional(v.string()),
    previous: v.optional(v.string()),
    delta: v.optional(v.bytes()),
    signedHash: v.optional(v.string()),
    method: v.string(),
    revision: v.optional(v.number()),
    deltas: v.optional(
      v.array(
        v.object({ fileIndex: v.number(), delta: v.bytes(), hash: v.string() }),
      ),
    ),
  },
  handler: async (ctx, a): Promise<boolean | "full" | "retry" | "pending"> => {
    authorize(a.key);
    const doc = await owned(ctx, a, Date.now());
    if (
      !doc ||
      doc.state !== "pending" ||
      !doc.expires ||
      doc.expires <= Date.now()
    )
      return false;
    const p = doc.participants?.find((p) => p.id === a.party);
    if (doc.participants && (!p || p.role !== "signer" || p.signedAt))
      return false;
    const revision = doc.participants?.filter((p) => p.signedAt).length ?? 0;
    if (
      revision !== (a.revision ?? 0) ||
      (doc.partialHash ?? doc.originalHash) !== (a.previous ?? doc.originalHash)
    )
      return "retry";
    const files = [doc, ...(doc.attachments ?? [])];
    const updates =
      a.deltas ??
      (a.delta && a.signedHash
        ? [{ fileIndex: 0, delta: a.delta, hash: a.signedHash }]
        : []);
    const required = new Set(
      doc.fields
        .filter((f) => f.recipientId === a.party)
        .map((f) => f.fileIndex ?? 0),
    );
    const added = updates.reduce((total, u) => total + u.delta.byteLength, 0);
    if (
      !added ||
      added > 1048576 ||
      updates.some(
        (u) =>
          !u.delta.byteLength ||
          !files[u.fileIndex] ||
          !required.delete(u.fileIndex),
      ) ||
      required.size
    )
      return false;
    if (p) p.signedAt = Date.now();
    const complete = !doc.participants?.some(
      (person) => person.role === "signer" && !person.signedAt,
    );
    const missingOriginal =
      doc.bytes === undefined
        ? ((await ctx.db.system.get(doc.original))?.size ?? 0)
        : 0;
    const release = complete
      ? (doc.reserve ?? 0)
      : Math.min(1048576, doc.reserve ?? 0);
    if (
      !(await adjust(
        ctx,
        a.tenant,
        added + missingOriginal,
        -release,
        doc.bytes === undefined,
      ))
    )
      return "full";
    for (const u of updates) {
      const file = files[u.fileIndex];
      const layer = await ctx.storage.store(
        new Blob([u.delta], { type: "application/octet-stream" }),
      );
      file.layers = [...(file.layers ?? []), layer];
      file.partialHash = u.hash;
    }
    const hashes = files.map((f) => f.partialHash ?? f.originalHash);
    if (complete) {
      files.forEach((file, i) => {
        file.signedHash = hashes[i];
        delete file.partialHash;
        if (doc.sources) doc.sources[i].signedHash = hashes[i];
      });
      doc.signed = doc.layers?.pop();
    }
    await record(
      ctx,
      doc,
      (p ? p.name + " [" + p.id + "] · " : "") +
        "Electronic signature consent accepted · Signed (" +
        a.method +
        ")" +
        (complete ? " · Envelope completed" : ""),
      {
        bytes: (doc.bytes ?? missingOriginal) + added,
        participants: doc.participants,
        attachments: doc.attachments,
        layers: doc.layers,
        partialHash: doc.partialHash,
        ...(complete
          ? {
              reserve: undefined,
              state: "completed" as const,
              delta: true,
              signed: doc.signed,
              signedHash: doc.signedHash,
              sources: doc.sources,
              deleteAt: Math.max(
                doc.protectedUntil ??
                  (doc.deleteAt === undefined ? Date.now() + 30 * day : 0),
                Date.now() + ((await settings(ctx))?.days ?? 30) * day,
              ),
            }
          : { reserve: (doc.reserve ?? 0) - release }),
      },
      p,
      hashes,
    );
    await emit(ctx, doc, "recipient.signed", p?.id);
    if (complete) await emit(ctx, doc, "envelope.completed");
    if (complete && doc.autoMail) {
      let delay = 0;
      for (const person of doc.participants ?? [])
        if (receives(person))
          await ctx.scheduler.runAfter(
            1000 * delay++,
            internal.mail.finalCopy,
            { id: doc._id, party: person.id, attempt: 0 },
          );
    }
    return complete ? true : "pending";
  },
});
export const partyMail = internalMutation({
  args: {
    id: v.id("documents"),
    tenant: v.optional(v.string()),
    party: v.string(),
    copy: v.boolean(),
    sent: v.optional(v.boolean()),
    automatic: v.boolean(),
  },
  handler: async (ctx, a) => {
    const doc = await ctx.db.get("documents", a.id);
    if (
      !doc ||
      !live(doc, Date.now()) ||
      (a.tenant && (doc.tenant ?? "owner") !== a.tenant)
    )
      return null;
    const p = doc?.participants?.find((p) => p.id === a.party);
    if (!p || !doc || !doc.expires || (a.automatic && !doc.autoMail))
      return null;
    if (
      a.copy
        ? doc.state !== "completed" || !receives(p) || p.copyAt
        : doc.state !== "pending" ||
          doc.expires <= Date.now() ||
          p.role === "receiver" ||
          p.signedAt
    )
      return null;
    if (a.sent) {
      if (a.copy) p.copyAt = Date.now();
      else p.sentAt = Date.now();
      await record(
        ctx,
        doc,
        (a.copy ? "Final copy" : "Invitation") +
          " accepted by Resend · " +
          p.name +
          " [" +
          p.id +
          "]",
        { participants: doc.participants },
        p,
      );
    } else {
      if (
        !a.copy &&
        ((p.lastAttempt ?? 0) > Date.now() - 60000 || (p.attempts ?? 0) >= 10)
      )
        return null;
      if (!a.copy) {
        p.lastAttempt = Date.now();
        p.attempts = (p.attempts ?? 0) + 1;
        await ctx.db.patch(doc._id, { participants: doc.participants });
      }
    }
    return {
      title: doc.title,
      hash: doc.originalHash,
      person: p,
      expires: a.copy ? doc.deleteAt! : doc.expires,
    };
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
      doc.participants ||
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
