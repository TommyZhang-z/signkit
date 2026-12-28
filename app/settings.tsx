"use client";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  CircleCheck,
  Download,
  HardDrive,
  KeyRound,
  Settings2,
  Users,
} from "lucide-react";
import { err, saveFile, Spinner } from "./common";

export type Usage = {
  used: number;
  reserved: number;
  quota: number | null;
  days: number;
  setup: boolean;
};
type Member = Pick<Usage, "used" | "reserved" | "quota"> & {
  tenant: string;
  name: string;
  disabled: boolean;
};
type Key = { id: string; label: string; suffix: string; created: number };
const MiB = 1048576;
export function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < MiB) return (bytes / 1024).toFixed(1) + " KiB";
  return (
    (bytes / MiB).toLocaleString("en-US", { maximumFractionDigits: 2 }) + " MiB"
  );
}
async function admin(op: string, data: object = {}) {
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, op }),
  });
  if (!res.ok)
    throw new Error((await res.json()).error || "Unable to save settings.");
  if (op === "create" || op === "issue") {
    const file = await res.blob();
    saveFile(
      file,
      res.headers.get("content-disposition")?.split('"')[1] ||
        "signkit-access.txt",
    );
    return res.headers.get("x-signkit-account");
  }
  return res.json();
}
function Limit({ quota }: { quota: number | null }) {
  const [unlimited, toggle] = useState(quota === null);
  return (
    <div className="limit">
      <label>
        Storage limit (MiB)
        <input
          name="limit"
          type="number"
          step="1"
          min="0"
          max="100000000"
          disabled={unlimited}
          defaultValue={quota === null ? 100 : quota / MiB}
          required
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={unlimited}
          onChange={(e) => toggle(e.target.checked)}
        />
        Unlimited
      </label>
    </div>
  );
}
const limit = (data: FormData) =>
  data.has("limit") ? Number(data.get("limit")) * MiB : null;
function Meter({ account: a }: { account: Member }) {
  const total = a.used + a.reserved;
  return (
    <div className="meter">
      <span>
        {size(a.used)} stored · {size(a.reserved)} reserved
      </span>
      <progress
        max={a.quota || Math.max(1, total)}
        value={a.quota === null ? 0 : Math.min(total, a.quota || 1)}
      />
      <small>
        {a.quota === null
          ? "Unlimited"
          : size(Math.max(0, a.quota - total)) + " free of " + size(a.quota)}
      </small>
    </div>
  );
}
export function Settings({
  usage,
  emailReady,
  origin,
  refresh,
  wizard = false,
}: {
  usage: Usage;
  emailReady: boolean;
  origin: string;
  refresh: () => Promise<void>;
  wizard?: boolean;
}) {
  const [reset, resetForm] = useState(0);
  const [members, setMembers] = useState<Member[]>([]),
    [more, setMore] = useState(false),
    [selected, pick] = useState(""),
    [keys, setKeys] = useState<Key[]>([]),
    [busy, setBusy] = useState(false),
    [error, warn] = useState(""),
    [notice, say] = useState(""),
    [step, next] = useState(1);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    warn("");
    say("");
    try {
      await fn();
    } catch (e) {
      warn(err(e));
    } finally {
      setBusy(false);
    }
  }
  async function load(after?: string) {
    const page = await admin("members", { after });
    setMembers((old) => (after ? [...old, ...page.items] : page.items));
    setMore(page.more);
  }
  useEffect(() => {
    if (!wizard) load().catch((e) => warn(err(e)));
  }, [wizard]);
  async function select(tenant: string) {
    const items = await admin("keys", { target: tenant });
    setKeys(items);
    pick(tenant);
  }
  const feedback = (
    <>
      {busy && <Spinner />}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="saved">
          <Check />
          {notice}
        </p>
      )}
    </>
  );
  const downloaded =
    "Key exported. Keep the TXT private. You can revoke this key, but cannot download it again.";
  const retention = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const days = Number(new FormData(e.currentTarget).get("days"));
        run(async () => {
          await admin("configure", { days });
          await refresh();
          say("Retention saved.");
        });
      }}
    >
      <h2>File retention</h2>
      <p>
        The timer starts when a PDF is created and restarts when signed. Changes
        apply to future uploads and signatures. Existing deadlines stay in
        place.
      </p>
      <label>
        Days before automatic deletion
        <input
          type="number"
          min="1"
          max="3650"
          name="days"
          required
          defaultValue={usage.days}
        />
      </label>
      <small>
        Originals, signatures and activity are permanently deleted. Export
        copies before the deadline.
      </small>
      <button className="primary" disabled={busy}>
        {wizard ? "Open workspace" : "Save retention"}
        <ArrowRight />
      </button>
    </form>
  );
  if (wizard)
    return (
      <article className="settings welcome-setup">
        <small>SETUP · {step} OF 3</small>
        {step === 1 ? (
          <>
            <h2>Check your deployment</h2>
            <p>
              <CircleCheck /> Workspace connected to Convex
            </p>
            <code>{origin}</code>
            <p>
              {emailReady
                ? "Resend is configured."
                : "Email is optional. You can share signing links now and configure Resend later."}
            </p>
            <button className="primary" onClick={() => next(2)}>
              Set up agent access <ArrowRight />
            </button>
          </>
        ) : step === 2 ? (
          <>
            <h2>Connect your own agent</h2>
            <p>
              Optionally download a private key for your own documents. Create
              separate accounts in Settings for other people.
            </p>
            <div className="settings-row">
              <button
                className="outline"
                disabled={busy || !!notice}
                onClick={() =>
                  run(async () => {
                    await admin("issue", { target: "owner", label: "Setup" });
                    say(downloaded);
                  })
                }
              >
                <Download />
                Download my Agent key
              </button>
              <button
                className="primary"
                onClick={() => {
                  say("");
                  next(3);
                }}
              >
                Continue
                <ArrowRight />
              </button>
            </div>
          </>
        ) : (
          retention
        )}
        {feedback}
      </article>
    );
  return (
    <div className="settings">
      {feedback}
      <div className="integrations">
        <article>
          <Users />
          <h2>New agent account</h2>
          <p>
            Each account has its own documents and storage limit. All keys in
            the account share that limit.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              run(async () => {
                await admin("create", {
                  name: data.get("name"),
                  quota: limit(data),
                });
                form.reset();
                resetForm((n) => n + 1);
                say(downloaded);
                await load();
              });
            }}
          >
            <label>
              Account name
              <input
                required
                maxLength={100}
                name="name"
                placeholder="Team or person"
              />
            </label>
            <Limit key={reset} quota={100 * MiB} />
            <button className="primary" disabled={busy}>
              <Download />
              Create &amp; download TXT
            </button>
          </form>
        </article>
        <article>
          <Settings2 />
          {retention}
        </article>
      </div>
      <article>
        <HardDrive />
        <h2>Accounts &amp; storage</h2>
        <p>
          Pending requests reserve 1 MiB each. Signing replaces the reservation
          with the actual PDF update. Unused uploads expire after 15 minutes.
        </p>
        {members.map((a) => (
          <div className="account" key={a.tenant}>
            <button
              className="account-head"
              disabled={busy}
              aria-expanded={selected === a.tenant}
              onClick={() =>
                run(async () =>
                  selected === a.tenant ? pick("") : select(a.tenant),
                )
              }
            >
              <span>
                {a.name}
                <small>
                  {a.tenant === "owner"
                    ? "Administrator"
                    : a.disabled
                      ? "Suspended"
                      : "Agent account"}
                </small>
              </span>
              <Meter account={a} />
              <span>
                <KeyRound /> {selected === a.tenant ? "Close" : "Manage"}
              </span>
            </button>
            {selected === a.tenant && (
              <div className="account-controls">
                <form
                  className="settings-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const data = new FormData(e.currentTarget);
                    const quota = limit(data),
                      disabled = data.has("disabled");
                    run(async () => {
                      await admin("update", {
                        target: a.tenant,
                        quota,
                        disabled,
                      });
                      setMembers((old) =>
                        old.map((m) =>
                          m.tenant === a.tenant ? { ...m, disabled, quota } : m,
                        ),
                      );
                      await refresh();
                      say("Account updated.");
                    });
                  }}
                >
                  <Limit quota={a.quota} />
                  {a.tenant !== "owner" && (
                    <label className="check">
                      <input
                        name="disabled"
                        type="checkbox"
                        defaultChecked={a.disabled}
                      />
                      Suspend access
                    </label>
                  )}
                  <button className="outline" disabled={busy}>
                    Save changes
                  </button>
                </form>
                {keys.map((k) => (
                  <div key={k.id} className="key-row">
                    <span>
                      {k.label} · sk_…{k.suffix}{" "}
                      <small>
                        Created {new Date(k.created).toLocaleDateString()}
                      </small>
                    </span>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (confirm("Revoke this key immediately?"))
                          run(async () => {
                            await admin("revoke", {
                              target: a.tenant,
                              id: k.id,
                            });
                            await select(a.tenant);
                            say("Key revoked.");
                          });
                      }}
                    >
                      Revoke
                    </button>
                  </div>
                ))}
                <form
                  className="settings-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const label = new FormData(form).get("label");
                    run(async () => {
                      await admin("issue", { target: a.tenant, label });
                      form.reset();
                      say(downloaded);
                      await select(a.tenant);
                    });
                  }}
                >
                  <label>
                    New key label
                    <input
                      name="label"
                      maxLength={100}
                      placeholder="Agent name"
                      required
                    />
                  </label>
                  <button className="outline" disabled={busy || a.disabled}>
                    <Download />
                    Download new key
                  </button>
                </form>
              </div>
            )}
          </div>
        ))}
        {more && (
          <button
            className="outline"
            disabled={busy}
            onClick={() => run(() => load(members.at(-1)?.tenant))}
          >
            More accounts
          </button>
        )}
      </article>
    </div>
  );
}
