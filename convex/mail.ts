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
