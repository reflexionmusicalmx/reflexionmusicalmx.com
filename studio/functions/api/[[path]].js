// Cloudflare Pages Function: route the Preview environment to a dedicated test Worker.
// Production continues to use the existing RMX_API binding.
// Configure RMX_ENV=preview and RMX_API_PREVIEW only in Pages Preview settings.
export async function onRequest(context) {
  const isPreview = String(context.env.RMX_ENV || "").trim().toLowerCase() === "preview";
  const binding = isPreview ? context.env.RMX_API_PREVIEW : context.env.RMX_API;

  if (!binding || typeof binding.fetch !== "function") {
    return Response.json(
      { error: isPreview ? "preview_api_binding_not_configured" : "api_binding_not_configured" },
      { status: 503 },
    );
  }

  const incoming = new URL(context.request.url);
  const target = new URL(
    incoming.pathname + incoming.search,
    "https://rmx-studio.reflexionmusicalmx.workers.dev",
  );

  // Preserve the Access JWT assertion and browser Origin for independent Worker validation.
  const forwarded = new Request(target.toString(), context.request);
  return binding.fetch(forwarded);
}
