import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import type { Item } from "./model";
import { textImage } from "./text-image";

// Generate on demand from the same records used to verify the downloadable PDFs.
export async function auditPdf(
  d: Item,
  files: NonNullable<Item["sources"]>,
  owner: boolean,
) {
  const pdf = await PDFDocument.create();
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const accent = rgb(0.77, 0.23, 0.06),
    ink = rgb(0.13, 0.14, 0.16);
  let page: PDFPage,
    y = 0;
  function next() {
    page = pdf.addPage([595, 842]);
    y = 751;
    page.drawText("SignKit", {
      x: 40,
      y: 794,
      font: bold,
      size: 19,
      color: accent,
    });
    page.drawText("AUDIT LOG     /     " + pdf.getPageCount(), {
      x: 432,
      y: 797,
      font: bold,
      size: 11,
      color: ink,
    });
    page.drawText(d._id + "     |     UTC     |     SHA-256", {
      x: 40,
      y: 31,
      font: mono,
      size: 9,
    });
  }
  async function row(text: string, mode: "label" | "hash" | "text" = "text") {
    const font = mode === "label" ? bold : mode === "hash" ? mono : sans;
    const size = mode === "hash" ? 9 : mode === "label" ? 12 : 10;
    if (mode === "label") y -= 9;
    for (const part of Array.from(text)
      .join("")
      .match(/.{1,84}/gu) ?? []) {
      if (y < 64) next();
      const safe = part.replace(/[\x00-\x1f]/g, " ");
      if (/^[\x20-\x7e]*$/.test(safe))
        page!.drawText(safe, {
          x: 40,
          y,
          font,
          size: Math.min(size, 510 / font.widthOfTextAtSize(safe, 1)),
          color: mode === "label" ? accent : ink,
        });
      else {
        try {
          const image = await pdf.embedPng(await textImage(safe));
          const dims = image.scaleToFit(510, 14);
          page!.drawImage(image, { x: 40, y: y - 3, ...dims });
        } catch {
          await row(
            Array.from(safe, (c) =>
              c.charCodeAt(0) > 126 ? "U+" + c.codePointAt(0)!.toString(16) : c,
            ).join(""),
          );
        }
      }
      y -= mode === "label" ? 21 : 16;
    }
  }
  await row("Envelope  /  " + d.state.toUpperCase(), "label");
  await row(d.title);
  if (d.deleteAt)
    await row("Scheduled deletion: " + new Date(d.deleteAt).toISOString());
  await row("Participants", "label");
  for (const p of d.participants ?? [
    { name: d.name, email: d.email, id: "1", role: "signer" },
  ])
    await row(
      p.role +
        " [" +
        p.id +
        "]  " +
        p.name +
        (owner ? "  " + p.email : "") +
        (p.role === "reviewer" && p.receive ? "  (receives copy)" : ""),
    );
  for (const [i, f] of files.entries()) {
    await row("PDF " + (i + 1) + "  /  " + f.pages + " page(s)", "label");
    await row(f.name);
    await row("Original  " + f.hash, "hash");
    if (f.signedHash) await row("Final     " + f.signedHash, "hash");
  }
  await row("Field assignments", "label");
  for (const f of d.fields) {
    const file = (f.fileIndex ?? 0) + 1;
    const pages = f.pages === "all" ? "all" : (f.pages?.join(",") ?? f.page);
    await row(
      "PDF " +
        file +
        "  /  page " +
        pages +
        "  /  " +
        (f.type ?? "signature") +
        "  /  [" +
        (f.recipientId ?? "1") +
        "]  at " +
        (100 * f.x).toFixed(1) +
        "%, " +
        (100 * f.y).toFixed(1) +
        "%",
    );
  }
  await row("Activity", "label");
  for (const e of d.audit) {
    await row(new Date(e.at).toISOString() + "  " + e.event);
    for (const [i, h] of (e.hashes ?? (e.hash ? [e.hash] : [])).entries())
      await row("PDF " + (i + 1) + "     " + h, "hash");
  }
  return pdf.save();
}
