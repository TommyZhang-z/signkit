import { receives } from "@/lib/parties";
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
      case "download":
        if (
          doc.doc.state === "completed" &&
          doc.person &&
          !receives(doc.person)
        )
          return b.json({ error: "Summary access only." }, 403);
        return a.op === "pdf"
          ? await b.fileResponse(doc.doc, false, a.fileIndex)
          : await b.download(doc.doc, a);
      case "sign":
        return b.json(await b.sign(doc, a));
      default:
        return b.json({}, 400);
    }
  } catch (e) {
    return b.json({ error: b.message(e) }, 400);
  }
}
