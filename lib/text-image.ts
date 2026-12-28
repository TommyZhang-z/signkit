import { readFileSync } from "node:fs";
import { create, type Font } from "fontkit";
import { join } from "node:path";
import sharp from "sharp";
import { Problem } from "./pdf";
const fonts = new Map<string, Font>();
function face(subset: string) {
  let font = fonts.get(subset);
  if (!font) {
    const path = join(
      process.cwd(),
      "node_modules/@fontsource-variable/noto-sans-sc/files",
      "noto-sans-sc-" + subset + "-wght-normal.woff2",
    );
    font = (create(readFileSync(path)) as Font).getVariation({ wght: 450 });
    fonts.set(subset, font);
  }
  return font;
}
// Render the exact supplied glyphs as paths, without interpolating user text into SVG.
export async function textImage(value: string) {
  let width = 0;
  const paths = [];
  for (const ch of Array.from(value.normalize("NFC"))) {
    const cp = ch.codePointAt(0)!;
    const font = ["latin", "latin-ext", "chinese-simplified", "extra"]
      .map((s) => () => face(s))
      .find((load) => load().hasGlyphForCodePoint(cp))?.();
    if (!font)
      throw new Problem(
        "A character in a text field is unsupported. Try a simpler spelling.",
      );
    const glyph = font.glyphForCodePoint(cp);
    const path = glyph.path.toSVG();
    if (path)
      paths.push(
        '<path transform="translate(' +
          width +
          ' 1020) scale(1 -1)" d="' +
          path +
          '"/>',
      );
    width += glyph.advanceWidth;
  }
  if (!width || !paths.length)
    throw new Problem("Enter visible text for every field.");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    Math.min(2700, Math.ceil(width / 14)) +
    '" height="' +
    Math.max(18, Math.min(92, Math.ceil((2700 * 1280) / width))) +
    '" viewBox="0 0 ' +
    width +
    ' 1280"><g fill="#1b2742">' +
    paths.join("") +
    "</g></svg>";
  return sharp(Buffer.from(svg)).png().toBuffer();
}
