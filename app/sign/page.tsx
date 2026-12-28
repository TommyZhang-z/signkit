"use client";
import { useEffect, useRef, useState } from "react";
import SignaturePad from "signature_pad";
import { Brand, Reader, Spinner, request, err, saveFile } from "../common";
import { CircleCheck, Download, PenLine, RotateCcw } from "lucide-react";
import type { RecipientView } from "@/lib/model";

export default function Signing() {
  const [ready, setReady] = useState(false);
  const [doc, setDoc] = useState<RecipientView>(),
    [error, warn] = useState(""),
    [busy, work] = useState(false);
  const [token, setToken] = useState(""),
    [page, setPage] = useState(1),
    [consent, agree] = useState(false);
  const [method, choose] = useState<"drawn" | "typed">("drawn"),
    [signature, ink] = useState(""),
    [name, type] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null),
    pad = useRef<SignaturePad | null>(null);
  const done = doc?.state === "completed";
  useEffect(() => {
    const token = location.hash.slice(1);
    const onHash = () => location.reload();
    window.addEventListener("hashchange", onHash);
    setToken(token);
    request<RecipientView>("view", { token })
      .then((d) => {
        setDoc(d);
        type(d.name);
      })
      .catch(() =>
        warn(
          "This signing link is invalid, expired or revoked. Contact the sender for a new link.",
        ),
      );
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (!doc || done || !canvas.current) return;
    const c = canvas.current;
    ink("");
    if (method === "drawn") {
      const s = new SignaturePad(c, {
        penColor: "#1b2742",
        minWidth: 1.1,
        maxWidth: 2.4,
      });
      pad.current = s;
      let width = 0;
      const resize = () => {
        if (width === c.clientWidth) return;
        width = c.clientWidth;
        const ratio = c.width / width;
        c.getContext("2d")!.setTransform(ratio, 0, 0, ratio, 0, 0);
        s.clear();
        ink("");
      };
      resize();
      window.addEventListener("resize", resize);
      s.addEventListener("endStroke", () => ink(s.toDataURL()));
      return () => {
        s.off();
        window.removeEventListener("resize", resize);
      };
    }
    let stale = false;
    document.fonts.load("500 140px Caveat").then(() => {
      if (stale) return;
      const ctx = c.getContext("2d")!;
      ctx.resetTransform();
      ctx.clearRect(0, 0, c.width, c.height);
      if (!name.trim()) return;
      ctx.font = "500 140px Caveat, cursive";
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.fillStyle = "#1b2742";
      ctx.fillText(name.trim(), c.width / 2, c.height / 2, c.width - 32);
      ink(c.toDataURL());
    });
    return () => {
      stale = true;
    };
  }, [doc, done, method, name]);
  async function action(fn: () => Promise<void>) {
    work(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn(err(e));
    } finally {
      work(false);
    }
  }
  return (
    <>
      <header>
        <div className="bar">
          <Brand />
          <strong>{doc?.title}</strong>
        </div>
      </header>
      {!doc ? (
        <main className="center">{error || <Spinner />}</main>
      ) : done ? (
        <main className="center">
          <CircleCheck />
          <h1>Document signed</h1>
          <p>Your signature has been added to {doc.title}.</p>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              action(async () =>
                saveFile(
                  await request<Blob>("pdf", { token }),
                  doc.title + " - signed.pdf",
                ),
              )
            }
          >
            <Download /> Download signed PDF
          </button>
          {error && <p className="error">{error}</p>}
        </main>
      ) : (
        <div className="studio">
          <Reader
            onReady={setReady}
            token={token}
            fields={doc.fields}
            page={page}
            setPage={setPage}
            total={doc.pages}
            signature={signature}
          />
          <aside>
            <h2>Review and sign</h2>
            <p>
              For {doc.name}
              <br />
              {doc.email}
            </p>
            <h3>
              <PenLine />
              Signature fields ({doc.fields.length})
            </h3>
            <div className="chips">
              {[...new Set(doc.fields.map((f) => f.page))].map((n) => (
                <button key={n} onClick={() => setPage(n)}>
                  Page {n}
                </button>
              ))}
            </div>
            <hr />
            <div className="tabs">
              <button
                className={method === "drawn" ? "active" : ""}
                onClick={() => choose("drawn")}
              >
                Draw
              </button>
              <button
                className={method === "typed" ? "active" : ""}
                onClick={() => choose("typed")}
              >
                Type
              </button>
            </div>
            {method === "typed" && (
              <input
                aria-label="Typed signature"
                maxLength={70}
                value={name}
                onChange={(e) => type(e.target.value)}
              />
            )}
            <canvas
              className="pad"
              ref={canvas}
              width="900"
              height="300"
              aria-label="Your signature"
            />
            {method === "drawn" && (
              <button
                className="text"
                onClick={() => {
                  pad.current?.clear();
                  ink("");
                }}
              >
                <RotateCcw />
                Clear
              </button>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => agree(e.target.checked)}
              />
              I have reviewed this document and agree to sign it electronically.
              Apply my signature to all marked fields.
            </label>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button
              className="primary wide"
              disabled={busy || !ready || !consent || !signature}
              onClick={() =>
                action(async () => {
                  await request("sign", {
                    token,
                    method,
                    consent,
                    signature: signature.split(",")[1],
                  });
                  setDoc({ ...doc, state: "completed" });
                })
              }
            >
              {busy ? <Spinner /> : <CircleCheck />}Finish signing
            </button>
            <button
              className="outline wide"
              disabled={busy}
              onClick={() =>
                action(async () =>
                  saveFile(
                    await request<Blob>("pdf", { token }),
                    doc.title + ".pdf",
                  ),
                )
              }
            >
              <Download />
              Download PDF
            </button>
          </aside>
        </div>
      )}
    </>
  );
}
