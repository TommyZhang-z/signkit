import * as b from "@/lib/backend";
export const maxDuration = 60;
import { z } from "zod";
export async function POST(req: Request) {
  if (
    req.headers.get("origin") !== b.env("APP_URL") ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return b.json({}, 403);
  try {
    const { ticket, op, name, names } = await req.json();
    const tokens = z.string().max(324).parse(ticket).split(".");
    if (tokens.length > 5 || new Set(tokens).size !== tokens.length)
      return b.json({}, 400);
    const rows = await Promise.all(tokens.map(b.browserTicket));
    const tenant = rows[0].tenant;
    if (
      rows.some(
        (row, i) =>
          row.tenant !== tenant ||
          row.sessionId !== rows[0].sessionId ||
          (row.sessionId && row.slot !== i),
      )
    )
      return b.json({}, 403);
    if (op === "create" && rows.every((r) => r.file)) {
      const list = z
        .array(b.titleSchema)
        .length(rows.length)
        .parse(names ?? [name]);
      return b.json({
        id: await b.createMany(
          tenant,
          list[0].replace(/\.pdf$/i, "") || list[0],
          rows.map((r, i) => ({ name: list[i], storageId: r.file })),
        ),
      });
    }
    if (op === "check" && rows.every((r) => !r.claimed))
      return b.json({
        name: rows[0].name,
        url: b.ticketURL(tokens[0]),
        urls: tokens.map(b.ticketURL),
      });
    return b.json({ error: "Ask your agent for a fresh upload link." }, 400);
  } catch (e) {
    return b.json({ error: b.message(e) }, 400);
  }
}
