"use client";
import { useEffect, useRef, useState } from "react";
import SignaturePad from "signature_pad";
import { Brand, Reader, Spinner, request, err, saveFile } from "../common";
import { CircleCheck, Download, PenLine, RotateCcw } from "lucide-react";
import { Summary } from "../summary";
import { ordered, labels } from "@/lib/parties";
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
  const [fileIndex, setFile] = useState(0),
    [values, fill] = useState<string[]>([]),
    [step, move] = useState(-1);
  const steps = doc
    ? ordered(doc.fields, doc.sources?.map((s) => s.pages) ?? doc.pages)
    : [];
  const active = steps[step];
  const reviewer = doc?.role === "reviewer";
  const needsSignature = doc?.fields.some(
    (f) => !f.type || f.type === "signature",
  );
  function jump(index: number) {
    const f = steps[index];
    if (!f) return;
    setFile(f.fileIndex ?? 0);
    setPage(f.page);
    move(index);
  }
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
        const now = new Date();
        fill(
          d.fields.map((f) =>
            f.type === "name"
              ? d.name
              : f.type === "date"
                ? new Date(+now - now.getTimezoneOffset() * 60000)
                    .toISOString()
                    .slice(0, 10)
                : "",
          ),
        );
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
  useEffect(() => {
    if (!doc || done || (!doc.signedAt && !reviewer)) return;
    const refresh = () => {
      if (!document.hidden)
        request<RecipientView>("view", { token })
          .then((d) => {
            if (d.state === "completed") setDoc(d);
          })
          .catch((e) => warn(err(e)));
    };
    const timer = setInterval(refresh, 45000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [doc, done, reviewer, token]);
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
        <main className="receipt">
          <Summary doc={doc} token={token} />
        </main>
      ) : doc.signedAt ? (
        <main className="receipt">
          <CircleCheck />
          <h2>Your signature is saved</h2>
          <p>
            Waiting for the other signers. Reopen this private link to download
            your copies once everyone has signed.
          </p>
          {doc.signers.map((p, i) => (
            <p key={i}>
              {p.name} · {p.signedAt ? "Signed" : "Waiting"}
            </p>
          ))}
          <button className="outline wide" onClick={() => location.reload()}>
            Refresh status
          </button>
          {error && <p className="error">{error}</p>}
        </main>
      ) : (
        <div className="studio">
          <Reader
            key={fileIndex}
            onReady={setReady}
            token={token}
            fields={doc.fields}
            page={page}
            setPage={(n) => {
              setPage(n);
              move(-1);
            }}
            total={doc.sources?.[fileIndex]?.pages ?? doc.pages}
            signature={signature}
            fileIndex={fileIndex}
            setFileIndex={setFile}
            sources={doc.sources}
            active={active?.index}
            values={values}
            focusField={(index) =>
              jump(steps.findIndex((s) => s.index === index && s.page === page))
            }
          />
          <aside>
            <h2>{reviewer ? "Review only" : "Review and sign"}</h2>
            <p>
              For {doc.name}
              <br />
              {doc.email}
            </p>
            {doc.expires && (
              <small>
                Link expires {new Date(doc.expires).toLocaleString()}
              </small>
            )}
            {reviewer ? (
              <p>
                No signature or approval is required.{" "}
                {doc.receive
                  ? "Your completed copy will be available here."
                  : "You’ll see a summary here when signing is complete."}
              </p>
            ) : (
              <>
                <hr />
                <h3>
                  <PenLine />{" "}
                  {step === -1
                    ? steps.length + " field positions"
                    : "Field " + (step + 1) + " of " + steps.length}
                </h3>
                {active && (
                  <p>
                    {active.label || labels[active.type ?? "signature"]} · PDF{" "}
                    {(active.fileIndex ?? 0) + 1}, page {active.page}
                    {active.pages ? " · Repeated value" : ""}
                  </p>
                )}
                <div className="chips">
                  {step > 0 && (
                    <button onClick={() => jump(step - 1)}>Previous</button>
                  )}
                  <button
                    onClick={() =>
                      jump(step >= steps.length - 1 ? 0 : step + 1)
                    }
                  >
                    {step < 0
                      ? "Go to first field"
                      : step === steps.length - 1
                        ? "Back to first"
                        : "Next field"}
                  </button>
                </div>
                {Array.from(new Set(steps.map((s) => s.index))).map((i) => {
                  const f = doc.fields[i];
                  if (!f.type || f.type === "signature") return null;
                  return (
                    <label
                      key={i}
                      className={active?.index === i ? "activeLabel" : ""}
                    >
                      {f.label || labels[f.type]}
                      {f.pages ? " · repeated" : ""}
                      <input
                        type={f.type === "date" ? "date" : "text"}
                        maxLength={f.type === "initials" ? 12 : 160}
                        value={values[i] ?? ""}
                        onFocus={() => {
                          if (active?.index !== i)
                            jump(steps.findIndex((s) => s.index === i));
                        }}
                        onChange={(e) =>
                          fill(
                            values.map((v, k) =>
                              k === i ? e.target.value : v,
                            ),
                          )
                        }
                      />
                    </label>
                  );
                })}
                {needsSignature && (
                  <>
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
                  </>
                )}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => agree(e.target.checked)}
                  />
                  I have reviewed all documents and agree to sign electronically
                  at all my marked positions.
                </label>
                {error && (
                  <p role="alert" className="error">
                    {error}
                  </p>
                )}
                <button
                  className="primary wide"
                  disabled={
                    busy ||
                    !ready ||
                    !consent ||
                    (needsSignature && !signature) ||
                    doc.fields.some(
                      (f, i) =>
                        f.type && f.type !== "signature" && !values[i]?.trim(),
                    )
                  }
                  onClick={() =>
                    action(async () => {
                      await request("sign", {
                        token,
                        method,
                        values,
                        consent,
                        signature: signature.split(",")[1],
                      });
                      setDoc(await request<RecipientView>("view", { token }));
                      window.scrollTo(0, 0);
                    })
                  }
                >
                  {busy ? <Spinner /> : <CircleCheck />}Finish signing
                </button>
              </>
            )}
            <button
              className="outline wide"
              disabled={busy}
              onClick={() =>
                action(async () =>
                  saveFile(
                    await request<Blob>("pdf", { token, fileIndex }),
                    doc.sources?.[fileIndex]?.name ?? doc.title + ".pdf",
                  ),
                )
              }
            >
              <Download />
              Download current PDF
            </button>
          </aside>
        </div>
      )}
    </>
  );
}
