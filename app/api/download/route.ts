import * as b from "@/lib/backend";
export const maxDuration = 60;
export async function POST(req: Request) {
  const tenant = await b.agent(req);
  if (!tenant) return new Response(null, { status: 401 });
  try {
    const a = await req.json();
    return await b.download(await b.get(tenant, a.id), a, true);
  } catch {}
  return new Response(null, { status: 404 });
}
