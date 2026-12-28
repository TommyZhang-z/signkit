import test from "node:test";
import assert from "node:assert/strict";
import { ordered } from "../lib/parties";
import { normalize } from "../lib/prepare";
import { fileTarget } from "../lib/attachments";
import { partyToken } from "../lib/party-token";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { internal } from "../convex/_generated/api";
import { account, adjust } from "../convex/access";
const participants = ["signer", "signer", "reviewer", "receiver"].map(
  (role, i) => ({
    role,
    id: "p" + i,
    name: "Person " + i,
    email: "p" + i + "@example.org",
  }),
);
const box = { x: 0.2, y: 0.4, w: 0.2, h: 0.05, recipientId: "p0", page: 1 };
const form = {
  title: "Agreement",
  participants,
  fields: [
    { ...box, pages: "all", fileIndex: 1, type: "initials" },
    { ...box, recipientId: "p1" },
    { ...box, y: 0.2, type: "name" },
  ],
};
test("order follows the attachment, displayed page and position, with stable field indices", () => {
  const { fields } = normalize(form, [1, 3], true);
  assert.deepEqual(
    ordered(fields, [1, 3]).map((f) => [f.index, f.page]),
    [
      [2, 1],
      [1, 1],
      [0, 1],
      [0, 2],
      [0, 3],
    ],
  );
  const legacy = normalize(
    {
      name: "A",
      email: "a@example.org",
      title: "Test",
      fields: [{ page: 1, x: 0, y: 0, w: 1, h: 0.2 }],
    },
    [1],
    true,
  );
  assert.equal(legacy.fields.length, 1);
});
test("invalid recipients and page selectors are rejected before activation", () => {
  for (const patch of [
    { fileIndex: 2 },
    { pages: [3, 3] },
    { pages: [4] },
    { recipientId: "p2" },
    { recipientId: "p3" },
    { type: "date" },
  ])
    assert.throws(() =>
      normalize(
        {
          ...form,
          fields: [{ ...form.fields[0], ...patch }, ...form.fields.slice(1)],
        },
        [1, 3],
        true,
      ),
    );
  assert.throws(() =>
    normalize(
      { ...form, participants: [...participants, participants[1]] },
      [1, 3],
      true,
    ),
  );
  const { participants: clean } = normalize(
    {
      ...form,
      participants: participants.map((p) => ({
        ...p,
        signedAt: 100,
        copyAt: 1,
      })),
    },
    [1, 3],
    true,
  );
  assert.ok(clean?.every((p) => !("signedAt" in p) && !("copyAt" in p)));
});
test("recipient links are bound to a single envelope, recipient and source hash", async () => {
  const sign = (doc = "e", hash = "a", person = "a") =>
    partyToken("temporary-test", doc, hash, person);
  const token = await sign();
  assert.equal(token, await sign());
  for (const other of [
    await sign("b"),
    await sign("e", "b"),
    await sign("e", "a", "b"),
  ])
    assert.notEqual(token.split(".").at(-1), other.split(".").at(-1));
});
test("attachment retrieval only accepts credential-free HTTPS on expected domains", () => {
  assert.equal(
    fileTarget("https://files.oaiusercontent.com/content?id=5").hostname,
    "files.oaiusercontent.com",
  );
  for (const url of [
    "https://127.0.0.1",
    "http://files.oaiusercontent.com/doc",
    "https://openai.com.example.org",
    "https://user@openai.com",
    "https://openai.com:8080/x",
    "https://chatgpt.com/#url",
  ])
    assert.throws(() => fileTarget(url));
});
test("cleanup removes all attachment originals and signature updates, releasing usage once", async () => {
  const t = convexTest(schema, {
    "../convex/_generated/api.js": () => import("../convex/_generated/api"),
    "../convex/cleanup.ts": () => import("../convex/cleanup"),
  });
  const files = await t.run(async (ctx) => {
    const files = await Promise.all(
      ["a", "b", "c", "d", "e"].map((x) => ctx.storage.store(new Blob([x]))),
    );
    await adjust(ctx, "owner", 5, 1024);
    await ctx.db.insert("documents", {
      state: "void",
      updated: 1,
      deleteAt: 1,
      title: "Test",
      name: "",
      email: "",
      audit: [],
      fields: [],
      pages: 1,
      originalHash: "a",
      original: files[0],
      layers: [files[1]],
      signed: files[2],
      attachments: [
        { original: files[3], originalHash: "b", pages: 1, layers: [files[4]] },
      ],
      bytes: 5,
      reserve: 1024,
    });
    return files;
  });
  assert.equal((await t.mutation(internal.cleanup.sweep, {})).deleted, 1);
  assert.equal((await t.mutation(internal.cleanup.sweep, {})).deleted, 0);
  await t.run(async (ctx) => {
    for (const f of files) assert.equal(await ctx.storage.get(f), null);
    const owner = await account(ctx, "owner");
    assert.equal(owner?.used, 0);
    assert.equal(owner?.reserved, 0);
  });
});

test("mock delivery invites reviewers without approval and gates final copies by role", async (t) => {
  const { api } = await import("../convex/_generated/api");
  const backend = convexTest(schema, {
    "../convex/_generated/api.js": () => import("../convex/_generated/api"),
    "../convex/mail.ts": () => import("../convex/mail"),
    "../convex/documents.ts": () => import("../convex/documents"),
  });
  const key = "local-test-environment";
  const vars = {
    SIGNKIT_SERVICE_KEY: key,
    APP_URL: "https://example.invalid",
    RESEND_API_KEY: "local",
    RESEND_FROM: "demo@example.invalid",
  };
  for (const [name, value] of Object.entries(vars)) {
    const prior = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (prior === undefined) delete process.env[name];
      else process.env[name] = prior;
    });
  }
  const sent: string[] = [];
  const saved = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = saved;
  });
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init!.body as string);
    sent.push(...body.to);
    assert.ok(body.text.includes("/sign#"));
    return Response.json({ id: "mock" + sent.length });
  };
  const id = await backend.run(async (ctx) =>
    ctx.db.insert("documents", {
      state: "pending",
      updated: 1,
      expires: Date.now() + 100000,
      deleteAt: Date.now() + 100000,
      autoMail: true,
      title: "Demo",
      name: "",
      email: "",
      audit: [],
      fields: [],
      pages: 1,
      originalHash: "a",
      original: await ctx.storage.store(new Blob(["abc"])),
      participants: (
        ["signer", "reviewer", "reviewer", "receiver"] as const
      ).map((role, i) => ({
        id: "p" + i,
        email: "p" + i + "@example.invalid",
        name: "Person " + i,
        role,
        receive: i === 2,
      })),
    }),
  );
  const deliver = (party: string, copy: boolean) =>
    backend.action(api.mail.participant, {
      key,
      id,
      tenant: "owner",
      party,
      copy,
    });
  assert.equal(await deliver("p3", false), false);
  assert.equal(await deliver("p1", false), true);
  assert.equal(await deliver("p2", true), false);
  await backend.run(async (ctx) => ctx.db.patch(id, { state: "completed" }));
  assert.equal(await deliver("p1", true), false);
  for (const party of ["p0", "p2", "p3"])
    await backend.action(internal.mail.finalCopy, { id, party, attempt: 0 });
  assert.equal(await deliver("p3", true), false);
  assert.deepEqual(
    sent,
    [1, 0, 2, 3].map((i) => "p" + i + "@example.invalid"),
  );
});
