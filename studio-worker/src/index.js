const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

let jwksCache = { expiresAt: 0, keys: [] };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function getIssuer(env) {
  const team = String(env.ACCESS_TEAM_DOMAIN || "").trim();
  if (!team || team.includes("/") || team.includes("://")) return null;
  return `https://${team}`;
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function getJwks(issuer) {
  if (Date.now() < jwksCache.expiresAt && jwksCache.keys.length) {
    return jwksCache.keys;
  }
  const response = await fetch(`${issuer}/cdn-cgi/access/certs`, {
    headers: { accept: "application/json" },
    cf: { cacheTtl: 300 },
  });
  if (!response.ok) throw new Error("Unable to retrieve Access signing keys");
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw new Error("Invalid Access JWKS response");
  jwksCache = { keys: body.keys, expiresAt: Date.now() + 5 * 60 * 1000 };
  return jwksCache.keys;
}

async function verifyAccessJwt(request, env) {
  const issuer = getIssuer(env);
  const audience = String(env.ACCESS_AUD || "").trim();
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!issuer || !audience || !assertion) return null;

  const parts = assertion.split(".");
  if (parts.length !== 3) return null;

  try {
    const header = decodeJsonPart(parts[0]);
    const claims = decodeJsonPart(parts[1]);
    if (header.alg !== "RS256" || !header.kid) return null;

    const keys = await getJwks(issuer);
    const jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA");
    if (!jwk) return null;

    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const validSignature = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      decodeBase64Url(parts[2]),
      signed,
    );
    if (!validSignature) return null;

    const now = Math.floor(Date.now() / 1000);
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== issuer || !aud.includes(audience)) return null;
    if (typeof claims.exp !== "number" || claims.exp <= now) return null;
    if (typeof claims.nbf === "number" && claims.nbf > now + 60) return null;
    if (typeof claims.iat === "number" && claims.iat > now + 60) return null;
    if (typeof claims.email !== "string" || claims.email_verified === false) return null;
    return claims;
  } catch {
    return null;
  }
}

function isAllowedEmail(email, env) {
  const allowed = String(env.ALLOWED_EMAILS || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(String(email || "").trim().toLowerCase());
}

function requireSameOrigin(request, env) {
  const expected = String(env.APP_ORIGIN || "").trim().replace(/\/$/, "");
  const origin = request.headers.get("Origin");
  return Boolean(expected && origin && origin.replace(/\/$/, "") === expected);
}

async function readJson(request, maxBytes = 60_000) {
  const contentType = String(request.headers.get("Content-Type") || "").toLowerCase();
  if (!contentType.startsWith("application/json")) return { error: "unsupported_media_type" };
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > maxBytes) return { error: "payload_too_large" };
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) return { error: "payload_too_large" };
  try {
    return { value: JSON.parse(text) };
  } catch {
    return { error: "invalid_json" };
  }
}

async function writeAudit(env, { actor, action, entityId, outcome }) {
  await env.DB.prepare(
    "INSERT INTO audit_log (id, actor_email, action, entity_type, entity_id, occurred_at, outcome) VALUES (?, ?, ?, 'draft', ?, ?, ?)",
  ).bind(crypto.randomUUID(), actor, action, entityId || null, new Date().toISOString(), outcome).run();
}

async function handleDrafts(request, env, claims, url) {
  if (!env.DB) return json({ error: "storage_not_configured" }, 503);
  if (request.method === "GET" && url.pathname === "/api/v1/drafts") {
    const result = await env.DB.prepare(
      "SELECT id, title, body, version, created_at, updated_at FROM drafts ORDER BY updated_at DESC LIMIT 100",
    ).all();
    return json({ drafts: result.results || [] });
  }

  if (request.method === "POST" && url.pathname === "/api/v1/drafts") {
    if (!requireSameOrigin(request, env)) return json({ error: "origin_not_allowed" }, 403);
    const parsed = await readJson(request);
    if (parsed.error) {
      const status = parsed.error === "payload_too_large" ? 413 : parsed.error === "unsupported_media_type" ? 415 : 400;
      return json({ error: parsed.error }, status);
    }
    const title = typeof parsed.value?.title === "string" ? parsed.value.title.trim() : "";
    const body = typeof parsed.value?.body === "string" ? parsed.value.body : "";
    if (!title || title.length > 160 || body.length > 50_000) return json({ error: "invalid_draft" }, 422);

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO drafts (id, title, body, version, created_at, updated_at, created_by, updated_by) VALUES (?, ?, ?, 1, ?, ?, ?, ?)",
      ).bind(id, title, body, now, now, claims.email, claims.email),
      env.DB.prepare(
        "INSERT INTO audit_log (id, actor_email, action, entity_type, entity_id, occurred_at, outcome) VALUES (?, ?, 'draft.create', 'draft', ?, ?, 'success')",
      ).bind(crypto.randomUUID(), claims.email, id, now),
    ]);
    return json({ id, title, body, version: 1, created_at: now, updated_at: now }, 201);
  }

  const match = url.pathname.match(/^\/api\/v1\/drafts\/([a-f0-9-]{36})$/i);
  if (request.method === "PUT" && match) {
    if (!requireSameOrigin(request, env)) return json({ error: "origin_not_allowed" }, 403);
    const parsed = await readJson(request);
    if (parsed.error) {
      const status = parsed.error === "payload_too_large" ? 413 : parsed.error === "unsupported_media_type" ? 415 : 400;
      return json({ error: parsed.error }, status);
    }
    const title = typeof parsed.value?.title === "string" ? parsed.value.title.trim() : "";
    const body = typeof parsed.value?.body === "string" ? parsed.value.body : "";
    const version = Number(parsed.value?.version);
    if (!title || title.length > 160 || body.length > 50_000 || !Number.isInteger(version) || version < 1) {
      return json({ error: "invalid_draft" }, 422);
    }

    const now = new Date().toISOString();
    const update = env.DB.prepare(
      "UPDATE drafts SET title = ?, body = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE id = ? AND version = ?",
    ).bind(title, body, now, claims.email, match[1], version);
    const audit = env.DB.prepare(
      "INSERT INTO audit_log (id, actor_email, action, entity_type, entity_id, occurred_at, outcome) SELECT ?, ?, 'draft.update', 'draft', ?, ?, CASE WHEN EXISTS (SELECT 1 FROM drafts WHERE id = ? AND version = ?) THEN 'success' ELSE 'conflict' END",
    ).bind(crypto.randomUUID(), claims.email, match[1], now, match[1], version + 1);
    const results = await env.DB.batch([update, audit]);
    if (!results[0]?.meta?.changes) return json({ error: "version_conflict_or_not_found" }, 409);
    return json({ id: match[1], title, body, version: version + 1, updated_at: now });
  }

  return json({ error: "not_found" }, 404);
}


const EDITORIAL_KINDS = new Set(["song_story", "reflection", "release", "news"]);
const EDITORIAL_STATUSES = new Set(["draft", "review", "scheduled", "published", "archived"]);

async function handleEditorial(request, env, claims, url) {
  if (!env.DB) return json({ error: "storage_not_configured" }, 503);
  const idMatch = url.pathname.match(/^\/api\/v1\/editorial\/([a-f0-9-]{36})$/i);
  if (request.method === "GET" && url.pathname === "/api/v1/editorial") {
    const kind = url.searchParams.get("kind");
    if (kind && !EDITORIAL_KINDS.has(kind)) return json({ error: "invalid_kind" }, 400);
    const result = kind
      ? await env.DB.prepare("SELECT id, kind, title, related_song, status, publish_at, body, version, created_at, updated_at FROM editorial_items WHERE kind = ? ORDER BY COALESCE(publish_at, updated_at) DESC LIMIT 200").bind(kind).all()
      : await env.DB.prepare("SELECT id, kind, title, related_song, status, publish_at, body, version, created_at, updated_at FROM editorial_items ORDER BY updated_at DESC LIMIT 200").all();
    return json({ items: result.results || [] });
  }
  if (!requireSameOrigin(request, env)) return json({ error: "origin_not_allowed" }, 403);
  if (request.method === "POST" && url.pathname === "/api/v1/editorial") {
    const parsed = await readJson(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.error === "payload_too_large" ? 413 : 400);
    const v = parsed.value || {};
    const kind = String(v.kind || "");
    const title = typeof v.title === "string" ? v.title.trim() : "";
    const body = typeof v.body === "string" ? v.body : "";
    const status = String(v.status || "draft");
    const relatedSong = typeof v.related_song === "string" ? v.related_song.trim().slice(0,180) : "";
    const publishAt = typeof v.publish_at === "string" && v.publish_at ? v.publish_at : null;
    if (!EDITORIAL_KINDS.has(kind) || !EDITORIAL_STATUSES.has(status) || !title || title.length > 180 || body.length > 50000) return json({ error: "invalid_editorial_item" }, 422);
    if (publishAt && (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(publishAt) || Number.isNaN(Date.parse(publishAt)))) return json({ error: "invalid_publish_at" }, 422);
    const id = crypto.randomUUID(), now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO editorial_items (id, kind, title, related_song, status, publish_at, body, version, created_at, updated_at, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)").bind(id, kind, title, relatedSong, status, publishAt, body, now, now, claims.email, claims.email),
      env.DB.prepare("INSERT INTO audit_log (id, actor_email, action, entity_type, entity_id, occurred_at, outcome) VALUES (?, ?, 'editorial.create', 'editorial', ?, ?, 'success')").bind(crypto.randomUUID(), claims.email, id, now)
    ]);
    return json({ id, kind, title, related_song: relatedSong, status, publish_at: publishAt, body, version: 1, created_at: now, updated_at: now }, 201);
  }
  if (request.method === "PUT" && idMatch) {
    const parsed = await readJson(request);
    if (parsed.error) return json({ error: parsed.error }, parsed.error === "payload_too_large" ? 413 : 400);
    const v = parsed.value || {};
    const kind = String(v.kind || ""), title = typeof v.title === "string" ? v.title.trim() : "";
    const body = typeof v.body === "string" ? v.body : "", status = String(v.status || "draft");
    const relatedSong = typeof v.related_song === "string" ? v.related_song.trim().slice(0,180) : "";
    const publishAt = typeof v.publish_at === "string" && v.publish_at ? v.publish_at : null;
    const version = Number(v.version);
    if (!EDITORIAL_KINDS.has(kind) || !EDITORIAL_STATUSES.has(status) || !title || title.length > 180 || body.length > 50000 || !Number.isInteger(version) || version < 1) return json({ error: "invalid_editorial_item" }, 422);
    if (publishAt && (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(publishAt) || Number.isNaN(Date.parse(publishAt)))) return json({ error: "invalid_publish_at" }, 422);
    const now = new Date().toISOString();
    const results = await env.DB.batch([
      env.DB.prepare("UPDATE editorial_items SET kind=?, title=?, related_song=?, status=?, publish_at=?, body=?, version=version+1, updated_at=?, updated_by=? WHERE id=? AND version=?").bind(kind,title,relatedSong,status,publishAt,body,now,claims.email,idMatch[1],version),
      env.DB.prepare("INSERT INTO audit_log (id, actor_email, action, entity_type, entity_id, occurred_at, outcome) SELECT ?, ?, 'editorial.update', 'editorial', ?, ?, CASE WHEN EXISTS (SELECT 1 FROM editorial_items WHERE id=? AND version=?) THEN 'success' ELSE 'conflict' END").bind(crypto.randomUUID(),claims.email,idMatch[1],now,idMatch[1],version+1)
    ]);
    if (!results[0]?.meta?.changes) return json({ error: "version_conflict_or_not_found" }, 409);
    return json({ id:idMatch[1], kind, title, related_song:relatedSong, status, publish_at:publishAt, body, version:version+1, updated_at:now });
  }
  if (request.method === "DELETE" && idMatch) {
    const parsed = await readJson(request);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const version = Number(parsed.value?.version);
    if (!Number.isInteger(version) || version < 1) return json({ error: "invalid_version" }, 422);
    const now = new Date().toISOString();
    const results = await env.DB.batch([
      env.DB.prepare("DELETE FROM editorial_items WHERE id=? AND version=?").bind(idMatch[1],version),
      env.DB.prepare("INSERT INTO audit_log (id, actor_email, action, entity_type, entity_id, occurred_at, outcome) SELECT ?, ?, 'editorial.delete', 'editorial', ?, ?, CASE WHEN changes() > 0 THEN 'success' ELSE 'conflict' END").bind(crypto.randomUUID(),claims.email,idMatch[1],now)
    ]);
    if (!results[0]?.meta?.changes) return json({ error: "version_conflict_or_not_found" }, 409);
    return json({ deleted: true });
  }
  return json({ error: "not_found" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // No unauthenticated OPTIONS shortcut: the Worker is private and Access
    // must protect every request. The UI will use same-origin requests.
    const claims = await verifyAccessJwt(request, env);
    if (!claims) return json({ error: "unauthorized" }, 401);
    if (!isAllowedEmail(claims.email, env)) return json({ error: "forbidden" }, 403);

    if (request.method === "GET" && url.pathname === "/api/v1/session") {
      return json({ authenticated: true, user: { email: claims.email, name: claims.name || "" } });
    }
    if (url.pathname === "/api/v1/editorial" || /^\/api\/v1\/editorial\//.test(url.pathname)) {
      try { return await handleEditorial(request, env, claims, url); }
      catch { return json({ error: "internal_error" }, 500); }
    }
    if (url.pathname === "/api/v1/catalog") {
      return json({ error: "catalog_not_connected", message: "El catálogo real se conectará después de validar D1 y el flujo de borradores." }, 501);
    }
    if (url.pathname === "/api/v1/drafts" || /^\/api\/v1\/drafts\//.test(url.pathname)) {
      try {
        return await handleDrafts(request, env, claims, url);
      } catch {
        return json({ error: "internal_error" }, 500);
      }
    }
    return json({ error: "not_found" }, 404);
  },
};
