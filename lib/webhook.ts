import { randomBytes, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import ipaddr from "ipaddr.js";
import { Webhook } from "standardwebhooks";

type Subscription = {
  url: string;
  sid: string;
  secret: string;
  previous?: string;
  rotateUntil?: number;
};
export function callbackTarget(input: string) {
  const u = new URL(input);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    input.includes("#") ||
    !["openai.com", "chatgpt.com"].some(
      (domain) => u.hostname === domain || u.hostname.endsWith("." + domain),
    )
  )
    throw Error("invalid_destination");
  return u;
}
export function signedHeaders(
  sub: Subscription,
  id: string,
  body: string,
  now = new Date(),
) {
  const secrets = [sub.secret];
  if (sub.previous && (sub.rotateUntil ?? 0) > now.getTime())
    secrets.push(sub.previous);
  return {
    "Content-Type": "application/json",
    "X-MCP-Subscription-Id": sub.sid,
    "webhook-id": id,
    "webhook-timestamp": String(Math.floor(now.getTime() / 1000)),
    "webhook-signature": secrets
      .map((s) => new Webhook(s).sign(id, now, body))
      .join(" "),
  };
}
// Resolve once per connection. Connect to that exact public address, retain TLS SNI, never redirect.
export async function postWebhook(
  sub: Subscription,
  id: string,
  payload: unknown,
) {
  const url = callbackTarget(sub.url);
  const addresses = await lookup(url.hostname, { all: true });
  if (
    !addresses.length ||
    addresses.some((a) => ipaddr.process(a.address).range() !== "unicast")
  )
    throw Error("invalid_destination");
  const address = addresses.find((a) => a.family === 4) ?? addresses[0];
  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body) > 262144) throw Error("size_limit");
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request(
      {
        method: "POST",
        hostname: address.address,
        servername: url.hostname,
        agent: false,
        path: url.pathname + url.search,
        headers: { host: url.hostname, ...signedHeaders(sub, id, body) },
        signal: AbortSignal.timeout(8000),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (!id.startsWith("verify_") || status < 200 || status >= 300) {
          resolve({ status, body: "" });
          res.destroy();
          return;
        }
        let data = "";
        res.setEncoding("utf8");
        res.on("error", reject);
        res.on("data", (s) => {
          data += s;
          if (data.length > 4096) res.destroy(Error("challenge_failed"));
        });
        res.on("end", () => resolve({ status, body: data }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
export async function verifyCallback(sub: Subscription, send = postWebhook) {
  const challenge = randomBytes(32).toString("base64url");
  const response = await send(
    sub,
    "verify_" + randomBytes(18).toString("hex"),
    { type: "verification", challenge },
  );
  if (response.status < 200 || response.status >= 300)
    throw Error("challenge_failed");
  const echo = JSON.parse(response.body)?.challenge;
  if (
    typeof echo !== "string" ||
    Buffer.byteLength(echo) !== challenge.length ||
    !timingSafeEqual(Buffer.from(echo), Buffer.from(challenge))
  )
    throw Error("challenge_failed");
}
