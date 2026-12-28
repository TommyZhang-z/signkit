import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Webhook } from "standardwebhooks";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import { signedHeaders, verifyCallback, callbackTarget } from "../lib/webhook";
const secret = () => "whsec_" + randomBytes(32).toString("base64");
const url = "https://chatgpt.com/test";
test("Dot verifies a signed challenge and rotates signing keys with overlap", async () => {
  const sub = {
    sid: "sub_test",
    url,
    secret: secret(),
    previous: secret(),
    rotateUntil: Date.now() + 5000,
  };
  await verifyCallback(sub, async (s, id, payload) => {
    const body = JSON.stringify(payload);
    const headers = signedHeaders(s, id, body);
    for (const key of [sub.secret, sub.previous]) {
      const hook = new Webhook(key);
      assert.deepEqual(hook.verify(body, headers), payload);
      assert.throws(() => hook.verify(body + " ", headers));
    }
    return { status: 200, body };
  });
  await assert.rejects(
    verifyCallback(sub, async () => ({
      status: 200,
      body: '{"challenge":"bad"}',
    })),
  );
  await assert.rejects(
    verifyCallback(sub, async () => ({ status: 302, body: "" })),
  );
  for (const bad of [
    "https://127.0.0.1",
    "http://openai.com",
    "https://chatgpt.com.invalid",
    "https://a@chatgpt.com",
    "https://chatgpt.com:8080",
    "https://chatgpt.com/#x",
  ])
    assert.throws(() => callbackTarget(bad));
});
test("Dot filters by envelope and key, refreshes, rejects revoked access, retires on 410 and does not retry 413", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const prev = process.env.SIGNKIT_SERVICE_KEY;
  const key = (process.env.SIGNKIT_SERVICE_KEY = "test-only");
  t.after(() => {
    if (prev) process.env.SIGNKIT_SERVICE_KEY = prev;
    else delete process.env.SIGNKIT_SERVICE_KEY;
  });
  const c = convexTest(schema, {
    "../convex/_generated/api.js": () => import("../convex/_generated/api"),
    "../convex/documents.ts": () => import("../convex/documents"),
    "../convex/events.ts": () => import("../convex/events"),
  });
  const auth = { key, tenant: "a", parent: "agent" };
  const { id, other, k } = await c.run(async (ctx) => {
    await ctx.db.insert("accounts", {
      tenant: "a",
      name: "Demo",
      used: 0,
      reserved: 0,
      quota: null,
      disabled: false,
    });
    const k = await ctx.db.insert("keys", {
      tenant: "a",
      digest: "agent",
      label: "Agent",
      suffix: "ent",
    });
    const original = await ctx.storage.store(new Blob(["sample"]));
    const doc = {
      tenant: "a",
      title: "Test",
      email: "",
      name: "",
      fields: [],
      original,
      originalHash: "x",
      pages: 1,
      state: "pending" as const,
      updated: 1,
      expires: Date.now() + 60000,
      audit: [],
    };
    return {
      id: await ctx.db.insert("documents", doc),
      other: await ctx.db.insert("documents", doc),
      k,
    };
  });
  const args = {
    ...auth,
    name: "envelope.viewed",
    url,
    secret: secret(),
    sid: "sub1",
    filter: id,
    verifiedAt: Date.now(),
    ttl: 50000,
  };
  const subs = () => c.run((ctx) => ctx.db.query("subscriptions").collect());
  const jobs = () => c.run((ctx) => ctx.db.query("eventOutbox").collect());
  await c.mutation(api.events.subscribe, args);
  await c.mutation(api.events.subscribe, { ...args, secret: secret() });
  assert.equal((await subs()).length, 1);
  assert.equal((await subs())[0].previous, args.secret);
  const stop = { ...auth, sid: args.sid };
  await c.mutation(api.events.unsubscribe, { ...stop, parent: "other" });
  assert.equal((await subs()).length, 1);
  await c.mutation(api.documents.opened, { key, tenant: "a", id: other });
  assert.equal((await jobs()).length, 0);
  await c.mutation(api.documents.opened, { key, tenant: "a", id });
  await c.mutation(api.documents.opened, { key, tenant: "a", id });
  assert.equal((await jobs()).length, 1);
  const task = { job: (await jobs())[0]._id, attempt: 0 };
  assert.ok(await c.query(internal.events.read, task));
  await c.mutation(internal.events.finish, { ...task, status: 503 });
  assert.equal((await jobs())[0].attempt, 1);
  assert.equal((await jobs())[0]._id, task.job);
  assert.equal(await c.query(internal.events.read, task), null);
  await c.run((ctx) => ctx.db.delete(k));
  assert.equal(
    await c.query(internal.events.read, { ...task, attempt: 1 }),
    null,
  );
  await c.mutation(internal.events.finish, {
    ...task,
    attempt: 1,
    status: 413,
  });
  assert.equal((await jobs()).length, 0);
  const job = await c.run(async (ctx) =>
    ctx.db.insert("eventOutbox", {
      subscription: (await ctx.db.query("subscriptions").first())!._id,
      envelope: id,
      name: args.name,
      at: Date.now(),
      attempt: 0,
      next: Date.now(),
    }),
  );
  await c.mutation(internal.events.finish, { job, attempt: 0, status: 410 });
  assert.equal((await subs()).length, 0);
  await c.mutation(api.events.unsubscribe, stop);
  await c.mutation(api.events.unsubscribe, stop);
});
