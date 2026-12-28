import { cpSync, mkdirSync } from "node:fs";
mkdirSync("public/pdf", { recursive: true });
for (const path of [
  "build/pdf.worker.min.mjs",
  "cmaps",
  "standard_fonts",
  "wasm",
]) {
  cpSync(
    "node_modules/pdfjs-dist/" + path,
    "public/pdf/" + path.split("/").pop(),
    { recursive: true },
  );
}
