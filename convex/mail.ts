import { action, internalAction, query } from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { v } from "convex/values";
import { authorize } from "./access";

function configured() {
  return !!(
    process.env.RESEND_API_KEY?.trim() &&
    process.env.RESEND_FROM?.trim() &&
    process.env.APP_URL?.trim()
  );
}
export const ready = query({
  args: { key: v.string() },
  handler: (_, a) => {
    authorize(a.key);
    return configured();
  },
});
async function send(
  to: string,
  subject: string,
  text: string,
  idempotency: string,
): Promise<string | null> {
  if (!configured()) return null;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotency,
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM,
      to: [to],
      subject,
      text,
    }),
  });
  if (!response.ok) {
    console.error("Resend request failed with status", response.status);
    return null;
  }
  return (await response.json()).id;
}
export const invite = action({
  args: {
    key: v.string(),
    tenant: v.string(),
    id: v.id("documents"),
    url: v.string(),
  },
  handler: async (ctx, { key, tenant, id, url }): Promise<boolean> => {
    authorize(key);
    const doc: Doc<"documents"> | null = await ctx.runMutation(
      internal.documents.reserveMail,
      {
        tenant,
        id,
      },
    );
    if (
      !doc ||
      doc.state !== "pending" ||
      !doc.expires ||
      doc.expires <= Date.now()
    )
      return false;
    const prefix = process.env.APP_URL + "/sign#" + id + ".";
    if (
      !url.startsWith(prefix) ||
      !/^[\w-]{43}$/.test(url.slice(prefix.length))
    )
      return false;
    const text =
      "Hello " +
      doc.name +
      ",\n\nPlease review and sign “" +
      doc.title +
      "” using this private link:\n\n" +
      url +
      "\n\nThis link expires on " +
      new Date(doc.expires).toUTCString() +
      ". Please do not forward it.\n\nSignKit";
    const mailId = await send(
      doc.email,
      "Signature requested: " + doc.title,
      text,
      "invite/" + id + "/" + (doc.mailId || "first"),
    );
    if (!mailId) return false;
    await ctx.runMutation(api.documents.mailed, { key, tenant, id, mailId });
    return true;
  },
});
// Internal only. Requires developer access and never includes a document or link.
export const testDelivery = internalAction({
  args: {},
  handler: async () => {
    const id = await send(
      "delivered@resend.dev",
      "SignKit delivery test",
      "Test message from SignKit. No signature or action is required.",
      "signkit-test/" + new Date().toISOString().slice(0, 10),
    );
    return { accepted: Boolean(id) };
  },
});

import type { ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { partyToken } from "../lib/party-token";
async function sendParty(
  ctx: ActionCtx,
  id: Id<"documents">,
  party: string,
  copy: boolean,
  tenant?: string,
): Promise<boolean> {
  const args = { id, party, copy, tenant, automatic: !tenant };
  const data = await ctx.runMutation(internal.documents.partyMail, args);
  if (!data || !configured()) return false;
  const p = data.person;
  const privateUrl =
    process.env.APP_URL +
    "/sign#" +
    (await partyToken(process.env.SIGNKIT_SERVICE_KEY!, id, data.hash, p.id));
  const task = copy
    ? "Download your signed copy"
    : p.role === "reviewer"
      ? "View the document (no approval needed)"
      : "Review and sign";
  const text =
    "Hello " +
    p.name +
    ",\n\n" +
    task +
    " — " +
    data.title +
    "\n\n" +
    privateUrl +
    "\n\nPlease keep this link private. It expires on " +
    new Date(data.expires).toUTCString() +
    ".\n\nSignKit";
  const accepted = await send(
    p.email,
    task + " — " + data.title,
    text,
    "party/" +
      id +
      "/" +
      party +
      "/" +
      (copy ? "final" : "invite-" + (p.sentAt ?? 0)),
  );
  if (!accepted) return false;
  await ctx.runMutation(internal.documents.partyMail, { ...args, sent: true });
  return true;
}
export const participant = action({
  args: {
    key: v.string(),
    tenant: v.string(),
    id: v.id("documents"),
    party: v.string(),
    copy: v.boolean(),
  },
  handler: async (ctx, a): Promise<boolean> => {
    authorize(a.key);
    return sendParty(ctx, a.id, a.party, a.copy, a.tenant);
  },
});
export const finalCopy = internalAction({
  args: { id: v.id("documents"), party: v.string(), attempt: v.number() },
  handler: async (ctx, a): Promise<void> => {
    const ok = await sendParty(ctx, a.id, a.party, true).catch(() => false);
    if (!ok && a.attempt < 3)
      await ctx.scheduler.runAfter(
        60000 * 4 ** a.attempt,
        internal.mail.finalCopy,
        { ...a, attempt: a.attempt + 1 },
      );
  },
});
