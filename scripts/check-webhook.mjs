// Test only with a development signing secret and an unmatched message ID.
import assert from "node:assert/strict";
import { Webhook } from "standardwebhooks";
import { randomUUID } from "node:crypto";
assert.ok(process.env.CONVEX_DEPLOYMENT?.startsWith("dev:"));
const webhook = new Webhook(process.env.RESEND_WEBHOOK_SECRET);
const body = JSON.stringify({
  type: "email.delivered",
  data: { email_id: randomUUID() },
});
const id = randomUUID(),
  time = new Date();
const headers = {
  "svix-id": id,
  "svix-timestamp": String(Math.floor(time.getTime() / 1000)),
  "svix-signature": webhook.sign(id, time, body),
};
const post = (data) =>
  fetch(process.env.NEXT_PUBLIC_CONVEX_SITE_URL + "/webhooks/resend", {
    method: "POST",
    headers,
    body: data,
  });
assert.equal((await post(body + " ")).status, 401);
assert.equal((await post(body)).status, 204);
console.log(
  "Development webhook accepted a valid signature and rejected a modified body.",
);
