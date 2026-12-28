import * as b from "@/lib/backend";
import { cookies } from "next/headers";
import { z } from "zod";
export const maxDuration = 60;
export async function POST(req: Request) {
  try {
    if (
      req.headers.get("origin") &&
      req.headers.get("origin") !== b.env("APP_URL")
    )
      return b.json({ error: "Open your configured SignKit domain." }, 403);
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      return b.json({}, 415);
    const a = await req.json();
    if (a.op === "login") {
      if (
        typeof a.key !== "string" ||
        !b.matches(a.key.trim(), b.env("SIGNKIT_OWNER_KEY"))
      )
        return b.json({ error: "Invalid workspace key." }, 401);
      const maxAge = 7 * 86400;
      (await cookies()).set(
        b.cookieName,
        b.session(Date.now() + maxAge * 1000),
        {
          httpOnly: true,
          sameSite: "lax",
          secure: b.env("APP_URL").startsWith("https:"),
          maxAge,
          path: "/",
        },
      );
      return b.json({ ok: true });
    }
    if (!(await b.loggedIn()))
      return b.json({ error: "Sign in again to continue." }, 401);
    switch (a.op) {
      case "logout":
        (await cookies()).delete(b.cookieName);
        return b.json({ ok: true });
      case "list": {
        const [items, emailReady] = await Promise.all([
          b.list(),
          b.emailReady(),
        ]);
        return b.json({ items, emailReady });
      }
      case "upload":
        return b.json({ url: await b.uploadUrl() });
      case "create":
        return b.json({
          id: await b.create(
            b.titleSchema.parse(a.title),
            b.idSchema.parse(a.storageId),
          ),
        });
      case "get":
        return b.json({ item: b.summary(await b.get(a.id)) });
      case "pdf":
        return b.fileResponse(await b.get(a.id), a.original === true);
      case "save":
      case "invite": {
        const doc = await b.prepare(
          a.id,
          a.details,
          a.op === "invite",
          z.number().parse(a.version),
        );
        if (a.op === "invite" && a.send === true) {
          try {
            await b.mail(doc);
          } catch (e) {
            return b.json({ warning: b.message(e) });
          }
        }
        return b.json({ ok: true });
      }
      case "link":
        return b.json({ url: b.link(await b.get(a.id)) });
      case "send":
        await b.mail(await b.get(a.id));
        return b.json({ ok: true });
      case "cancel":
        await b.cancel(a.id);
        return b.json({ ok: true });
      default:
        return b.json({}, 400);
    }
  } catch (e) {
    return b.json({ error: b.message(e) }, 400);
  }
}
