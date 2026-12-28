import { randomBytes } from "node:crypto";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as b from "@/lib/backend";
import { hash } from "@/lib/pdf";

const quota = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();
const target = z.string().regex(/^(owner|[a-f0-9]{32})$/);
export async function POST(req: Request) {
  try {
    if (
      req.headers.has("origin") &&
      req.headers.get("origin") !== b.env("APP_URL")
    )
      return b.json({}, 403);
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      return b.json({}, 415);
    const authorized = req.headers.has("authorization")
      ? b.matches(
          req.headers.get("authorization")!,
          "Bearer " + b.env("SIGNKIT_OWNER_KEY"),
        )
      : await b.loggedIn();
    if (!authorized) return b.json({ error: "Owner access required." }, 401);
    const a = await req.json();
    const auth = { ...b.auth(), tenant: "owner" };
    const db = b.client(),
      admin = api.accounts;
    switch (a.op) {
      case "members":
        return b.json(
          await db.query(admin.members, {
            ...auth,
            after: target.optional().parse(a.after),
            now: Date.now(),
          }),
        );
      case "keys":
        return b.json(
          await db.query(admin.keys, {
            ...auth,
            target: target.parse(a.target),
          }),
        );
      case "configure":
        await db.mutation(admin.configure, {
          ...auth,
          days: z.number().int().min(1).max(3650).parse(a.days),
        });
        break;
      case "create":
      case "issue": {
        const tenant =
          a.op === "create"
            ? randomBytes(16).toString("hex")
            : target.parse(a.target);
        const secret = "sk_" + randomBytes(32).toString("hex");
        const label = b.titleSchema.parse(a.label ?? "Default");
        const id = await db.mutation(admin.issue, {
          ...auth,
          target: tenant,
          label,
          digest: hash(Buffer.from(secret)),
          suffix: secret.slice(-6),
          create:
            a.op === "create"
              ? {
                  name: b.titleSchema.parse(a.name),
                  quota: quota.parse(a.quota),
                }
              : undefined,
        });
        const text = [
          "# SignKit · Private agent access",
          "SIGNKIT_URL=" + b.env("APP_URL"),
          "SIGNKIT_MCP_KEY=" + secret,
          "",
          "# MCP endpoint  " + b.env("APP_URL") + "/api/mcp",
          "# Setup  " + b.env("APP_URL") + "/install.md",
          "# Keep this key private. Never paste it into chat or commit it to Git.",
          "",
        ].join("\n");
        return new Response(text, {
          headers: {
            "Cache-Control": "private, no-store",
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Disposition":
              'attachment; filename="signkit-' + id + '.txt"',
            "X-SignKit-Account": tenant,
          },
        });
      }
      case "update":
        await db.mutation(admin.update, {
          ...auth,
          target: target.parse(a.target),
          quota: quota.parse(a.quota),
          disabled: z.boolean().parse(a.disabled),
        });
        break;
      case "revoke":
        await db.mutation(admin.revoke, {
          ...auth,
          target: target.parse(a.target),
          id: b.idSchema.parse(a.id) as Id<"keys">,
        });
        break;
      default:
        return b.json({}, 400);
    }
    return b.json({ ok: true });
  } catch (e) {
    return b.json(
      {
        error:
          e instanceof z.ZodError
            ? "Check the name and storage limit."
            : b.message(e),
      },
      400,
    );
  }
}
