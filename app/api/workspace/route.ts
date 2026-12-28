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
    const tenant = "owner";
    switch (a.op) {
      case "logout":
        (await cookies()).delete(b.cookieName);
        return b.json({ ok: true });
      case "list": {
        const [items, emailReady, usage] = await Promise.all([
          b.list(tenant),
          b.emailReady(),
          b.usage(tenant),
        ]);
        return b.json({ items, emailReady, usage });
      }
      case "upload":
        return b.json({ url: await b.uploadUrl(tenant) });
      case "create":
        return b.json({
          id: a.files
            ? await b.createMany(tenant, a.title, a.files)
            : await b.create(
                tenant,
                b.titleSchema.parse(a.title),
                b.idSchema.parse(a.storageId),
              ),
        });
      case "get":
        return b.json({ item: b.summary(await b.get(tenant, a.id)) });
      case "pdf":
        return await b.fileResponse(
          await b.get(tenant, a.id),
          a.original === true,
          a.fileIndex,
        );
      case "download":
        return await b.download(await b.get(tenant, a.id), a, true);
      case "save":
      case "invite": {
        const doc = await b.prepare(
          tenant,
          a.id,
          a.details,
          a.op === "invite",
          z.number().parse(a.version),
          a.send === true,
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
        return b.json(await b.links(await b.get(tenant, a.id), a.recipientId));
      case "send":
        await b.mail(await b.get(tenant, a.id), a.recipientId);
        return b.json({ ok: true });
      case "cancel":
        await b.cancel(tenant, a.id);
        return b.json({ ok: true });
      default:
        return b.json({}, 400);
    }
  } catch (e) {
    return b.json({ error: b.message(e) }, 400);
  }
}
