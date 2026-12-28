"use client";
import { useEffect, useState } from "react";
import { Brand, Spinner, err } from "../common";
import { MAX } from "@/lib/model";
async function transfer(op: string, names?: string[]) {
  const res = await fetch("/api/transfer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ticket: location.hash.slice(1), names }),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Invalid upload link.");
  return data;
}
export default function Upload() {
  const [target, set] = useState<{ name: string; urls: string[] }>(),
    [error, warn] = useState(""),
    [busy, work] = useState(false),
    [id, done] = useState(""),
    [files, pick] = useState<File[]>([]);
  useEffect(() => {
    transfer("check")
      .then(set)
      .catch((e) => warn(err(e)));
  }, []);
  return (
    <main className="receipt">
      <Brand />
      <h1>{id ? "Draft created" : "Upload PDF files"}</h1>
      {id ? (
        <>
          <p>
            Return to your agent and say “Uploaded”. Your agent can look up this
            draft automatically. No invitations were sent.
          </p>
          <details>
            <summary>Draft ID for older agents</summary>
            <code>{id}</code>
          </details>
        </>
      ) : target ? (
        <>
          <p>
            Workspace · <strong>{target.name}</strong>
          </p>
          <p>
            Only upload to a workspace you trust. Its agents will have access to
            the file. This link works once and expires in 15 minutes.
          </p>
          <p>Select {target.urls.length} PDF(s) · 20 MB combined</p>
          <input
            multiple={target.urls.length > 1}
            type="file"
            accept="application/pdf,.pdf"
            disabled={busy}
            onChange={(e) => pick(Array.from(e.target.files ?? []))}
          />
          {files.map((f, i) => (
            <div key={i} className="fileRow">
              <span>
                {i + 1}. {f.name}
              </span>
              <button
                disabled={busy || !i}
                onClick={() => {
                  const next = [...files];
                  next.splice(i - 1, 0, ...next.splice(i, 1));
                  pick(next);
                }}
              >
                ↑
              </button>
            </div>
          ))}
          <button
            className="primary wide"
            disabled={busy || files.length !== target.urls.length}
            onClick={async () => {
              work(true);
              warn("");
              try {
                if (files.reduce((size, f) => size + f.size, 0) > MAX)
                  throw Error("Use at most 20 MB combined.");
                for (const file of files)
                  if ((await file.slice(0, 5).text()) !== "%PDF-")
                    throw Error("Choose PDF files only.");
                for (const [i, file] of files.entries()) {
                  const res = await fetch(target.urls[i], {
                    method: "POST",
                    body: file,
                    headers: { "Content-Type": "application/pdf" },
                  });
                  if (!res.ok)
                    throw Error(
                      "Unable to upload. Check storage and request a new link.",
                    );
                }
                done(
                  (
                    await transfer(
                      "create",
                      files.map((f) => f.name.slice(0, 160)),
                    )
                  ).id,
                );
                history.replaceState(null, "", "/upload");
              } catch (e) {
                warn(err(e));
              } finally {
                work(false);
              }
            }}
          >
            {busy ? <Spinner /> : "Create private draft"}
          </button>
        </>
      ) : (
        !error && <Spinner />
      )}
      {error && <p className="error">{error}</p>}
    </main>
  );
}
