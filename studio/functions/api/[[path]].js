// Cloudflare Pages Function: same-origin API proxy to the private Worker.
// Configure a Pages Service Binding named RMX_API targeting Worker "rmx-studio".
export async function onRequest(context) {
  const binding = context.env.RMX_API;
  if (!binding || typeof binding.fetch !== "function") {
    return Response.json({ error: "api_binding_not_configured" }, { status: 503 });
  }

  const incoming = new URL(context.request.url);
  const target = new URL(incoming.pathname + incoming.search, "https://rmx-studio.reflexionmusicalmx.workers.dev");

  // Preserve the original request headers, including Cloudflare Access JWT assertion
  // and the browser Origin, so the Worker can independently validate both.
  const forwarded = new Request(target.toString(), context.request);
  return binding.fetch(forwarded);
}
