import test from "node:test";
import assert from "node:assert/strict";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { internal } from "../convex/_generated/api";
import { account, adjust, day } from "../convex/access";
import { reconstruct, hash } from "../lib/pdf";
const modules = {
  "../convex/_generated/api.js": () => import("../convex/_generated/api"),
  "../convex/cleanup.ts": () => import("../convex/cleanup"),
};
test("legacy grace period, idempotent cleanup and exact storage release", async () => {
  const t = convexTest(schema, modules);
  const start = Date.now();
  const { id, original, signed, temporary } = await t.run(async (ctx) => {
    const original = await ctx.storage.store(new Blob(["source"]));
    const signed = await ctx.storage.store(new Blob(["signed"]));
    const temporary = await ctx.storage.store(new Blob(["temp"]));
    await adjust(ctx, "owner", 4);
    await ctx.db.insert("uploads", {
      tenant: "owner",
      token: "sample",
      claimed: true,
      until: start - 1,
      file: temporary,
      size: 4,
    });
    const id = await ctx.db.insert("documents", {
      state: "completed",
      title: "Legacy",
      original,
      signed,
      updated: 1,
      originalHash: "demo",
      pages: 1,
      fields: [],
      audit: [],
      name: "",
      email: "",
    });
    return { id, original, signed, temporary };
  });
  const sweep = () => t.mutation(internal.cleanup.sweep, {});
  assert.deepEqual(await sweep(), { migrated: 1, discarded: 1, deleted: 0 });
  await t.run(async (ctx) => {
    const d = await ctx.db.get("documents", id);
    assert.ok(d?.deleteAt && d.deleteAt >= start + 30 * day);
    assert.equal((await account(ctx, "owner"))?.used, 12);
    assert.equal(await ctx.storage.get(temporary), null);
    await ctx.db.patch("documents", id, { deleteAt: start - 1 });
  });
  assert.equal((await sweep()).deleted, 1);
  assert.equal((await sweep()).deleted, 0);
  await t.run(async (ctx) => {
    assert.equal(await ctx.db.get("documents", id), null);
    assert.equal(await ctx.storage.get(original), null);
    assert.equal(await ctx.storage.get(signed), null);
    assert.equal((await account(ctx, "owner"))?.used, 0);
  });
});
test("fixed quota includes pending signatures and supports reductions", async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await adjust(ctx, "owner", 10);
    const a = await account(ctx, "owner");
    await ctx.db.patch("accounts", a!._id, { quota: 20 });
    assert.equal(await adjust(ctx, "owner", 0, 10), true);
    assert.equal(await adjust(ctx, "owner", 1), false);
    assert.equal(await adjust(ctx, "owner", 3, -10), true);
    assert.equal((await account(ctx, "owner"))?.used, 13);
    await ctx.db.patch("accounts", a!._id, { quota: 0 });
    assert.equal(await adjust(ctx, "owner", -13), true);
    assert.equal(await adjust(ctx, "owner", 1), false);
  });
});
test("reconstruction fails closed on mismatched bytes", () => {
  const original = Buffer.from("PDF"),
    delta = Buffer.from("update");
  const expected = hash(Buffer.concat([original, delta]));
  assert.equal(reconstruct(original, delta, expected).length, 9);
  assert.throws(() => reconstruct(original, Buffer.from("wrong"), expected));
});
