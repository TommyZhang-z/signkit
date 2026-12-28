import * as b from "@/lib/backend";
export async function POST(req: Request) {
  const tenant = await b.agent(req);
  if (!tenant) return new Response(null, { status: 401 });
  try {
    const d = await b.get(tenant, (await req.json()).id);
    if (d.signed) return await b.fileResponse(d);
  } catch {}
  return new Response(null, { status: 404 });
}
