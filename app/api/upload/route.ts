// Docker keeps Convex on a private network. Relay only upload tickets.
export async function POST(req: Request) {
  const site = process.env.CONVEX_INTERNAL_SITE;
  if (!site) return new Response(null, { status: 404 });
  const token = new URL(req.url).searchParams.get("ticket");
  if (!token || !/^[a-f0-9]{64}$/.test(token))
    return new Response(null, { status: 403 });
  if (Number(req.headers.get("content-length")) > 20 * 1024 * 1024)
    return new Response(null, { status: 413 });
  const response = await fetch(site + "/upload?ticket=" + token, {
    method: "POST",
    headers: { "Content-Type": "application/pdf" },
    body: req.body,
    duplex: "half",
  } as RequestInit);
  return new Response(response.body, {
    status: response.status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
