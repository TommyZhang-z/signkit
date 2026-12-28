import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { z } from "zod";
import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { hash, inspect, Problem, stamp, incremental, reconstruct } from "./pdf";
import { zipSync } from "fflate";
import { auditPdf } from "./audit";
import { MAX } from "./model";
import { cookies } from "next/headers";
const docs = api.documents;
import { setting as env } from "./instance.mjs";
export { env };
export const client = () =>
  new ConvexHttpClient(
    process.env.CONVEX_INTERNAL_URL ||
      process.env.NEXT_PUBLIC_CONVEX_URL ||
      env("NEXT_PUBLIC_CONVEX_URL"),
    { skipConvexDeploymentUrlCheck: !!process.env.CONVEX_INTERNAL_URL },
  );
export const auth = () => ({ key: env("SIGNKIT_SERVICE_KEY") });
const mac = (s: string) =>
  createHmac("sha256", env("SIGNKIT_SIGNING_KEY"))
    .update(s)
    .digest("base64url");
export const matches = (a: string, b: string) =>
  !!a &&
  !!b &&
  timingSafeEqual(
    Buffer.from(hash(Buffer.from(a))),
    Buffer.from(hash(Buffer.from(b))),
  );
export const cookieName = "signkit_session";
export const session = (exp: number) =>
  exp + "." + mac("owner/" + exp + "/" + env("SIGNKIT_OWNER_KEY"));
export async function loggedIn() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return false;
  const exp = Number(token.split(".")[0]);
  return exp > Date.now() && matches(token, session(exp));
}
export const emailReady = () => client().query(api.mail.ready, auth());
export const idSchema = z.string().regex(/^[a-z0-9]{16,64}$/);
import { normalize, titleSchema } from "./prepare";
export {
  titleSchema,
  recipientSchema,
  fieldsSchema,
  detailsSchema,
} from "./prepare";
import { partyToken } from "./party-token";
import { canView, type Person } from "./parties";
type RecordDoc = Doc<"documents">;
const digest = (value: string) => hash(Buffer.from(value));
export async function agent(req: Request) {
  const header = req.headers.get("authorization") ?? "";
  if (matches(header, "Bearer " + env("SIGNKIT_MCP_KEY"))) return "owner";
  if (!/^Bearer sk_[a-f0-9]{64}$/.test(header)) return null;
  return client().query(api.accounts.resolve, {
    ...auth(),
    digest: digest(header.slice(7)),
  });
}
export const usage = (tenant: string) =>
  client().query(api.accounts.usage, { ...auth(), tenant, now: Date.now() });
const byId = (tenant: string, id: string) => ({
  tenant,
  ...auth(),
  id: idSchema.parse(id) as Id<"documents">,
});
export function summary(d: RecordDoc) {
  const {
    original,
    signed,
    attachments,
    layers,
    partialHash,
    mailId,
    tenant,
    lastEmail,
    protectedUntil,
    ...item
  } = d;
  return item;
}
export async function list(tenant: string) {
  return (
    await client().query(docs.list, { ...auth(), tenant, now: Date.now() })
  ).map(summary);
}
export async function get(tenant: string, id: string) {
  const d = await client().query(docs.get, {
    ...byId(tenant, id),
    now: Date.now(),
  });
  if (!d) throw new Problem("Document unavailable.");
  return d;
}
export async function uploadUrl(tenant: string) {
  const ticket = randomBytes(32).toString("hex");
  await client().mutation(api.uploads.ticket, {
    ...auth(),
    tenant,
    token: digest(ticket),
  });
  return ticketURL(ticket);
}
export async function createSession(tenant: string, parent: string, count = 1) {
  const extra = Array.from({ length: count - 1 }, () =>
    randomBytes(32).toString("hex"),
  );
  const ticket = randomBytes(32).toString("hex");
  const session = await client().mutation(api.uploads.ticket, {
    ...auth(),
    tenant,
    token: digest(ticket),
    browser: !!parent,
    parent,
    additional: extra.map(digest),
  });
  if (!session) throw new Problem("Could not start browser upload.");
  return {
    ...session,
    status: "waiting",
    expectedFiles: count,
    expiresInMinutes: 15,
    url: env("APP_URL") + "/upload#" + [ticket, ...extra].join("."),
  };
}
export async function sessionStatus(
  tenant: string,
  parent: string,
  id: string,
  cancel = false,
) {
  const args = {
    ...auth(),
    tenant,
    parent,
    sessionId: idSchema.parse(id) as Id<"uploadSessions">,
  };
  const result = cancel
    ? await client().mutation(api.uploads.cancelSession, args)
    : await client().query(api.uploads.status, { ...args, now: Date.now() });
  if (!result) throw new Problem("Upload session unavailable.");
  return result;
}
export function uploadEndpoint() {
  return process.env.CONVEX_INTERNAL_URL
    ? env("APP_URL") + "/api/upload"
    : (process.env.NEXT_PUBLIC_CONVEX_SITE_URL ||
        (
          process.env.NEXT_PUBLIC_CONVEX_URL || env("NEXT_PUBLIC_CONVEX_URL")
        ).replace(".convex.cloud", ".convex.site")) + "/upload";
}
export function ticketURL(ticket: string) {
  return uploadEndpoint() + "?ticket=" + ticket;
}
export async function browserTicket(ticket: string) {
  const data = await client().query(api.uploads.browser, {
    ...auth(),
    token: digest(
      z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .parse(ticket),
    ),
    now: Date.now(),
  });
  if (!data)
    throw new Problem(
      "Upload link expired or already used. Ask your agent for a new link.",
    );
  return data;
}
export function principal(req: Request) {
  const key = req.headers.get("authorization")?.slice(7) ?? "";
  return matches(key, env("SIGNKIT_MCP_KEY")) ? "owner" : digest(key);
}
async function retrieve(
  tenant: string,
  id: Id<"_storage">,
  document?: Id<"documents">,
) {
  const url = await client().query(docs.file, {
    ...auth(),
    tenant,
    id,
    document,
    now: Date.now(),
  });
  if (!url) throw new Problem("File unavailable or too large.");
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Problem("Unable to load PDF.");
  return res;
}
export function sources(d: RecordDoc) {
  return (
    d.sources ?? [
      {
        name: d.title + ".pdf",
        pages: d.pages,
        hash: d.originalHash,
        signedHash: d.signedHash,
        bytes: d.bytes ?? 0,
      },
    ]
  );
}
const indexSchema = z.number().int().min(0).max(4);
export async function previewSource(
  tenant: string,
  id: string,
  fileIndex: number,
  page: number,
) {
  const d = await get(tenant, id);
  const f = [d, ...(d.attachments ?? [])][indexSchema.parse(fileIndex)];
  if (!f || page < 1 || page > f.pages)
    throw new Problem(
      "Choose a valid fileIndex (from 0) and page (from 1) using get_document.",
    );
  const bytes = Buffer.from(
    await (await retrieve(tenant, f.original, d._id)).arrayBuffer(),
  );
  if (hash(bytes) !== f.originalHash)
    throw new Problem("The original file has changed.");
  return { bytes, pages: f.pages, version: d.updated };
}
async function fullBytes(d: RecordDoc, index: number) {
  const file = [d, ...(d.attachments ?? [])][indexSchema.parse(index)];
  if (!file) throw new Problem("Unknown PDF.");
  const load = async (id: Id<"_storage">) =>
    Buffer.from(
      await (await retrieve(d.tenant ?? "owner", id, d._id)).arrayBuffer(),
    );
  if (index === 0 && d.signed && !d.delta) {
    const bytes = await load(d.signed);
    if (hash(bytes) !== d.signedHash)
      throw new Problem("Signed PDF integrity check failed.");
    return bytes;
  }
  const original = await load(file.original);
  if (hash(original) !== file.originalHash)
    throw new Problem("The original file has changed.");
  const files = [
    ...(file.layers ?? []),
    ...(index === 0 && d.signed ? [d.signed] : []),
  ];
  const chunks = await Promise.all(files.map(load));
  return reconstruct(
    original,
    Buffer.concat(chunks),
    file.signedHash ?? file.partialHash ?? file.originalHash,
  );
}
function response(body: BodyInit | null, zip = false) {
  return new Response(body, {
    headers: {
      ...(body instanceof Uint8Array ? { "X-SignKit-SHA256": hash(body) } : {}),
      "Content-Type": zip ? "application/zip" : "application/pdf",
      "Content-Disposition":
        'attachment; filename="SignKit.' + (zip ? "zip" : "pdf") + '"',
      "Cache-Control": "private, no-store",
    },
  });
}
export async function fileResponse(d: RecordDoc, original = false, index = 0) {
  const f = [d, ...(d.attachments ?? [])][indexSchema.parse(index)];
  if (!f) throw new Problem("Unknown PDF.");
  return response(
    !original && d.state === "completed"
      ? new Uint8Array(await fullBytes(d, index))
      : (await retrieve(d.tenant ?? "owner", f.original, d._id)).body,
  );
}
export async function download(d: RecordDoc, opts: unknown, owner = false) {
  if (d.state !== "completed") throw new Problem("Waiting for signatures.");
  const { indices, fileIndex, audit } = z
    .object({
      indices: z.array(indexSchema).max(5).optional(),
      fileIndex: indexSchema.optional(),
      audit: z.boolean().optional(),
    })
    .parse(opts);
  const list = sources(d);
  const selected = [
    ...new Set(
      indices ??
        (fileIndex === undefined ? list.map((_, i) => i) : [fileIndex]),
    ),
  ].sort((a, b) => a - b);
  const items: Record<string, Uint8Array> = {};
  for (const i of selected) {
    if (!list[i]) throw new Problem("Unknown PDF.");
    const name = list[i].name
      .replace(/[^\p{L}\p{N}._ -]/gu, "_")
      .replace(/\.pdf$/i, "");
    items[i + 1 + " - " + name + ".pdf"] = new Uint8Array(
      await fullBytes(d, i),
    );
  }
  if (audit)
    items["SignKit audit log.pdf"] = new Uint8Array(
      await auditPdf(d, list, owner),
    );
  const entries = Object.values(items);
  if (!entries.length) throw new Problem("Choose at least one file.");
  return entries.length === 1
    ? response(new Uint8Array(entries[0]))
    : response(new Uint8Array(zipSync(items, { level: 0 })), true);
}
export const filesSchema = z
  .array(z.object({ name: titleSchema, storageId: idSchema }))
  .min(1)
  .max(5);
export async function create(tenant: string, title: string, source: string) {
  return createMany(tenant, title, [
    {
      storageId: source,
      name: title.replace(/\.pdf$/i, "").slice(0, 156) + ".pdf",
    },
  ]);
}
export async function createMany(
  tenant: string,
  title: string,
  input: unknown,
) {
  const files = filesSchema.parse(input);
  if (new Set(files.map((f) => f.storageId)).size !== files.length)
    throw new Problem("Upload each file once.");
  const sources = [],
    parts = [];
  let total = 0;
  for (const { storageId, name } of files) {
    const original = storageId as Id<"_storage">;
    const bytes = Buffer.from(
      await (await retrieve(tenant, original)).arrayBuffer(),
    );
    total += bytes.length;
    if (total > MAX) throw new Problem("Use at most 20 MB per envelope.");
    const pages = (await inspect(bytes)).getPageCount();
    await incremental(bytes);
    const originalHash = hash(bytes);
    sources.push({ name, hash: originalHash, bytes: bytes.length, pages });
    parts.push({ original, originalHash, pages });
  }
  return client().mutation(docs.create, {
    tenant,
    ...auth(),
    title: titleSchema.parse(title),
    name: "",
    email: "",
    fields: [],
    ...parts[0],
    attachments: parts.slice(1),
    sources,
  });
}
export async function prepare(
  tenant: string,
  id: string,
  details: unknown,
  activate: boolean,
  version: number,
  autoMail = false,
) {
  const d = await get(tenant, id);
  const data = normalize(
    details,
    [d, ...(d.attachments ?? [])].map((f) => f.pages),
    activate,
  );
  // Keep old invitation URLs valid. New single-signer requests use the same completion workflow.
  if (activate && !data.participants && d.sources) {
    data.participants = [
      { id: "s1", name: data.name, email: data.email, role: "signer" },
    ];
    data.fields = data.fields.map((f) => ({ ...f, recipientId: "s1" }));
  }
  await client().mutation(docs.prepare, {
    ...byId(tenant, id),
    ...data,
    activate,
    autoMail: activate && autoMail,
    version,
  });
  return get(tenant, id);
}
export async function cancel(tenant: string, id: string) {
  await client().mutation(docs.cancel, byId(tenant, id));
}
function token(d: RecordDoc) {
  return d._id + "." + mac("sign/" + d._id + "/" + d.originalHash);
}
function openState(d: RecordDoc) {
  return d.state === "completed"
    ? !!d.participants && !!d.deleteAt && d.deleteAt > Date.now()
    : d.state === "pending" && !!d.expires && d.expires > Date.now();
}
export async function links(d: RecordDoc, party?: string) {
  if (!openState(d)) throw new Problem("This invitation is no longer active.");
  const base = env("APP_URL") + "/sign#";
  if (!d.participants) return { url: base + token(d), expires: d.expires };
  const complete = d.state === "completed";
  const entries = await Promise.all(
    d.participants
      .filter((p) => (!party || p.id === party) && canView(p, complete))
      .map(async (p) => ({
        recipientId: p.id,
        role: p.role,
        name: p.name,
        url:
          base +
          (await partyToken(
            env("SIGNKIT_SERVICE_KEY"),
            d._id,
            d.originalHash,
            p.id,
          )),
      })),
  );
  if (!entries.length)
    throw new Problem("No active link for this participant.");
  return {
    links: entries,
    ...(entries.length === 1 ? { url: entries[0].url } : {}),
    expires: complete ? d.deleteAt : d.expires,
  };
}
type Invitation = { doc: RecordDoc; person?: Person };
export async function recipient(value: string): Promise<Invitation> {
  const [id, party] = z.string().max(240).parse(value).split(".");
  const doc = await client().query(docs.recipient, {
    ...auth(),
    id: idSchema.parse(id) as Id<"documents">,
    now: Date.now(),
  });
  const invalid = new Problem("This link is invalid, expired or revoked.");
  if (!doc) throw invalid;
  if (!doc.participants) {
    if (
      !matches(token(doc), value) ||
      !doc.expires ||
      doc.expires <= Date.now() ||
      !["pending", "completed"].includes(doc.state)
    )
      throw invalid;
    return { doc };
  }
  const person = doc.participants.find((p) => p.id === party);
  if (
    !person ||
    !openState(doc) ||
    (doc.state !== "completed" && !canView(person, false)) ||
    !matches(
      await partyToken(
        env("SIGNKIT_SERVICE_KEY"),
        doc._id,
        doc.originalHash,
        party,
      ),
      value,
    )
  )
    throw invalid;
  return { doc, person };
}
const assigned = ({ doc, person }: Invitation) =>
  person ? doc.fields.filter((f) => f.recipientId === person.id) : doc.fields;
export async function view(invite: Invitation) {
  const { doc: d, person: p } = invite;
  if (d.state === "completed" || !(p ? p.viewedAt : d.viewed))
    await client().mutation(docs.opened, {
      ...byId(d.tenant ?? "owner", d._id),
      party: p?.id,
    });
  return {
    sources: d.sources,
    deleteAt: d.deleteAt,
    canDownload: !p || canView(p, d.state === "completed"),
    signers: d.participants
      ?.filter((p) => p.role === "signer")
      .map(({ name, signedAt }) => ({ name, signedAt })) ?? [
      {
        name: d.name,
        signedAt:
          d.state === "completed"
            ? d.audit.find((e) => e.event.includes("Signed"))?.at
            : undefined,
      },
    ],
    title: d.title,
    name: p?.name ?? d.name,
    email: p?.email ?? d.email,
    pages: d.pages,
    fields: assigned(invite),
    state: d.state,
    expires: d.expires,
    role: p?.role ?? "signer",
    signedAt: p?.signedAt,
    receive: p?.receive,
  };
}
export async function sign(invite: Invitation, input: unknown) {
  const { person } = invite;
  let d = invite.doc;
  if (
    d.state !== "pending" ||
    (person && (person.role !== "signer" || person.signedAt))
  )
    throw new Problem("This participant cannot sign.");
  const fields = assigned(invite);
  const data = z
    .object({
      consent: z.literal(true),
      method: z.enum(["drawn", "typed"]),
      signature: z
        .string()
        .max(700000)
        .regex(/^[\w+/=]*$/)
        .default(""),
      values: z
        .array(
          z
            .string()
            .trim()
            .max(160)
            .regex(/^[^\x00-\x1f]*$/),
        )
        .max(200)
        .default([]),
    })
    .parse(input);
  for (const [i, f] of fields.entries()) {
    const value = data.values[i];
    if (!f.type || f.type === "signature") {
      if (!data.signature) throw new Problem("Add your signature.");
    } else if (
      !value ||
      (f.type === "initials" && value.length > 12) ||
      (f.type === "date" && !z.iso.date().safeParse(value).success)
    )
      throw new Problem("Complete each required field.");
  }
  const tenant = d.tenant ?? "owner";
  for (let attempt = 0; attempt < 5; attempt++) {
    const deltas = [];
    let size = 0;
    for (const fileIndex of new Set(fields.map((f) => f.fileIndex ?? 0))) {
      const bytes = await fullBytes(d, fileIndex);
      const selected = fields.flatMap((f, i) =>
        (f.fileIndex ?? 0) === fileIndex
          ? [{ field: f, value: data.values[i] }]
          : [],
      );
      const output = await stamp(
        bytes,
        selected.map((s) => s.field),
        data.signature,
        selected.map((s) => s.value),
      );
      const delta = new Uint8Array(output.subarray(bytes.length)).buffer;
      size += delta.byteLength;
      if (size > 1048576)
        throw new Problem(
          "Signature updates exceed 1 MB. Try a simpler signature.",
        );
      deltas.push({ fileIndex, delta, hash: hash(output) });
    }
    const ok = await client().mutation(docs.finish, {
      ...byId(tenant, d._id),
      revision: d.participants?.filter((p) => p.signedAt).length ?? 0,
      previous: d.partialHash ?? d.originalHash,
      party: person?.id,
      deltas,
      method: data.signature ? data.method : "initials",
    });
    if (ok === "retry") {
      d = await get(tenant, d._id);
      continue;
    }
    if (ok === "full")
      throw new Problem(
        "Storage full. Ask the sender to free space and retry.",
      );
    if (!ok) throw new Problem("This link is no longer active.");
    return { ok: true, completed: ok === true };
  }
  throw new Problem("The document changed. Please retry.");
}
export async function mail(d: RecordDoc, party?: string) {
  if (d.participants) {
    const copy = d.state === "completed";
    const people = d.participants.filter(
      (p) =>
        (!party || p.id === party) &&
        canView(p, copy) &&
        (copy ? !p.copyAt : !p.signedAt),
    );
    if (!people.length) throw new Problem("No eligible recipient for email.");
    let failed = 0;
    for (const p of people) {
      const ok = await client()
        .action(api.mail.participant, {
          ...byId(d.tenant ?? "owner", d._id),
          party: p.id,
          copy,
        })
        .catch(() => false);
      if (!ok) failed++;
    }
    if (failed)
      throw new Problem(
        failed + " email(s) not sent. Check Activity before retrying.",
      );
    return;
  }
  const url = (await links(d)).url!;
  const ok = await client().action(api.mail.invite, {
    ...byId(d.tenant ?? "owner", d._id),
    url,
  });
  if (!ok)
    throw new Problem(
      "Email was not sent. Check Resend settings or copy the private signing link.",
    );
}
export function message(e: unknown) {
  if (
    e &&
    typeof e === "object" &&
    "data" in e &&
    typeof e.data === "string" &&
    [
      "Storage quota reached. Free space or ask the operator to increase your limit.",
      "Too many open uploads. Try again in 15 minutes.",
      "Upload unavailable.",
      "Revoke an unused key first.",
    ].includes(e.data)
  )
    return e.data;
  if (e instanceof Problem) return e.message;
  if (e instanceof z.ZodError)
    return "Check the document, recipient, and signature fields.";
  return "Request failed. Refresh and try again.";
}
export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
