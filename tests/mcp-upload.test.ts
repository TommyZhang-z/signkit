import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, degrees, rgb } from "pdf-lib";
import sharp from "sharp";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import { renderPage } from "../lib/preview";
import { stamp } from "../lib/pdf";

test("MCP page previews and stamped signatures share rotated, cropped display coordinates", async () => {
  const pdf = await PDFDocument.create();
  for (const angle of [0, 90, 180, 270]) {
    const page = pdf.addPage([500, 700]);
    page.setCropBox(40, 60, 400, 600);
    page.setRotation(degrees(angle));
    page.drawRectangle({
      x: 60,
      y: 80,
      width: 20,
      height: 20,
      color: rgb(1, 0, 0),
    });
  }
  const src = Buffer.from(await pdf.save());
  const png = await sharp({
    create: { width: 100, height: 36, channels: 3, background: "navy" },
  })
    .png()
    .toBuffer();
  const out = await stamp(
    src,
    [{ page: 1, pages: "all", x: 0.25, y: 0.4, w: 0.3, h: 0.12 }],
    png.toString("base64"),
  );
  for (let i = 0; i < 4; i++) {
    const { image, width, height, rotation } = await renderPage(
      out,
      i + 1,
      600,
    );
    assert.equal(rotation, i * 90);
    assert.deepEqual([width, height], i % 2 ? [600, 400] : [400, 600]);
    const data = await sharp(image).raw().toBuffer();
    const pixel = (x: number, y: number) =>
      Array.from(data.subarray((y * width + x) * 3, (y * width + x) * 3 + 3));
    const [x, y] = [
      [30, 570],
      [30, 30],
      [370, 30],
      [570, 370],
    ][i];
    const red = pixel(x, y);
    assert.ok(red[0] > 200 && red[1] < 20, "crop marker " + rotation);
    const blue = pixel(0.4 * width, 0.46 * height);
    assert.ok(blue[0] < 20 && blue[2] > 100, "position " + rotation);
  }
  await assert.rejects(renderPage(src, 5), /outside/);
});
test("browser sessions bind tenant, key and ordered ticket set and cannot delete a finished draft", async (t) => {
  const prev = process.env.SIGNKIT_SERVICE_KEY;
  const key = (process.env.SIGNKIT_SERVICE_KEY = "local-unit");
  t.after(() => {
    if (prev === undefined) delete process.env.SIGNKIT_SERVICE_KEY;
    else process.env.SIGNKIT_SERVICE_KEY = prev;
  });
  const c = convexTest(schema, {
    "../convex/_generated/api.js": () => import("../convex/_generated/api"),
    "../convex/documents.ts": () => import("../convex/documents"),
    "../convex/uploads.ts": () => import("../convex/uploads"),
    "../convex/cleanup.ts": () => import("../convex/cleanup"),
  });
  const auth = { key, tenant: "a", parent: "alice" };
  const keyId = await c.run(async (ctx) => {
    await ctx.db.insert("accounts", {
      tenant: "a",
      name: "Demo",
      used: 0,
      reserved: 0,
      disabled: false,
      quota: null,
    });
    return ctx.db.insert("keys", {
      tenant: "a",
      digest: "alice",
      suffix: "a",
      label: "a",
    });
  });
  async function start(token: string, additional: string[] = []) {
    const s = await c.mutation(api.uploads.ticket, {
      ...auth,
      browser: true,
      token,
      additional,
    });
    assert.ok(s);
    return { ...auth, sessionId: s.sessionId };
  }
  async function upload(token: string) {
    const id = await c.mutation(internal.uploads.claim, { token });
    assert.ok(id);
    const file = await c.run((ctx) => ctx.storage.store(new Blob(["sample"])));
    assert.ok(await c.mutation(internal.uploads.attach, { id, file }));
    return file;
  }
  const s = await start("one", ["two"]),
    other = await start("other");
  const status = (a = s, now = Date.now()) =>
    c.query(api.uploads.status, { ...a, now });
  assert.equal((await status())?.status, "waiting");
  assert.equal(await status({ ...s, tenant: "owner" }), null);
  assert.equal(await status({ ...s, parent: "another" }), null);
  assert.equal(
    await c.mutation(api.uploads.cancelSession, { ...s, parent: "another" }),
    null,
  );
  const a = await upload("one"),
    b = await upload("two"),
    f = await upload("other");
  assert.equal((await status())?.status, "uploading");
  const create = (original: typeof a, extra: typeof a) =>
    c.mutation(api.documents.create, {
      key,
      tenant: "a",
      title: "Test",
      email: "",
      name: "",
      fields: [],
      pages: 1,
      originalHash: "hash",
      original,
      attachments: [{ original: extra, originalHash: "extra", pages: 1 }],
    });
  await assert.rejects(create(b, a));
  await assert.rejects(create(a, f));
  const doc = await create(a, b);
  assert.equal(
    await c.query(api.documents.get, {
      key,
      tenant: "owner",
      id: doc,
      now: Date.now(),
    }),
    null,
  );
  assert.equal(
    await c.query(api.documents.file, {
      key,
      tenant: "owner",
      document: doc,
      id: b,
      now: Date.now(),
    }),
    null,
  );
  const done = await c.mutation(api.uploads.cancelSession, s);
  assert.ok(done && "documentId" in done && done.documentId === doc);
  assert.equal((await status())?.status, "completed");
  assert.equal(
    (await c.mutation(api.uploads.cancelSession, other))?.status,
    "cancelled",
  );
  assert.equal((await status(other))?.status, "cancelled");
  assert.equal(await c.run((ctx) => ctx.storage.get(f)), null);
  assert.equal(
    (await c.run((ctx) => ctx.db.query("accounts").unique()))?.used,
    12,
  );
  const stale = await start("unused");
  assert.equal((await status(stale, Date.now() + 901000))?.status, "expired");
  await c.run((ctx) => ctx.db.delete("keys", keyId));
  assert.equal(await status(stale), null);
  assert.equal(
    await c.mutation(internal.uploads.claim, { token: "unused" }),
    null,
  );
});
