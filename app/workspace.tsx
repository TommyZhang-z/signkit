"use client";
import { useState, useEffect, useRef } from "react";
import {
  Activity,
  Settings2,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  CircleCheck,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Files,
  KeyRound,
  Link2,
  LockKeyhole,
  LogOut,
  Mail,
  PenLine,
  Plug,
  Plus,
  Search,
  Send,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { Brand, request, err, Reader, Spinner, saveFile } from "./common";
import { type Item, MAX, status } from "@/lib/model";

import { Settings, type Usage, size } from "./settings";
import { ConnectAgent, AgentGuide } from "./connect";

export function Login({ origin }: { origin: string }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [visible, show] = useState(false);
  return (
    <div className="login">
      <div className="left">
        <div className="login-top">
          <Brand />
          <ConnectAgent origin={origin} />
        </div>
        <form
          className="welcome"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              await request("login", {
                key: new FormData(e.currentTarget).get("key"),
              });
              location.reload();
            } catch (e) {
              setError(err(e));
              setBusy(false);
            }
          }}
        >
          <h1>Welcome back</h1>
          <p>Sign in to your document workspace.</p>
          <input
            type="text"
            name="username"
            autoComplete="username"
            value="SignKit owner"
            readOnly
            hidden
          />
          <label htmlFor="key">Workspace key</label>
          <div className="inputIcon">
            <KeyRound />
            <input
              type={visible ? "text" : "password"}
              name="key"
              id="key"
              required
              autoComplete="current-password"
              placeholder="Enter your workspace key"
            />
            <button
              type="button"
              aria-label={visible ? "Hide key" : "Show key"}
              onClick={() => show(!visible)}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary wide" disabled={busy}>
            {busy ? (
              <Spinner />
            ) : (
              <>
                Sign in <ArrowRight />
              </>
            )}
          </button>
          <details>
            <summary>Where do I find my key?</summary>
            <p>
              Use the owner key saved when this workspace was set up. If you
              received a signing invitation, open the private link in your
              email.
            </p>
          </details>
        </form>
        <small className="private">
          <LockKeyhole /> Private workspace
        </small>
      </div>
      <div className="art">
        <img src="/ink.svg" alt="" />
        <div className="tagline">
          Signed, sealed, <em>sorted.</em>
        </div>
      </div>
    </div>
  );
}
function time(n: number) {
  return new Date(n).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
function Badge({ item }: { item: Item }) {
  const s = status(item);
  return <span className={"badge " + s}>{s}</span>;
}
function History({ items, open }: { items: Item[]; open?: (d: Item) => void }) {
  const events = items
    .flatMap((d) => d.audit.map((a) => ({ ...a, d })))
    .sort((a, b) => b.at - a.at);
  return (
    <div className="history">
      {events.length ? (
        events.map(({ event, d, at }, i) => (
          <div className="event" key={i}>
            <CircleCheck />
            <div>
              {open && (
                <button className="text" onClick={() => open(d)}>
                  {d.title}
                </button>
              )}
              <div>{event}</div>
              <small>{time(at)}</small>
            </div>
          </div>
        ))
      ) : (
        <p>Document activity will appear here.</p>
      )}
    </div>
  );
}
async function sample() {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create(),
    p = pdf.addPage([612, 792]),
    font = await pdf.embedFont(StandardFonts.HelveticaBold);
  p.drawText("SignKit", {
    x: 55,
    y: 712,
    size: 19,
    font,
    color: rgb(0.96, 0.3, 0.1),
  });
  p.drawText("Sample agreement", { x: 55, y: 600, font, size: 32 });
  p.drawText("A practice document for trying out PDF signing.", {
    x: 55,
    y: 558,
    size: 17,
  });
  p.drawLine({
    start: { x: 55, y: 516 },
    end: { x: 557, y: 516 },
    thickness: 1,
  });
  p.drawText(
    "This file is for demonstration only. It creates no obligations.\n\nPlace a signature field on the line below. Then create a signing link\nand open it in a new tab to try the recipient experience.",
    { x: 55, y: 464, size: 14, lineHeight: 24 },
  );
  p.drawLine({
    start: { x: 55, y: 212 },
    end: { x: 302, y: 212 },
    thickness: 1,
  });
  p.drawText("Signature", { x: 55, y: 190, size: 12, font });
  return new File([new Uint8Array(await pdf.save())], "Sample agreement.pdf", {
    type: "application/pdf",
  });
}
const tabs = ["All", "Draft", "Waiting", "Completed", "Revoked", "Expired"];
export function Workspace({ origin }: { origin: string }) {
  const [usage, setUsage] = useState<Usage>();
  const [items, setItems] = useState<Item[]>([]),
    [loading, load] = useState(true),
    [emailReady, email] = useState(false);
  const [section, go] = useState("Documents"),
    [tab, filter] = useState("All"),
    [search, query] = useState(""),
    [item, select] = useState<Item>();
  const [busy, working] = useState(false),
    [error, warn] = useState(""),
    [notice, notify] = useState(""),
    [drag, highlight] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  async function refresh() {
    const data = await request<{
      items: Item[];
      usage: Usage;
      emailReady: boolean;
    }>("list");
    setItems(data.items);
    setUsage(data.usage);
    email(data.emailReady);
    load(false);
  }
  useEffect(() => {
    refresh().catch((e) => {
      warn(err(e));
      load(false);
    });
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(""), 4200);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    const focus = () => {
      if (!item) refresh().catch((e) => warn(err(e)));
      else if (item.state === "pending")
        open(item._id).catch((e) => warn(err(e)));
    };
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [item]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    working(true);
    warn("");
    notify("");
    try {
      await fn();
    } catch (e) {
      warn(err(e));
    } finally {
      working(false);
    }
  }
  async function open(id: string) {
    const { item } = await request<{ item: Item }>("get", { id });
    select(item);
  }
  async function upload(file: File) {
    if (file.size > MAX || !file.name.toLowerCase().endsWith(".pdf"))
      throw new Error("Choose a PDF up to 20 MB.");
    const { url } = await request("upload");
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: file,
    });
    if (!res.ok)
      throw new Error(
        res.status === 413
          ? "Storage limit exceeded. Free space or increase the limit."
          : "Upload failed. Try again.",
      );
    const { id } = await request("create", {
      title: file.name.slice(0, -4).trim().slice(0, 160) || "Untitled PDF",
      storageId: (await res.json()).storageId,
    });
    await open(id);
  }
  const filtered = items.filter(
    (d) =>
      (tab === "All" || tab === status(d)) &&
      [d.title, d.name, d.email]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const feedback = (
    <>
      {(error || notice) && (
        <div role="status" className={"toast " + (error ? "bad" : "")}>
          <span>{error || notice}</span>
          <button
            aria-label="Dismiss"
            onClick={() => {
              warn("");
              notify("");
            }}
          >
            <X />
          </button>
        </div>
      )}
    </>
  );
  if (loading && !usage)
    return (
      <main>
        <div className="title">
          <Brand />
          <Spinner />
        </div>
      </main>
    );
  if (usage && !usage.setup)
    return (
      <main>
        <div className="title">
          <Brand />
        </div>
        <Settings
          wizard
          usage={usage}
          emailReady={emailReady}
          refresh={refresh}
          origin={origin}
        />
      </main>
    );
  if (item)
    return (
      <>
        {feedback}
        <Editor
          key={item._id + item.state}
          item={item}
          emailReady={emailReady}
          busy={busy}
          run={run}
          notify={notify}
          warn={warn}
          reload={() => open(item._id)}
          close={async () => {
            select(undefined);
            await refresh();
          }}
        />
      </>
    );
  return (
    <>
      {feedback}
      <header>
        <div className="bar">
          <Brand />
          <nav>
            {[
              ["Documents", Files],
              ["Activity", Activity],
              ["Integrations", Plug],
              ["Settings", Settings2],
            ].map(([label, Icon]) => (
              <button
                key={String(label)}
                className={section === label ? "active" : ""}
                onClick={() => go(String(label))}
              >
                <Icon />
                {String(label)}
              </button>
            ))}
          </nav>
          <button
            className="logout"
            title="Sign out"
            aria-label="Sign out"
            onClick={() =>
              run(async () => {
                await request("logout");
                location.reload();
              })
            }
          >
            <LogOut />
          </button>
        </div>
      </header>
      <main>
        <div className="title">
          <h1>{section}</h1>
          {section === "Documents" && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => picker.current?.click()}
            >
              <Plus />
              New document
            </button>
          )}
        </div>
        {section === "Documents" ? (
          <>
            <input
              hidden
              type="file"
              accept="application/pdf,.pdf"
              ref={picker}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) run(() => upload(f));
              }}
            />
            <button
              className={"drop " + (drag ? "drag" : "")}
              disabled={busy}
              onClick={() => picker.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                highlight(true);
              }}
              onDragLeave={() => highlight(false)}
              onDrop={(e) => {
                e.preventDefault();
                highlight(false);
                const file = e.dataTransfer.files[0];
                if (file) run(() => upload(file));
              }}
            >
              <div className="dropText">
                {busy ? <Spinner /> : <UploadCloud />}
                <div>
                  <h2>
                    {busy ? "Opening document…" : "Drop a PDF to get started"}
                  </h2>
                  <p>
                    <span>Browse files</span> or drag and drop here · Up to 20
                    MB
                  </p>
                </div>
              </div>
              <img src="/ink.svg" alt="" />
            </button>
            <div className="filters">
              <div className="tabs">
                {tabs
                  .filter(
                    (t) =>
                      !["Revoked", "Expired"].includes(t) ||
                      items.some((d) => status(d) === t) ||
                      tab === t,
                  )
                  .map((t) => (
                    <button
                      className={tab === t ? "active" : ""}
                      key={t}
                      onClick={() => filter(t)}
                    >
                      {t === "Draft" ? "Drafts" : t}
                      {t === "All" && <span>{items.length}</span>}
                    </button>
                  ))}
              </div>
              <div className="inputIcon">
                <Search />
                <input
                  type="search"
                  aria-label="Search documents"
                  placeholder="Search documents"
                  value={search}
                  onChange={(e) => query(e.target.value)}
                />
              </div>
            </div>
            <div className="table">
              <div className="row headings">
                <span>Document</span>
                <span>Recipient</span>
                <span>Status</span>
                <span>Last updated</span>
                <span />
              </div>
              {loading ? (
                <div className="loading">
                  <Spinner />
                </div>
              ) : filtered.length ? (
                filtered.map((d) => (
                  <button key={d._id} className="row" onClick={() => select(d)}>
                    <strong>
                      <FileText />
                      <span>{d.title}</span>
                    </strong>
                    <span>{d.name || "—"}</span>
                    <Badge item={d} />
                    <small>{time(d.updated)}</small>
                    <ChevronRight />
                  </button>
                ))
              ) : (
                <div className="empty">
                  <Files />
                  <h3>
                    {items.length
                      ? "No matching documents"
                      : "No documents yet"}
                  </h3>
                  {items.length ? (
                    <button
                      className="text"
                      onClick={() => {
                        filter("All");
                        query("");
                      }}
                    >
                      Clear filters
                    </button>
                  ) : (
                    <>
                      <p>
                        Upload your first PDF or try the signing flow with a
                        sample.
                      </p>
                      <button
                        disabled={busy}
                        className="outline"
                        onClick={() => run(async () => upload(await sample()))}
                      >
                        Use sample PDF <ArrowRight />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </>
        ) : section === "Settings" && usage ? (
          <Settings
            usage={usage}
            emailReady={emailReady}
            origin={origin}
            refresh={refresh}
          />
        ) : section === "Activity" ? (
          <History items={items} open={select} />
        ) : (
          <div className="integrations">
            <article>
              <Plug />
              <AgentGuide origin={origin} />
            </article>
            <article>
              <Mail />
              <h2>Email invitations</h2>
              <p>
                {emailReady
                  ? "Resend credentials are configured. You can email invitations and send reminders."
                  : "Set RESEND_API_KEY, RESEND_FROM and APP_URL on Convex to send email. Private signing links are available now."}
              </p>
              <h3>Resend webhook</h3>
              <code>
                {process.env.NEXT_PUBLIC_CONVEX_URL?.replace(".cloud", ".site")}
                /webhooks/resend
              </code>
              <small>
                Set RESEND_WEBHOOK_SECRET in Convex to verify delivery events.
              </small>
            </article>
          </div>
        )}
      </main>
    </>
  );
}

type EditorProps = {
  item: Item;
  emailReady: boolean;
  busy: boolean;
  run: (fn: () => Promise<void>) => void;
  notify: (s: string) => void;
  warn: (s: string) => void;
  reload: () => Promise<void>;
  close: () => Promise<void>;
};
function Editor({
  item,
  emailReady,
  busy,
  run,
  notify,
  warn,
  reload,
  close,
}: EditorProps) {
  const [title, setTitle] = useState(item.title),
    [name, setName] = useState(item.name),
    [email, setEmail] = useState(item.email),
    [fields, setFields] = useState(item.fields);
  const [page, setPage] = useState(1),
    [send, byEmail] = useState(emailReady),
    [url, setUrl] = useState("");
  const draft = item.state === "draft",
    waiting = status(item) === "Waiting",
    id = item._id;
  const details = { title, name, email, fields };
  const dirty =
    title !== item.title ||
    name !== item.name ||
    email !== item.email ||
    JSON.stringify(item.fields) !== JSON.stringify(fields);
  useEffect(() => {
    if (waiting)
      request("link", { id })
        .then((r) => setUrl(r.url))
        .catch((e) => warn(err(e)));
  }, [waiting, id, warn]);
  function download(original = false) {
    run(async () =>
      saveFile(
        await request<Blob>("pdf", { id, original }),
        title +
          (original || item.state !== "completed" ? "" : " - signed") +
          ".pdf",
      ),
    );
  }
  return (
    <>
      <header>
        <div className="bar editbar">
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (!dirty || confirm("Discard unsaved edits?")) await close();
              })
            }
          >
            <ArrowLeft />
            Documents
          </button>
          <strong>{item.title}</strong>
          <Badge item={item} />
        </div>
      </header>
      <div className="studio">
        <Reader
          id={id}
          fields={item.state === "completed" ? [] : fields}
          change={draft ? setFields : undefined}
          page={page}
          setPage={setPage}
          total={item.pages}
        />
        <aside>
          {draft ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  if (!fields.length)
                    throw new Error(
                      "Click the PDF to place at least one signature field.",
                    );
                  const res = await request("invite", {
                    id,
                    version: item.updated,
                    details,
                    send,
                  });
                  await reload();
                  if (res.warning) warn(res.warning);
                  else
                    notify(send ? "Invitation sent" : "Signing link created");
                });
              }}
            >
              <h2>Prepare document</h2>
              <label>
                Document name
                <input
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label>
                Recipient name
                <input
                  required
                  maxLength={160}
                  placeholder="Full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                Recipient email
                <input
                  required
                  type="email"
                  maxLength={160}
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <hr />
              <h3>
                <PenLine />
                Signature fields ({fields.length})
              </h3>
              <p>
                Click the PDF to add a field. Drag it to move it or use × to
                remove it.
              </p>
              <div className="chips">
                {[...new Set(fields.map((f) => f.page))].map((n) => (
                  <button type="button" key={n} onClick={() => setPage(n)}>
                    Page {n}
                  </button>
                ))}
              </div>
              <hr />
              <label className="check">
                <input
                  type="checkbox"
                  checked={send}
                  disabled={!emailReady}
                  onChange={(e) => byEmail(e.target.checked)}
                />
                Send invitation by email
              </label>
              <small>
                {emailReady
                  ? "Signing links expire in up to 30 days or when the PDF is deleted."
                  : "Email is not configured. You can share a private link."}
              </small>
              <button className="primary wide" disabled={busy}>
                {busy ? <Spinner /> : send ? <Send /> : <Link2 />}
                {send ? "Send invitation" : "Create signing link"}
              </button>
              <button
                type="button"
                className="outline wide"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await request("save", {
                      id,
                      details,
                      version: item.updated,
                    });
                    await close();
                    notify("Draft saved");
                  })
                }
              >
                Save draft
              </button>
              <button
                type="button"
                className="danger wide"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    if (confirm("Permanently delete this draft and PDF?")) {
                      await request("cancel", { id });
                      await close();
                    }
                  })
                }
              >
                <Trash2 />
                Delete draft
              </button>
            </form>
          ) : (
            <>
              <h2>{waiting ? "Waiting for signature" : status(item)}</h2>
              <p>
                {item.name}
                <br />
                {item.email}
              </p>
              {waiting && (
                <>
                  <label>
                    Private signing link
                    <input
                      readOnly
                      value={url}
                      onFocus={(e) => e.target.select()}
                    />
                  </label>
                  <small>
                    Anyone with this link can sign. Expires{" "}
                    {time(item.expires!)}.
                  </small>
                  <button
                    disabled={!url}
                    className="primary wide"
                    onClick={() =>
                      run(async () => {
                        await navigator.clipboard.writeText(url);
                        notify("Signing link copied");
                      })
                    }
                  >
                    <Copy />
                    Copy signing link
                  </button>
                  {emailReady && (
                    <button
                      disabled={busy}
                      className="outline wide"
                      onClick={() =>
                        run(async () => {
                          await request("send", { id });
                          notify("Email sent");
                          await reload();
                        })
                      }
                    >
                      <Mail />
                      {item.delivery ? "Send reminder" : "Email invitation"}
                    </button>
                  )}
                  <button
                    disabled={busy}
                    className="danger wide"
                    onClick={() =>
                      run(async () => {
                        if (confirm("Revoke this signing link permanently?")) {
                          await request("cancel", { id });
                          await reload();
                        }
                      })
                    }
                  >
                    Revoke link
                  </button>
                </>
              )}
              {item.state === "completed" && (
                <button className="primary wide" onClick={() => download()}>
                  <Download />
                  Download signed PDF
                </button>
              )}
              <button className="outline wide" onClick={() => download(true)}>
                <Download />
                Download original
              </button>
              <hr />
              {item.deleteAt && (
                <small>
                  Auto-delete {time(item.deleteAt)} · {size(item.bytes ?? 0)}{" "}
                  stored
                </small>
              )}
              <h3>Activity</h3>
              <History items={[item]} />
              <button
                className="text"
                onClick={() =>
                  saveFile(
                    new Blob([JSON.stringify(item, null, 2)], {
                      type: "application/json",
                    }),
                    title + " - audit.json",
                  )
                }
              >
                Export audit log <Download />
              </button>
            </>
          )}
        </aside>
      </div>
    </>
  );
}
