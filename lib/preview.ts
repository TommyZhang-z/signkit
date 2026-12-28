import { join, sep } from "node:path";
import { Problem } from "./pdf";

// Use PDF.js' displayed crop box and rotation, matching the browser Reader.
// A preview is one bounded in-memory image and is never sent to file storage.
export async function renderPage(
  bytes: Uint8Array,
  pageNumber: number,
  longEdge = 1440,
) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const asset = (folder: string) =>
    join(process.cwd(), "node_modules", "pdfjs-dist", folder) + sep;
  const task = getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
    stopAtErrors: true,
    maxImageSize: 32_000_000,
    useSystemFonts: false,
    cMapUrl: asset("cmaps"),
    cMapPacked: true,
    standardFontDataUrl: asset("standard_fonts"),
    wasmUrl: asset("wasm"),
  });
  try {
    const pdf = await task.promise;
    if (
      !Number.isInteger(pageNumber) ||
      pageNumber < 1 ||
      pageNumber > pdf.numPages
    )
      throw new Problem("Page outside this PDF.");
    const page = await pdf.getPage(pageNumber);
    const view = page.getViewport({ scale: 1 });
    const scale = Math.min(longEdge, 1800) / Math.max(view.width, view.height);
    const viewport = page.getViewport({ scale });
    const width = Math.round(viewport.width),
      height = Math.round(viewport.height);
    if (!(width > 0 && height > 0 && width <= 1800 && height <= 1800))
      throw new Problem("Invalid page dimensions.");
    const canvas = createCanvas(width, height);
    const job = page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      viewport,
      transform: [width / viewport.width, 0, 0, height / viewport.height, 0, 0],
      background: "#ffffff",
    });
    const timer = setTimeout(() => job.cancel(), 15000);
    try {
      await job.promise;
    } finally {
      clearTimeout(timer);
    }
    let image = await canvas.encode("jpeg", 89);
    if (image.length > 1800000) image = await canvas.encode("jpeg", 70);
    if (image.length > 1800000)
      throw new Problem("Request a smaller longEdge.");
    return { width, height, rotation: viewport.rotation, image };
  } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Problem(
      "Could not render this page. Ask the sender to confirm placement manually.",
    );
  } finally {
    await task.destroy();
  }
}
