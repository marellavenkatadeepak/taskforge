export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const api = process.env.API || "http://127.0.0.1:8123";
  const upstream = await fetch(api + "/stream", {
    headers: {
      cookie: request.headers.get("cookie") || "",
      authorization: request.headers.get("authorization") || "",
      accept: "text/event-stream",
    },
    signal: request.signal,
    cache: "no-store",
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("content-type") || "text/plain",
      "Cache-Control": "no-cache, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
