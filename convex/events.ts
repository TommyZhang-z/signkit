import { v, ConvexError } from "convex/values";
import {
  mutation,
  query,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { account, active, authorize, scope, day } from "./access";
import { authorizedParent } from "./uploads";
import type { EventName } from "../lib/event-catalog";
const owner = { ...scope, parent: v.string(), url: v.string() };
export const verified = query({
  args: { ...owner, now: v.number() },
  handler: async (ctx, a) => {
    authorize(a.key);
    await active(ctx, a.tenant);
    const rows = await ctx.db
      .query("subscriptions")
      .withIndex("tenant", (q) => q.eq("tenant", a.tenant))
      .take(21);
    return (
      rows.find(
        (r) =>
          r.parent === a.parent &&
          r.url === a.url &&
          r.verifiedAt > a.now - 300000 &&
          r.until > a.now,
      )?.verifiedAt ?? null
    );
  },
});
export const subscribe = mutation({
  args: {
    ...owner,
    sid: v.string(),
    name: v.string(),
    filter: v.optional(v.id("documents")),
    secret: v.string(),
    verifiedAt: v.number(),
    ttl: v.number(),
  },
  handler: async (ctx, { key, ttl, ...a }) => {
    authorize(key);
    await active(ctx, a.tenant);
    if (a.filter) {
      const doc = await ctx.db.get(a.filter);
      if (
        !doc ||
        (doc.tenant ?? "owner") !== a.tenant ||
        (doc.deleteAt ?? Infinity) <= Date.now()
      )
        throw new ConvexError("Invalid filter");
    }
    const rows = await ctx.db
      .query("subscriptions")
      .withIndex("tenant", (q) => q.eq("tenant", a.tenant))
      .take(21);
    for (const r of rows) if (r.until <= Date.now()) await ctx.db.delete(r._id);
    const live = rows.filter((r) => r.until > Date.now());
    const old = live.find((r) => r.sid === a.sid && r.parent === a.parent);
    const until = Date.now() + Math.min(ttl, 7 * day);
    if (old) {
      const changed = old.secret !== a.secret;
      await ctx.db.patch(old._id, {
        ...a,
        until,
        ...(changed
          ? { previous: old.secret, rotateUntil: Date.now() + 300000 }
          : {}),
      });
    } else {
      if (live.length >= 20) throw new ConvexError("Subscription limit");
      await ctx.db.insert("subscriptions", { ...a, until });
    }
    return until;
  },
});
export const unsubscribe = mutation({
  args: { ...scope, parent: v.string(), sid: v.string() },
  handler: async (ctx, a) => {
    authorize(a.key);
    const r = await ctx.db
      .query("subscriptions")
      .withIndex("sid", (q) => q.eq("sid", a.sid))
      .unique();
    if (r && r.parent === a.parent && r.tenant === a.tenant)
      await ctx.db.delete(r._id);
  },
});
export async function emit(
  ctx: MutationCtx,
  doc: Doc<"documents">,
  name: EventName,
  recipient?: string,
) {
  const rows = await ctx.db
    .query("subscriptions")
    .withIndex("tenant", (q) => q.eq("tenant", doc.tenant ?? "owner"))
    .take(20);
  for (const r of rows) {
    if (
      r.name !== name ||
      r.until <= Date.now() ||
      (r.filter && r.filter !== doc._id)
    )
      continue;
    const job = await ctx.db.insert("eventOutbox", {
      subscription: r._id,
      name,
      envelope: doc._id,
      recipient,
      at: Date.now(),
      attempt: 0,
      next: Date.now() + 120000,
    });
    await ctx.scheduler.runAfter(0, internal.deliver.send, { job, attempt: 0 });
  }
}
const task = { job: v.id("eventOutbox"), attempt: v.number() };
export const read = internalQuery({
  args: task,
  handler: async (ctx, a) => {
    const job = await ctx.db.get(a.job);
    if (!job || job.attempt !== a.attempt) return null;
    const sub = await ctx.db.get(job.subscription);
    if (!sub || sub.until <= Date.now()) return null;
    const user = await account(ctx, sub.tenant);
    if (user?.disabled || (!user && sub.tenant !== "owner")) return null;
    if (sub.parent.startsWith("owner:")) {
      if (
        sub.tenant !== "owner" ||
        !process.env.SIGNKIT_OWNER_DIGEST ||
        sub.parent !== "owner:" + process.env.SIGNKIT_OWNER_DIGEST
      )
        return null;
    } else if (
      !sub.parent ||
      sub.parent === "owner" ||
      !(await authorizedParent(ctx, sub))
    )
      return null;
    const doc = await ctx.db.get(job.envelope);
    if (
      job.name !== "envelope.overdue" &&
      (!doc ||
        (doc.tenant ?? "owner") !== sub.tenant ||
        (doc.deleteAt ?? Infinity) <= Date.now())
    )
      return null;
    return { job, sub };
  },
});
async function advance(
  ctx: MutationCtx,
  job: Doc<"eventOutbox">,
  status: number,
) {
  const sub = await ctx.db.get(job.subscription);
  if (status === 410 && sub) await ctx.db.delete(sub._id);
  if (
    !sub ||
    sub.until <= Date.now() ||
    job.attempt >= 5 ||
    !(status === 0 || status === 408 || status === 429 || status >= 500)
  ) {
    await ctx.db.delete(job._id);
    return;
  }
  const delay = 5000 * 4 ** job.attempt,
    attempt = job.attempt + 1;
  await ctx.db.patch(job._id, { attempt, next: Date.now() + delay + 120000 });
  await ctx.scheduler.runAfter(delay, internal.deliver.send, {
    job: job._id,
    attempt,
  });
}
export const finish = internalMutation({
  args: { ...task, status: v.number() },
  handler: async (ctx, a) => {
    const job = await ctx.db.get(a.job);
    if (job && job.attempt === a.attempt) await advance(ctx, job, a.status);
  },
});
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const s of await ctx.db
      .query("subscriptions")
      .withIndex("until", (q) => q.lte("until", Date.now()))
      .take(100))
      await ctx.db.delete(s._id);
    for (const s of await ctx.db
      .query("subscriptions")
      .withIndex("rotation", (q) =>
        q.gt("rotateUntil", 0).lte("rotateUntil", Date.now()),
      )
      .take(100))
      await ctx.db.patch(s._id, {
        previous: undefined,
        rotateUntil: undefined,
      });
    for (const job of await ctx.db
      .query("eventOutbox")
      .withIndex("next", (q) => q.lte("next", Date.now()))
      .take(100))
      await advance(ctx, job, 0);
  },
});
