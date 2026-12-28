import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { hash, inspect, placement, stamp } from "../lib/pdf";
import { matches, recipientSchema } from "../lib/backend";
import sharp from "sharp";
const field = { page: 1, x: 0.2, y: 0.3, w: 0.25, h: 0.1 };
test("signature coordinates use the rotated crop box and preserve aspect ratio", () => {
  const box = { x: 10, y: 20, width: 600, height: 800 };
  for (const [angle, x, y, w, h] of [
    [0, 130, 505, 150, 70],
    [90, 250, 20 + 260 - 450 / 7, 900 / 7, 60],
    [180, 490, 335, 150, 70],
    [270, 370, 20 + 540 + 450 / 7, 900 / 7, 60],
  ]) {
    const pos = placement(field, box, angle, 15 / 7);
    for (const [actual, expected] of [
      [pos.x, x],
      [pos.y, y],
      [pos.width, w],
      [pos.height, h],
      [pos.rotate.angle, angle],
    ])
      assert.ok(
        Math.abs(actual - expected) < 0.0001,
        JSON.stringify({ angle, actual, expected }),
      );
  }
});
test("rejects invalid boxes, empty recipients, empty field lists and multiline titles", () => {
  const valid = {
    title: "合同",
    name: "Test",
    email: "a@example.org",
    fields: [field],
  };
  assert.ok(recipientSchema.safeParse(valid).success);
  for (const invalid of [
    { fields: [] },
    { name: " " },
    { email: "a" },
    { title: "abc\n123" },
    { fields: [{ ...field, x: 0.8 }] },
  ])
    assert.equal(
      recipientSchema.safeParse({ ...valid, ...invalid }).success,
      false,
    );
});
test("invalid PDFs and transparent signatures cannot complete a request", async () => {
  await assert.rejects(inspect(Buffer.from("bad")));
  const doc = await PDFDocument.create();
  doc.addPage();
  const source = Buffer.from(await doc.save());
  const png = async (alpha: number) =>
    (
      await sharp({
        create: {
          width: 60,
          height: 20,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha },
        },
      })
        .png()
        .toBuffer()
    ).toString("base64");
  await assert.rejects(stamp(source, [field], await png(0)));
  const output = await stamp(source, [field], await png(1));
  assert.notEqual(hash(source), hash(output));
  assert.equal((await inspect(output)).getPageCount(), 1);
});
test("key check fails closed", () => {
  assert.equal(matches("", ""), false);
  assert.equal(matches("X", "Y"), false);
  assert.ok(matches("X", "X"));
});

test("incremental updates preserve every original byte even on rotated pages", async () => {
  const pdf = await PDFDocument.create();
  const { degrees } = await import("pdf-lib");
  for (const rotation of [0, 90, 180, 270])
    pdf.addPage([600, 800]).setRotation(degrees(rotation));
  const input = Buffer.from(await pdf.save());
  const signature = (
    await sharp({
      create: { width: 120, height: 30, channels: 4, background: "navy" },
    })
      .png()
      .toBuffer()
  ).toString("base64");
  const output = await stamp(
    input,
    [1, 2, 3, 4].map((page) => ({ ...field, page })),
    signature,
  );
  assert.ok(output.subarray(0, input.length).equals(input));
  assert.ok(
    output.length > input.length && output.length - input.length < 50000,
  );
  assert.equal((await inspect(output)).getPageCount(), 4);
});
