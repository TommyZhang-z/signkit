import * as b from "@/lib/backend";
export const maxDuration = 60;
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return b.json({}, 415);
  try {
    const a = await req.json();
    const doc = await b.recipient(a.token);
    switch (a.op) {
      case "view":
        return b.json(await b.view(doc));
      case "pdf":
        return await b.fileResponse(doc);
      case "sign":
        await b.sign(doc, a);
        return b.json({ ok: true });
      default:
        return b.json({}, 400);
    }
  } catch (e) {
    return b.json({ error: b.message(e) }, 400);
  }
}
