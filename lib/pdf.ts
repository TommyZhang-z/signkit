import { PDFDocument, degrees } from "pdf-lib";
import { PDF } from "@libpdf/core";
import type { Field } from "./model";
import sharp from "sharp";
import { ordered } from "./parties";
import { textImage } from "./text-image";
import { createHash } from "node:crypto";
export class Problem extends Error {}
export const hash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export async function inspect(bytes: Buffer) {
  if (!bytes.subarray(0, 5).equals(Buffer.from("%PDF-")))
    throw new Problem("Choose a PDF file.");
  try {
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    if (!pdf.getPageCount() || pdf.getPageCount() > 200)
      throw new Problem("Choose a PDF with 1–200 pages.");
    if (pdf.getPages().some((p) => p.getRotation().angle % 90 !== 0))
      throw new Problem("Unsupported page rotation.");
    return pdf;
  } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Problem("This PDF is damaged or password protected.");
  }
}
export function placement(
  f: Field,
  box: { x: number; y: number; width: number; height: number },
  angle: number,
  ratio: number,
) {
  const rotation = ((angle % 360) + 360) % 360;
  const { x, y, width: w, height: h } = box;
  const [W, H] = rotation % 180 ? [h, w] : [w, h];
  const width = Math.min(f.w * W, f.h * H * ratio),
    height = width / ratio;
  const left = (f.x + f.w / 2) * W - width / 2,
    bottom = (1 - f.y - f.h / 2) * H - height / 2;
  const [dx, dy] =
    rotation === 90
      ? [w - bottom, left]
      : rotation === 180
        ? [w - left, h - bottom]
        : rotation === 270
          ? [bottom, h - left]
          : [left, bottom];
  return { x: x + dx, y: y + dy, width, height, rotate: degrees(rotation) };
}
async function signatureImage(signature: string) {
  const raw = Buffer.from(signature, "base64");
  if (raw.length < 8 || raw.readUInt32BE(0) !== 0x89504e47)
    throw new Problem("Invalid signature.");
  const input = sharp(raw, { limitInputPixels: 1500000 });
  const { data, info } = await input
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (
    info.channels !== 4 ||
    !data.some((a, i) => i % 4 === 3 && a > 64 && data[i - 1] < 245)
  )
    throw new Problem("Add your signature before continuing.");
  const png = await input
    .resize({
      width: 900,
      height: 320,
      fit: "inside",
      withoutEnlargement: true,
    })
    .png()
    .toBuffer();
  return png;
}
export async function stamp(
  bytes: Buffer,
  fields: Field[],
  signature: string,
  values: string[] = [],
) {
  const pdf = await incremental(bytes);
  const images = new Map<string, ReturnType<typeof pdf.embedPng>>();
  for (const field of ordered(fields, (await inspect(bytes)).getPageCount())) {
    const sign = !field.type || field.type === "signature";
    const value = sign ? "" : values[field.index];
    let image = images.get(value);
    if (!image) {
      image = pdf.embedPng(
        sign ? await signatureImage(signature) : await textImage(value),
      );
      images.set(value, image);
    }
    const page = pdf.getPage(field.page - 1);
    if (!page) throw new Problem("Invalid page.");
    const pos = placement(
      field,
      page.getCropBox(),
      page.rotation,
      image.aspectRatio,
    );
    page.drawImage(image, {
      ...pos,
      rotate: { angle: pos.rotate.angle, origin: { x: pos.x, y: pos.y } },
    });
  }
  const result = Buffer.from(await pdf.save({ incremental: true }));
  if (
    !result.subarray(0, bytes.length).equals(bytes) ||
    result.length <= bytes.length ||
    result.length - bytes.length > 1048576
  )
    throw new Problem(
      "Cannot sign this PDF incrementally. Re-export the PDF and try again.",
    );
  return result;
}
export async function incremental(bytes: Buffer) {
  try {
    const pdf = await PDF.load(new Uint8Array(bytes));
    if (!pdf.canSaveIncrementally()) return pdf;
  } catch {}
  throw new Problem(
    "This PDF cannot be updated incrementally. Re-export it before sending.",
  );
}
export function reconstruct(original: Buffer, delta: Buffer, expected: string) {
  const output = Buffer.concat([original, delta]);
  if (hash(output) !== expected)
    throw new Problem("Signed PDF integrity check failed.");
  return output;
}
