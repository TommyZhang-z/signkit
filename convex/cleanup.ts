import { emit } from "./events";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { day, adjust } from "./access";

// A missing deadline marks a pre-upgrade document. Never backdate its grace period.
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const batch = 40;
    const legacy = await ctx.db
      .query("documents")
      .withIndex("cleanup", (q) => q.eq("deleteAt", undefined))
      .take(batch);
    for (const doc of legacy) {
      const original = (await ctx.db.system.get(doc.original))?.size ?? 0;
      const bytes =
        original +
        (doc.signed ? ((await ctx.db.system.get(doc.signed))?.size ?? 0) : 0);
      const reserve =
        doc.state === "pending" && (doc.expires ?? 0) > now ? 1048576 : 0;
      await adjust(
        ctx,
        doc.tenant ?? "owner",
        bytes,
        reserve - (doc.reserve ?? 0),
        true,
      );
      await ctx.db.patch("documents", doc._id, {
        deleteAt: now + 30 * day,
        protectedUntil: now + 30 * day,
        bytes,
        reserve,
      });
    }
    const expired = await ctx.db
      .query("documents")
      .withIndex("cleanup", (q) => q.gt("deleteAt", 0).lte("deleteAt", now))
      .take(batch);
    for (const doc of expired) {
      if (doc.state === "pending" && doc.expires && doc.expires <= now)
        await emit(ctx, doc, "envelope.overdue");
      for (const file of [
        doc.original,
        doc.signed,
        ...(doc.layers ?? []),
        ...(doc.attachments ?? []).flatMap((f) => [
          f.original,
          ...(f.layers ?? []),
        ]),
      ])
        if (file && (await ctx.db.system.get(file)))
          await ctx.storage.delete(file);
      await adjust(
        ctx,
        doc.tenant ?? "owner",
        -(doc.bytes ?? 0),
        -(doc.reserve ?? 0),
      );
      await ctx.db.delete("documents", doc._id);
    }
    const abandoned = await ctx.db
      .query("uploads")
      .withIndex("until", (q) => q.lte("until", now))
      .take(batch);
    for (const row of abandoned) {
      if (row.file && (await ctx.db.system.get(row.file)))
        await ctx.storage.delete(row.file);
      if (row.size) await adjust(ctx, row.tenant, -row.size);
      await ctx.db.delete("uploads", row._id);
    }
    const sessions = await ctx.db
      .query("uploadSessions")
      .withIndex("purge", (q) => q.lte("purgeAt", now))
      .take(batch);
    for (const s of sessions) await ctx.db.delete("uploadSessions", s._id);
    const elapsed = await ctx.db
      .query("documents")
      .withIndex("pendingExpiry", (q) =>
        q.eq("state", "pending").lte("expires", now),
      )
      .take(batch);
    for (const doc of elapsed) {
      await emit(ctx, doc, "envelope.overdue");
      if (doc.reserve)
        await adjust(ctx, doc.tenant ?? "owner", 0, -doc.reserve);
      await ctx.db.patch("documents", doc._id, {
        reserve: undefined,
        state: "expired",
      });
    }
    if (
      [legacy, expired, abandoned, elapsed, sessions].some(
        (rows) => rows.length === batch,
      )
    )
      await ctx.scheduler.runAfter(0, internal.cleanup.sweep, {});
    return {
      migrated: legacy.length,
      deleted: expired.length,
      discarded: abandoned.length,
    };
  },
});
