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
