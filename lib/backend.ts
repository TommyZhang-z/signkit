import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { z } from "zod";
import { createHmac, timingSafeEqual } from "node:crypto";
import { hash, inspect, Problem, stamp } from "./pdf";
import { MAX } from "./model";
import { cookies } from "next/headers";
const docs = api.documents;
export function env(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Missing " + name);
  return value;
}
const client = () => new ConvexHttpClient(env("NEXT_PUBLIC_CONVEX_URL"));
const auth = () => ({ key: env("SIGNKIT_SERVICE_KEY") });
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
const clean = z
  .string()
  .trim()
  .max(160)
  .regex(/^[^\r\n\x00-\x1f]*$/);
export const titleSchema = clean.min(1);
export const fieldsSchema = z
  .array(
    z
      .object({
        page: z.number().int().min(1).max(200),
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
        w: z.number().min(0.05).max(1),
        h: z.number().min(0.015).max(1),
      })
      .refine((f) => f.x + f.w <= 1.00001 && f.y + f.h <= 1.00001),
  )
  .max(40);
export const detailsSchema = z.object({
  title: titleSchema,
  name: clean,
  email: clean,
  fields: fieldsSchema,
});
export const recipientSchema = detailsSchema.extend({
  name: clean.min(1),
  email: z.email().max(160),
  fields: fieldsSchema.min(1),
});
type RecordDoc = Doc<"documents">;
const byId = (id: string) => ({
  ...auth(),
  id: idSchema.parse(id) as Id<"documents">,
});
export function summary(d: RecordDoc) {
  const { original, signed, mailId, ...item } = d;
  return item;
}
export async function list() {
  return (await client().query(docs.list, auth())).map(summary);
}
export async function get(id: string) {
  const d = await client().query(docs.get, byId(id));
  if (!d) throw new Problem("Document unavailable.");
  return d;
}
export async function uploadUrl() {
  return client().mutation(docs.upload, auth());
}
async function store(bytes: Buffer) {
  const res = await fetch(await uploadUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/pdf" },
    body: new Uint8Array(bytes),
  });
  if (!res.ok) throw new Problem("File storage failed. Try again.");
  return (await res.json()).storageId as Id<"_storage">;
}
async function retrieve(id: Id<"_storage">) {
  const url = await client().query(docs.file, { ...auth(), id });
  if (!url) throw new Problem("File unavailable or too large.");
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Problem("Unable to load PDF.");
  return res;
}
export async function fileResponse(d: RecordDoc, original = false) {
  const res = await retrieve((!original && d.signed) || d.original);
  return new Response(res.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="SignKit.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}
export async function create(title: string, source: string | Buffer) {
  const bytes =
    typeof source === "string"
      ? Buffer.from(
          await (
            await retrieve(idSchema.parse(source) as Id<"_storage">)
          ).arrayBuffer(),
        )
      : source;
  if (bytes.length > MAX) throw new Problem("The PDF exceeds 20 MB.");
  const pages = (await inspect(bytes)).getPageCount();
  const original =
    typeof source === "string"
      ? (source as Id<"_storage">)
      : await store(bytes);
  return client().mutation(docs.create, {
    ...auth(),
    title: titleSchema.parse(title),
    name: "",
    email: "",
    fields: [],
    original,
    originalHash: hash(bytes),
    pages,
  });
}
export async function prepare(
  id: string,
  details: unknown,
  activate: boolean,
  version: number,
) {
  const data = (activate ? recipientSchema : detailsSchema).parse(details);
  const d = await get(id);
  if (data.fields.some((f) => f.page > d.pages))
    throw new Problem("A signature field is outside the document.");
  await client().mutation(docs.prepare, {
    ...byId(id),
    ...data,
    activate,
    version,
  });
  return get(id);
}
export async function cancel(id: string) {
  await client().mutation(docs.cancel, byId(id));
}
function token(d: RecordDoc) {
  return d._id + "." + mac("sign/" + d._id + "/" + d.originalHash);
}
export function link(d: RecordDoc) {
  if (d.state !== "pending" || !d.expires || d.expires <= Date.now())
    throw new Problem("This invitation is no longer active.");
  return env("APP_URL") + "/sign#" + token(d);
}
export async function recipient(value: string) {
  const d = await get(value.split(".")[0]);
  if (
    !matches(token(d), value) ||
    !d.expires ||
    d.expires <= Date.now() ||
    !["pending", "completed"].includes(d.state)
  )
    throw new Problem("This link is invalid, expired or revoked.");
  return d;
}
export async function view(d: RecordDoc) {
  const { title, name, email, pages, fields, state, expires } = d;
  if (!d.viewed && state === "pending")
    await client().mutation(docs.opened, byId(d._id));
  return { title, name, email, pages, fields, state, expires };
}
export async function sign(d: RecordDoc, input: unknown) {
  if (d.state !== "pending")
    throw new Problem("This document is already signed.");
  const { signature, method } = z
    .object({
      consent: z.literal(true),
      method: z.enum(["drawn", "typed"]),
      signature: z
        .string()
        .min(32)
        .max(700000)
        .regex(/^[\w+/=]+$/),
    })
    .parse(input);
  const bytes = Buffer.from(await (await retrieve(d.original)).arrayBuffer());
  if (hash(bytes) !== d.originalHash)
    throw new Problem("The original file has changed.");
  const output = await stamp(bytes, d.fields, signature);
  if (output.length > MAX + 1024 * 1024)
    throw new Problem("The signed file is too large.");
  const signed = await store(output);
  const ok = await client().mutation(docs.finish, {
    ...byId(d._id),
    signed,
    signedHash: hash(output),
    method,
  });
  if (!ok) throw new Problem("This link is no longer active.");
}
export async function mail(d: RecordDoc) {
  const url = link(d);
  const ok = await client().action(api.mail.invite, { ...byId(d._id), url });
  if (!ok)
    throw new Problem(
      "Email was not sent. Check Resend settings or copy the private signing link.",
    );
}
export function message(e: unknown) {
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
