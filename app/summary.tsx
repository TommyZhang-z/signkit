"use client";
import { useState } from "react";
import { Download, FileText, Clock3, CircleCheck } from "lucide-react";
import { request, err, saveFile, Spinner } from "./common";
import type { Item, RecipientView } from "@/lib/model";

export function Expiry({ at }: { at?: number }) {
  if (!at) return null;
  const days = Math.ceil((at - Date.now()) / 86400000);
  return (
    <div className="expiry">
      <Clock3 />
      <span>
        Files and audit log will be deleted on{" "}
        <strong>{new Date(at).toLocaleString()}</strong> (
        {days > 0
          ? days + " day" + (days === 1 ? "" : "s") + " left"
          : "expired"}
        ).
      </span>
    </div>
  );
}
export function Summary({
  doc,
  id,
  token,
}: {
  doc: RecipientView | Item;
  id?: string;
  token?: string;
}) {
  const list = doc.sources ?? [{ name: doc.title + ".pdf", pages: doc.pages }];
  const all = list.map((_, i) => i);
  const [selected, pick] = useState(all),
    [audit, include] = useState(false),
    [busy, work] = useState(false),
    [error, warn] = useState("");
  const canDownload = !("canDownload" in doc) || doc.canDownload;
  async function download(indices: number[], audit: boolean) {
    work(true);
    warn("");
    try {
      const blob = await request<Blob>("download", {
        id,
        token,
        indices,
        audit,
      });
      const name =
        blob.type === "application/zip"
          ? doc.title + " - completed.zip"
          : indices.length
            ? list[indices[0]].name.replace(/\.pdf$/i, "") + " - signed.pdf"
            : doc.title + " - audit.pdf";
      saveFile(blob, name.replace(/[\\/]/g, "_"));
    } catch (e) {
      warn(err(e));
    } finally {
      work(false);
    }
  }
  return (
    <section className="summary">
      <h2>
        <CircleCheck /> All signatures collected
      </h2>
      {"signers" in doc &&
        doc.signers.map((p, i) => (
          <p key={i}>
            {p.name} · Signed{" "}
            {p.signedAt ? new Date(p.signedAt).toLocaleString() : ""}
          </p>
        ))}
      <Expiry at={doc.deleteAt} />
      <h3>{list.length === 1 ? "Document" : list.length + " documents"}</h3>
      {list.map((s, i) => (
        <div className="fileRow" key={i}>
          {canDownload && list.length > 1 ? (
            <input
              type="checkbox"
              aria-label={"Select " + s.name}
              checked={selected.includes(i)}
              onChange={(e) =>
                pick(
                  e.target.checked
                    ? [...selected, i]
                    : selected.filter((n) => n !== i),
                )
              }
            />
          ) : (
            <FileText />
          )}
          <span>
            {s.name}
            <small>
              {s.pages} page{s.pages === 1 ? "" : "s"}
            </small>
          </span>
          {canDownload && (
            <button
              aria-label={"Download " + s.name}
              title="Download PDF"
              disabled={busy}
              onClick={() => download([i], false)}
            >
              <Download />
            </button>
          )}
        </div>
      ))}
      {canDownload ? (
        <>
          {list.length > 1 && (
            <button
              className="text"
              onClick={() => pick(selected.length === list.length ? [] : all)}
            >
              {selected.length === list.length
                ? "Clear selection"
                : "Select all"}
            </button>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={audit}
              onChange={(e) => include(e.target.checked)}
            />
            Include audit log PDF
          </label>
          <button
            className="primary wide"
            disabled={busy || !selected.length}
            onClick={() => download(selected, audit)}
          >
            {busy ? <Spinner /> : <Download />}Download{" "}
            {selected.length === list.length && list.length > 1
              ? "all"
              : selected.length > 1
                ? selected.length
                : ""}{" "}
            {selected.length + Number(audit) > 1 ? "(ZIP)" : "PDF"}
          </button>
          <button
            className="outline wide"
            disabled={busy}
            onClick={() => download([], true)}
          >
            Download audit log only
          </button>
        </>
      ) : (
        <p>
          Review complete. Your invitation only includes the completion summary.
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
