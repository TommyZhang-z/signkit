import * as b from "@/lib/backend";
export async function POST(req: Request) {
  if (
    !b.matches(
      req.headers.get("authorization") || "",
      "Bearer " + b.env("SIGNKIT_MCP_KEY"),
    )
  )
    return new Response(null, { status: 401 });
  try {
    const d = await b.get((await req.json()).id);
    if (d.signed) return await b.fileResponse(d);
  } catch {}
  return new Response(null, { status: 404 });
}
