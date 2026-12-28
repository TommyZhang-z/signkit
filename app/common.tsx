"use client";
import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  PenLine,
  X,
} from "lucide-react";
import type { Field } from "@/lib/model";
import type { PDFDocumentProxy, PDFDocumentLoadingTask } from "pdfjs-dist";
export function Brand() {
  return (
    <div className="brand">
      <img width="36" height="36" src="/icon.svg" alt="" />
      SignKit
    </div>
  );
}
export function Spinner() {
  return <LoaderCircle className="spin" />;
}
export function err(e: unknown) {
  return e instanceof Error ? e.message : "Please try again.";
}
export async function request<T = Record<string, string>>(
  op: string,
  data: Record<string, unknown> = {},
): Promise<T> {
  const res = await fetch(
    data.token !== undefined ? "/api/sign" : "/api/workspace",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op, ...data }),
    },
  );
  if (!res.ok) {
    if (res.status === 401 && op !== "login") location.reload();
    throw new Error(
      (await res.json().catch(() => null))?.error ||
        "Unable to complete the request.",
    );
  }
  return op === "pdf" ? ((await res.blob()) as T) : await res.json();
}
export function saveFile(blob: Blob, title: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = title;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function Reader({
  id,
  token,
  fields,
  change,
  signature,
  page,
  setPage,
  total,
  onReady,
}: {
  onReady?: (ready: boolean) => void;
  id?: string;
  token?: string;
  fields: Field[];
  change?: (fields: Field[]) => void;
  signature?: string;
  page: number;
  setPage: (n: number) => void;
  total: number;
}) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [error, setError] = useState("");
  const [ready, setReady] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ i: number; x: number; y: number } | null>(null);
  useEffect(() => {
    let disposed = false,
      task: PDFDocumentLoadingTask | undefined;
    async function load() {
      const [pdfjs, blob] = await Promise.all([
        import("pdfjs-dist"),
        request<Blob>("pdf", { id, token }),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs";
      if (disposed) return;
      task = pdfjs.getDocument({
        data: await blob.arrayBuffer(),
        cMapUrl: "/pdf/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "/pdf/standard_fonts/",
        wasmUrl: "/pdf/wasm/",
      });
      const doc = await task.promise;
      if (!disposed) setPdf(doc);
      else task.destroy();
    }
    load().catch((e) => {
      if (!disposed) setError(err(e));
    });
    return () => {
      disposed = true;
      task?.destroy();
    };
  }, [id, token]);
  useEffect(() => {
    if (!pdf) return;
    let stop = false,
      cancel = () => {};
    setReady(0);
    setError("");
    onReady?.(false);
    pdf
      .getPage(page)
      .then(async (p) => {
        if (stop || !canvas.current) return;
        const c = canvas.current;
        const size = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({
          scale: Math.min(1660 / size.width, 2600 / size.height),
        });
        c.width = viewport.width;
        c.height = viewport.height;
        const task = p.render({ canvas: c, viewport });
        cancel = () => task.cancel();
        await task.promise;
        if (!stop) {
          setReady(page);
          onReady?.(true);
        }
      })
      .catch((e) => {
        if (!stop) setError(err(e));
      });
    return () => {
      stop = true;
      cancel();
    };
  }, [pdf, page, onReady]);
  const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));
  return (
    <div className="reader">
      <div className="pager">
        <button
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft />
        </button>
        Page {page} of {total}
        <button
          aria-label="Next page"
          disabled={page >= total}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
      {error ? (
        <p className="error">{error}</p>
      ) : (
        ready !== page && (
          <div className="loading">
            <Spinner /> Loading PDF
          </div>
        )
      )}
      <div
        className={"paper " + (change ? "editing" : "")}
        style={{ display: ready === page ? "block" : "none" }}
        onClick={(e) => {
          if (!change || fields.length >= 40 || e.target !== canvas.current)
            return;
          const box = e.currentTarget.getBoundingClientRect(),
            w = 0.27,
            h = Math.max(
              0.015,
              Math.min(0.24, (0.086 * box.width) / box.height),
            );
          change([
            ...fields,
            {
              page,
              w,
              h,
              x: clamp((e.clientX - box.left) / box.width - w / 2, 1 - w),
              y: clamp((e.clientY - box.top) / box.height - h / 2, 1 - h),
            },
          ]);
        }}
      >
        <canvas ref={canvas} />
        {fields.map(
          (f, i) =>
            page === f.page && (
              <div
                key={i}
                className="field"
                style={{
                  top: f.y * 100 + "%",
                  left: f.x * 100 + "%",
                  width: f.w * 100 + "%",
                  height: f.h * 100 + "%",
                }}
                onPointerDown={(e) => {
                  if (
                    !change ||
                    (e.target instanceof Element && e.target.closest("button"))
                  )
                    return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const b = e.currentTarget.getBoundingClientRect();
                  drag.current = {
                    i,
                    x: e.clientX - b.left,
                    y: e.clientY - b.top,
                  };
                }}
                onPointerMove={(e) => {
                  const d = drag.current;
                  if (!change || !d || d.i !== i) return;
                  const box =
                    e.currentTarget.parentElement!.getBoundingClientRect();
                  change(
                    fields.map((v, k) =>
                      k === i
                        ? {
                            ...v,
                            x: clamp(
                              (e.clientX - box.left - d.x) / box.width,
                              1 - f.w,
                            ),
                            y: clamp(
                              (e.clientY - box.top - d.y) / box.height,
                              1 - f.h,
                            ),
                          }
                        : v,
                    ),
                  );
                }}
                onLostPointerCapture={() => (drag.current = null)}
              >
                {signature ? (
                  <img alt="Signature" src={signature} />
                ) : (
                  <>
                    <PenLine /> Signature
                  </>
                )}
                {change && (
                  <button
                    aria-label="Remove signature field"
                    onClick={() => change(fields.filter((_, k) => i !== k))}
                  >
                    <X />
                  </button>
                )}
              </div>
            ),
        )}
      </div>
    </div>
  );
}
