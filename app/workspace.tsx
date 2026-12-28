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
import { Summary } from "./summary";
import {
  kinds,
  labels,
  roles,
  ordered,
  type Person,
  type Kind,
} from "@/lib/parties";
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
  const [queue, enqueue] = useState<File[]>([]);
  function stage(incoming: File[]) {
    if (!incoming.length) return;
    const files = [...queue, ...incoming];
    if (
      files.length > 5 ||
      files.reduce((n, f) => n + f.size, 0) > MAX ||
      files.some((f) => !f.name.toLowerCase().endsWith(".pdf"))
    ) {
      warn("Choose up to 5 PDFs, 20 MB combined.");
      return;
    }
    enqueue(files);
  }
  async function upload() {
    const files = [];
    for (const file of queue) {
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
      files.push({
        name: file.name.slice(0, 160),
        storageId: (await res.json()).storageId,
      });
    }
    const { id } = await request("create", {
      title:
        queue[0].name.slice(0, -4).trim().slice(0, 160) || "Untitled envelope",
      files,
    });
    enqueue([]);
    await open(id);
  }
  const filtered = items.filter(
    (d) =>
      (tab === "All" || tab === status(d)) &&
      [
        d.title,
        d.name,
        d.email,
        ...(d.participants ?? []).flatMap((p) => [p.email, p.name]),
        ...(d.sources ?? []).map((f) => f.name),
      ]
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
              New envelope
            </button>
          )}
        </div>
        {section === "Documents" ? (
          <>
            <input
              hidden
              type="file"
              accept="application/pdf,.pdf"
              multiple
              ref={picker}
              onChange={(e) => {
                stage(Array.from(e.target.files ?? []));
                e.target.value = "";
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
                if (!busy) stage(Array.from(e.dataTransfer.files));
              }}
            >
              <div className="dropText">
                {busy ? <Spinner /> : <UploadCloud />}
                <div>
                  <h2>
                    {busy ? "Opening document…" : "Drop PDFs to get started"}
                  </h2>
                  <p>
                    <span>Browse files</span> · Up to 5 PDFs, 20 MB combined
                  </p>
                </div>
              </div>
              <img src="/ink.svg" alt="" />
            </button>
            {queue.length > 0 && (
              <section className="queue">
                <h3>
                  One envelope · {queue.length} PDF
                  {queue.length === 1 ? "" : "s"}
                </h3>
                <p>
                  Everyone who signs or reviews can read all files in this
                  order.
                </p>
                {queue.map((f, i) => (
                  <div key={i} className="fileRow">
                    <span>
                      {i + 1}. {f.name}
                    </span>
                    <small>{size(f.size)}</small>
                    <button
                      aria-label="Move up"
                      disabled={busy || !i}
                      onClick={() => {
                        const next = [...queue];
                        next.splice(i - 1, 0, ...next.splice(i, 1));
                        enqueue(next);
                      }}
                    >
                      ↑
                    </button>
                    <button
                      aria-label="Remove PDF"
                      disabled={busy}
                      onClick={() => enqueue(queue.filter((_, k) => k !== i))}
                    >
                      <X />
                    </button>
                  </div>
                ))}
                <div className="chips">
                  <button
                    disabled={busy}
                    onClick={() => picker.current?.click()}
                  >
                    Add PDF
                  </button>
                </div>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => run(upload)}
                >
                  Create envelope <ArrowRight />
                </button>
              </section>
            )}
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
                <span>Participants</span>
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
                      <span>
                        {d.title}
                        {(d.sources?.length ?? 0) > 1
                          ? " · " + d.sources?.length + " PDFs"
                          : ""}
                      </span>
                    </strong>
                    <span>
                      {d.name || "—"}
                      {d.participants && d.participants.length > 1
                        ? " +" + (d.participants.length - 1)
                        : ""}
                    </span>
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
                        onClick={() => run(async () => stage([await sample()]))}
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
  const initial: Person[] = item.participants ?? [
    { id: "s1", name: item.name, email: item.email, role: "signer" },
  ];
  const initialFields = item.fields.map((f) => ({
    ...f,
    recipientId: f.recipientId ?? initial[0].id,
  }));
  const [title, setTitle] = useState(item.title),
    [people, update] = useState(initial),
    [fields, setFields] = useState<Item["fields"]>(initialFields);
  const signers = people.filter((p) => p.role === "signer");
  const [recipientId, assign] = useState(signers[0].id),
    [kind, choose] = useState<Kind>("signature"),
    [repeat, mode] = useState("one"),
    [range, pages] = useState(""),
    [label, caption] = useState("");
  const [fileIndex, setFile] = useState(0),
    [page, setPage] = useState(1),
    [send, byEmail] = useState(emailReady),
    [urls, setUrls] = useState<Record<string, string>>({});
  const total = item.sources?.[fileIndex]?.pages ?? item.pages;
  const positions = ordered(
    fields,
    item.sources?.map((s) => s.pages) ?? item.pages,
  );
  function patch(id: string, changes: Partial<Person>) {
    update(people.map((p) => (p.id === id ? { ...p, ...changes } : p)));
  }
  function discard(p: Person) {
    if (
      fields.some((f) => f.recipientId === p.id) &&
      !confirm("Remove this person and their fields?")
    )
      return;
    setFields(fields.filter((f) => f.recipientId !== p.id));
    update(people.filter((q) => q.id !== p.id));
    if (p.id === recipientId) assign(signers.find((q) => q.id !== p.id)!.id);
  }
  function change(next: Item["fields"]) {
    if (next.length > fields.length && repeat === "selected") {
      const list = range.split(",").map(Number);
      if (
        list.some((n) => !Number.isInteger(n) || n < 1 || n > total) ||
        new Set(list).size !== list.length
      ) {
        warn("Enter unique page numbers from 1 to " + total + ".");
        return;
      }
      next[next.length - 1].pages = list;
      setPage(list[0]);
    }
    setFields(next);
  }
  const draft = item.state === "draft",
    waiting = status(item) === "Waiting",
    id = item._id;
  const details = { title, participants: people, fields };
  const dirty =
    draft &&
    (title !== item.title ||
      JSON.stringify(people) !== JSON.stringify(initial) ||
      JSON.stringify(fields) !== JSON.stringify(initialFields));
  const complete = item.state === "completed";
  useEffect(() => {
    if (waiting || (complete && item.participants))
      request<{ url?: string; links?: { recipientId: string; url: string }[] }>(
        "link",
        { id },
      )
        .then((r) =>
          setUrls(
            r.links
              ? Object.fromEntries(r.links.map((p) => [p.recipientId, p.url]))
              : { s1: r.url! },
          ),
        )
        .catch((e) => warn(err(e)));
  }, [waiting, complete, id, warn, item.participants]);
  function download() {
    run(async () =>
      saveFile(
        await request<Blob>("pdf", { id, original: true, fileIndex }),
        item.sources?.[fileIndex]?.name ?? title + ".pdf",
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
          key={fileIndex}
          sources={item.sources}
          fileIndex={fileIndex}
          setFileIndex={(i) => {
            setFile(i);
            pages("");
          }}
          defaults={{
            type: kind,
            recipientId,
            ...(repeat === "all" ? { pages: "all" } : {}),
            ...(kind === "text" && label ? { label } : {}),
          }}
          people={people}
          id={id}
          fields={item.state === "completed" ? [] : fields}
          change={draft ? change : undefined}
          page={page}
          setPage={setPage}
          total={total}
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
                    notify(
                      send ? "Invitations submitted" : "Private links created",
                    );
                });
              }}
            >
              <h2>Prepare envelope</h2>
              <label>
                Envelope name
                <input
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <h3>Participants</h3>
              {people.map((p, i) => (
                <div key={p.id} className="party">
                  <div className="lineup">
                    <span>
                      {p.role} {i + 1}
                    </span>
                    {(p.role !== "signer" || signers.length > 1) && (
                      <button
                        aria-label="Remove participant"
                        type="button"
                        onClick={() => discard(p)}
                      >
                        <X />
                      </button>
                    )}
                  </div>
                  <input
                    aria-label={p.role + " name " + (i + 1)}
                    required
                    maxLength={160}
                    placeholder="Full name"
                    value={p.name}
                    onChange={(e) => patch(p.id, { name: e.target.value })}
                  />
                  <input
                    aria-label={p.role + " email " + (i + 1)}
                    required
                    type="email"
                    maxLength={160}
                    placeholder="name@example.com"
                    value={p.email}
                    onChange={(e) => patch(p.id, { email: e.target.value })}
                  />
                  {p.role === "reviewer" && (
                    <>
                      <small>
                        Can read all originals. No approval required.
                      </small>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={!!p.receive}
                          onChange={(e) =>
                            patch(p.id, { receive: e.target.checked })
                          }
                        />
                        Receive completed files
                      </label>
                    </>
                  )}
                  {p.role === "receiver" && <small>Completed files only</small>}
                </div>
              ))}
              <div className="chips">
                {roles.map((role) => (
                  <button
                    key={role}
                    type="button"
                    disabled={people.length >= 20}
                    onClick={() => {
                      const id = crypto.randomUUID();
                      update([...people, { role, name: "", email: "", id }]);
                      if (role === "signer") assign(id);
                    }}
                  >
                    + {role}
                  </button>
                ))}
              </div>
              <hr />
              <h3>
                <PenLine /> Fields · {positions.length} positions
              </h3>
              <label>
                Assign to
                <select
                  value={recipientId}
                  onChange={(e) => assign(e.target.value)}
                >
                  {signers.map((p, i) => (
                    <option key={p.id} value={p.id}>
                      {p.name || "Signer " + (i + 1)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Field type
                <select
                  value={kind}
                  onChange={(e) => choose(e.target.value as Kind)}
                >
                  {kinds.map((k) => (
                    <option key={k} value={k}>
                      {labels[k]}
                    </option>
                  ))}
                </select>
              </label>
              {kind === "text" && (
                <label>
                  Label
                  <input
                    placeholder="e.g. Job title"
                    maxLength={60}
                    value={label}
                    onChange={(e) => caption(e.target.value)}
                  />
                </label>
              )}
              <label>
                Repeat in this PDF
                <select value={repeat} onChange={(e) => mode(e.target.value)}>
                  <option value="one">Current page only</option>
                  <option value="all">Every page</option>
                  <option value="selected">Selected pages</option>
                </select>
              </label>
              {repeat === "selected" && (
                <input
                  aria-label="Page numbers"
                  value={range}
                  onChange={(e) => pages(e.target.value)}
                  placeholder="1, 3, 5"
                />
              )}
              <p>
                Click the PDF to place a required field. Drag to move it. Each
                signer needs a signature or initials.
              </p>
              <div className="chips">
                {Array.from(
                  new Set(
                    positions.map((f) => (f.fileIndex ?? 0) + ":" + f.page),
                  ),
                ).map((key) => {
                  const [index, page] = key.split(":").map(Number);
                  return (
                    <button
                      type="button"
                      key={key}
                      onClick={() => {
                        setFile(index);
                        setPage(page);
                      }}
                    >
                      PDF {index + 1} · p{page}
                    </button>
                  );
                })}
              </div>
              <hr />
              <label className="check">
                <input
                  type="checkbox"
                  checked={send}
                  disabled={!emailReady}
                  onChange={(e) => byEmail(e.target.checked)}
                />
                Email invitations and final copies
              </label>
              <small>
                {send
                  ? "Signers and reviewers get invitations. Signers, receivers and opted-in reviewers get final links."
                  : "Share each personal link manually, including final links for receivers."}
              </small>
              <button className="primary wide" disabled={busy}>
                {busy ? <Spinner /> : send ? <Send /> : <Link2 />}
                {send ? "Send invitations" : "Create private links"}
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
                    if (
                      confirm("Permanently delete this draft and all its PDFs?")
                    ) {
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
              {complete ? (
                <Summary doc={item} id={id} />
              ) : (
                <h2>{waiting ? "Waiting for signatures" : status(item)}</h2>
              )}
              {waiting && (
                <>
                  <p>
                    Links expire {time(item.expires!)}. Share each link only
                    with the person named.
                  </p>
                  <button className="text" onClick={() => run(reload)}>
                    Refresh status
                  </button>
                </>
              )}
              {initial.map((p) => (
                <div className="party" key={p.id}>
                  <strong>{p.name}</strong> · {p.role}
                  <small>{p.email}</small>
                  <small>
                    {p.signedAt
                      ? "Signed " + time(p.signedAt)
                      : p.role === "receiver" && !complete
                        ? "Waiting for completion"
                        : p.viewedAt
                          ? "Opened"
                          : p.sentAt
                            ? "Invitation sent"
                            : ""}
                    {p.copyAt ? " · Final copy sent" : ""}
                  </small>
                  {urls[p.id] && (
                    <div className="chips">
                      <button
                        onClick={() =>
                          run(async () => {
                            await navigator.clipboard.writeText(urls[p.id]);
                            notify("Private link copied for " + p.name);
                          })
                        }
                      >
                        <Copy />
                        Copy link
                      </button>
                      {emailReady && (complete ? !p.copyAt : !p.signedAt) && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              if (
                                !confirm(
                                  "Send a private link to " + p.email + "?",
                                )
                              )
                                return;
                              await request("send", {
                                id,
                                recipientId: item.participants
                                  ? p.id
                                  : undefined,
                              });
                              await reload();
                              notify("Email submitted");
                            })
                          }
                        >
                          <Mail />
                          {complete
                            ? "Email final copy"
                            : p.sentAt
                              ? "Remind"
                              : "Email"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {waiting && (
                <button
                  className="danger wide"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      if (confirm("Revoke all links permanently?")) {
                        await request("cancel", { id });
                        await reload();
                      }
                    })
                  }
                >
                  Revoke all links
                </button>
              )}
              <button className="outline wide" onClick={download}>
                <Download />
                Download current original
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
