import { httpRouter } from "convex/server";
import { Webhook } from "standardwebhooks";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
const http = httpRouter();
http.route({
  path: "/webhooks/resend",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const secret = process.env.RESEND_WEBHOOK_SECRET;
    if (!secret) return new Response("Not configured", { status: 503 });
    let event;
    try {
      event = new Webhook(secret).verify(await req.text(), {
        "webhook-id": req.headers.get("svix-id") || "",
        "webhook-timestamp": req.headers.get("svix-timestamp") || "",
        "webhook-signature": req.headers.get("svix-signature") || "",
      }) as { type: string; data: { email_id: string } };
    } catch {
      return new Response("Invalid signature", { status: 401 });
    }
    if (
      [
        "email.delivered",
        "email.bounced",
        "email.complained",
        "email.failed",
      ].includes(event.type)
    ) {
      await ctx.runMutation(internal.documents.delivery, {
        mailId: event.data.email_id,
        status: event.type.slice(6),
      });
    }
    return new Response(null, { status: 204 });
  }),
});
export default http;

function cors() {
  return {
    "Access-Control-Allow-Origin": process.env.APP_URL ?? "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
  };
}
http.route({
  path: "/upload",
  method: "OPTIONS",
  handler: httpAction(
    async () => new Response(null, { status: 204, headers: cors() }),
  ),
});
http.route({
  path: "/upload",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const headers = cors();
    const token = new URL(req.url).searchParams.get("ticket");
    if (!token || !/^\w{64}$/.test(token))
      return new Response(null, { status: 403, headers });
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(token),
    );
    const id = await ctx.runMutation(internal.uploads.claim, {
      token: Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
    });
    if (!id) return new Response(null, { status: 403, headers });
    const pdf = await req.blob();
    if (
      pdf.size > 20 * 1024 * 1024 ||
      (await pdf.slice(0, 5).text()) !== "%PDF-"
    )
      return new Response(null, { status: 400, headers });
    const file = await ctx.storage.store(pdf);
    try {
      if (await ctx.runMutation(internal.uploads.attach, { id, file }))
        return Response.json({ storageId: file }, { headers });
    } catch {
      /* Roll back storage if the upload ticket disappeared. */
    }
    await ctx.storage.delete(file);
    return new Response(null, { status: 413, headers });
  }),
});
