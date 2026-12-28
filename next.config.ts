import type { NextConfig } from "next";
const config: NextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/api/mcp": [
      "./lib/widget.html",
      "./node_modules/pdfjs-dist/legacy/build/pdf*.mjs",
      "./node_modules/pdfjs-dist/cmaps/*",
      "./node_modules/pdfjs-dist/standard_fonts/*",
      "./node_modules/pdfjs-dist/wasm/*",
      "./node_modules/@napi-rs/canvas-*/**/*.node",
    ],
    "/api/*": [
      "./node_modules/@fontsource-variable/noto-sans-sc/files/noto-sans-sc-*-wght-normal.woff2",
    ],
  },
  serverExternalPackages: [
    "pdfjs-dist",
    "@napi-rs/canvas",
    "fontkit",
    "@libpdf/core",
    "pdf-lib",
    "@modelcontextprotocol/sdk",
  ],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          {
            key: "Content-Security-Policy",
            value:
              "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
          },
        ],
      },
    ];
  },
  devIndicators: false,
};
export default config;
