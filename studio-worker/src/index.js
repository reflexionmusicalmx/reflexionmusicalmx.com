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
  const audiences = [env.ACCESS_AUD, env.ACCESS_AUDS]
    .filter(Boolean)
    .flatMap((value) => String(value).split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!issuer || !audiences.length || !assertion) return null;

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
    if (claims.iss !== issuer || !audiences.some((audience) => aud.includes(audience))) return null;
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
  // APP_ORIGINS supports a comma-separated allowlist for isolated Pages previews.
  // APP_ORIGIN remains supported for existing production deployments.
  // Keep the production origin and add any explicitly approved preview origins.
  const configured = [env.APP_ORIGIN, env.APP_ORIGINS]
    .filter(Boolean)
    .join(",");
  const allowedOrigins = configured
    .split(",")
    .map((value) => value.trim().replace(/\/$/, ""))
    .filter(Boolean);
  const origin = request.headers.get("Origin");
  if (!allowedOrigins.length) return false;
  // Browsers commonly omit Origin on same-origin GET/HEAD requests.
  // Keep strict origin validation for every state-changing request.
  if (!origin) return request.method === "GET" || request.method === "HEAD";
  return allowedOrigins.includes(origin.replace(/\/$/, ""));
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

async function writeAudit(env, { actor, action, entityType, entityId, outcome }) {
  try {
    await env.DB.prepare(
      "INSERT INTO audit_log (id, actor_email, action, entity_type, entity_id, occurred_at, outcome) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(crypto.randomUUID(), actor, action, entityType || "system", entityId || null, new Date().toISOString(), outcome).run();
    return true;
  } catch (error) {
    // An audit outage must not turn a completed business operation into a false API failure.
    console.error("audit_write_failed", { action, entityType, entityId, message: String(error?.message || error) });
    return false;
  }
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


const ASSET_CATEGORIES = new Set(["album","single","cover","song_story","reflection","release","news","other"]);
const ASSET_TYPES = new Set(["image/jpeg","image/png","image/webp","image/avif","application/pdf","audio/mpeg","audio/wav","audio/mp4"]);
const MAX_ASSET_BYTES = 10 * 1024 * 1024;
async function handleAssets(request, env, claims, url) {
  if (!env.DB || !env.ASSETS) return json({ error: "asset_storage_not_configured" }, 503);
  if (!requireSameOrigin(request, env)) return json({ error: "origin_not_allowed" }, 403);
  if (request.method === "GET" && url.pathname === "/api/v1/assets") {
    const category = url.searchParams.get("category");
    if (category && !ASSET_CATEGORIES.has(category)) return json({ error: "invalid_category" }, 400);
    const result = category
      ? await env.DB.prepare("SELECT id, filename, content_type, size_bytes, category, related_title, notes, created_at FROM assets WHERE category=? ORDER BY created_at DESC LIMIT 300").bind(category).all()
      : await env.DB.prepare("SELECT id, filename, content_type, size_bytes, category, related_title, notes, created_at FROM assets ORDER BY created_at DESC LIMIT 300").all();
    return json({ assets: result.results || [] });
  }
  if (request.method === "POST" && url.pathname === "/api/v1/assets") {
    const contentType = String(request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    const size = Number(request.headers.get("X-File-Size") || request.headers.get("Content-Length") || 0);
    let filename = String(request.headers.get("X-File-Name") || "archivo");
    try { filename = decodeURIComponent(filename); } catch {}
    filename = filename.replace(/[\/\r\n\0]/g, "_").slice(0,180);
    const category = String(request.headers.get("X-Asset-Category") || "other");
    const relatedTitle = String(request.headers.get("X-Related-Title") || "").trim().slice(0,180);
    const notes = String(request.headers.get("X-Asset-Notes") || "").trim().slice(0,1000);
    if (!ASSET_TYPES.has(contentType)) return json({ error: "unsupported_file_type" }, 415);
    if (!Number.isInteger(size) || size < 1 || size > MAX_ASSET_BYTES) return json({ error: "invalid_file_size" }, 413);
    if (!ASSET_CATEGORIES.has(category)) return json({ error: "invalid_category" }, 400);
    const bytes = await request.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength !== size || bytes.byteLength > MAX_ASSET_BYTES) return json({ error: "invalid_file_size" }, 413);
    const id=crypto.randomUUID(), key="private/"+id, now=new Date().toISOString();
    await env.ASSETS.put(key,bytes,{httpMetadata:{contentType},customMetadata:{filename,category,uploadedBy:claims.email}});
    try {
      await env.DB.prepare("INSERT INTO assets (id,object_key,filename,content_type,size_bytes,category,related_title,notes,created_at,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(id,key,filename,contentType,bytes.byteLength,category,relatedTitle,notes,now,claims.email).run();
    } catch(e) {
      try { await env.ASSETS.delete(key); }
      catch(cleanupError) {
        console.error("asset_upload_rollback_failed", { key, message: String(cleanupError?.message || cleanupError) });
      }
      throw e;
    }
    await writeAudit(env,{actor:claims.email,action:"asset.upload",entityType:"asset",entityId:id,outcome:"success"});
    return json({id,filename,content_type:contentType,size_bytes:bytes.byteLength,category,related_title:relatedTitle,notes,created_at:now},201);
  }
  const match=url.pathname.match(/^\/api\/v1\/assets\/([a-f0-9-]{36})$/i);
  if (!match) return json({error:"not_found"},404);
  const record=await env.DB.prepare("SELECT id,object_key,filename,content_type,size_bytes FROM assets WHERE id=?").bind(match[1]).first();
  if (!record) return json({error:"not_found"},404);
  if (request.method==="GET") {
    const object=await env.ASSETS.get(record.object_key);
    if (!object) return json({error:"asset_object_missing"},404);
    const headers=new Headers(); object.writeHttpMetadata(headers);
    headers.set("Content-Type",record.content_type); headers.set("Content-Length",String(record.size_bytes));
    const disposition=url.searchParams.get("download")==="1"?"attachment":"inline";
    headers.set("Content-Disposition",disposition+"; filename*=UTF-8''"+encodeURIComponent(record.filename));
    headers.set("Cache-Control","private, no-store"); headers.set("X-Content-Type-Options","nosniff");
    return new Response(object.body,{headers});
  }
  if (request.method==="DELETE") {
    // Desvincular portadas antes de borrar el registro evita referencias colgantes
    // incluso si la configuración de claves foráneas cambia entre entornos.
    await env.DB.prepare("UPDATE releases SET cover_asset_id=NULL,version=version+1,updated_at=?,updated_by=? WHERE cover_asset_id=?").bind(new Date().toISOString(),claims.email,match[1]).run();
    await env.ASSETS.delete(record.object_key);
    await env.DB.prepare("DELETE FROM assets WHERE id=?").bind(match[1]).run();
    await writeAudit(env,{actor:claims.email,action:"asset.delete",entityType:"asset",entityId:match[1],outcome:"success"});
    return json({deleted:true});
  }
  return json({error:"method_not_allowed"},405);
}


const RELEASE_TYPES = new Set(["album","single","ep"]);
const RELEASE_STATUSES = new Set(["draft","preparing","scheduled","released","archived"]);
const TRACK_STATUSES = new Set(["draft","review","final"]);

async function handleCatalog(request, env, claims, url) {
  if (!env.DB) return json({error:"storage_not_configured"},503);
  const path = url.pathname;
  const releaseMatch = path.match(/^\/api\/v1\/catalog\/([a-f0-9-]{36})$/i);
  const tracksMatch = path.match(/^\/api\/v1\/catalog\/([a-f0-9-]{36})\/tracks$/i);
  const trackMatch = path.match(/^\/api\/v1\/catalog\/([a-f0-9-]{36})\/tracks\/([a-f0-9-]{36})$/i);

  if (request.method === "GET" && path === "/api/v1/catalog") {
    const result = await env.DB.prepare(
      "SELECT r.id,r.title,r.release_type,r.status,r.release_date,r.description,r.cover_asset_id,r.version,r.created_at,r.updated_at,COUNT(t.id) AS track_count FROM releases r LEFT JOIN tracks t ON t.release_id=r.id GROUP BY r.id ORDER BY COALESCE(r.release_date,r.updated_at) DESC"
    ).all();
    return json({releases:result.results||[]});
  }
  if (request.method === "GET" && tracksMatch) {
    const result = await env.DB.prepare("SELECT id,release_id,track_number,title,duration_seconds,status,notes,created_at,updated_at FROM tracks WHERE release_id=? ORDER BY track_number").bind(tracksMatch[1]).all();
    return json({tracks:result.results||[]});
  }
  if (!requireSameOrigin(request,env)) return json({error:"origin_not_allowed"},403);

  if (request.method === "POST" && path === "/api/v1/catalog") {
    const parsed=await readJson(request); if(parsed.error)return json({error:parsed.error},400);
    const v=parsed.value||{}, title=typeof v.title==="string"?v.title.trim():"";
    const type=String(v.release_type||""), status=String(v.status||"draft");
    const date=typeof v.release_date==="string"&&v.release_date?v.release_date:null;
    const description=typeof v.description==="string"?v.description.slice(0,5000):"";
    if(!title||title.length>180||!RELEASE_TYPES.has(type)||!RELEASE_STATUSES.has(status))return json({error:"invalid_release"},422);
    if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))))return json({error:"invalid_release_date"},422);
    const id=crypto.randomUUID(),now=new Date().toISOString();
    await env.DB.prepare("INSERT INTO releases (id,title,release_type,status,release_date,description,version,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,?,?,?,1,?,?,?,?)").bind(id,title,type,status,date,description,now,now,claims.email,claims.email).run();
    await writeAudit(env,{actor:claims.email,action:"release.create",entityType:"release",entityId:id,outcome:"success"});
    return json({id,title,release_type:type,status,release_date:date,description,track_count:0,version:1,created_at:now,updated_at:now},201);
  }
  if (request.method === "PUT" && releaseMatch) {
    const parsed=await readJson(request); if(parsed.error)return json({error:parsed.error},400);
    const v=parsed.value||{},title=typeof v.title==="string"?v.title.trim():"",type=String(v.release_type||""),status=String(v.status||"draft"),version=Number(v.version);
    const date=typeof v.release_date==="string"&&v.release_date?v.release_date:null,description=typeof v.description==="string"?v.description.slice(0,5000):"";
    const coverWasProvided=Object.prototype.hasOwnProperty.call(v,"cover_asset_id");
    let coverAssetId=coverWasProvided?(typeof v.cover_asset_id==="string"&&v.cover_asset_id?v.cover_asset_id:null):null;
    if(!title||title.length>180||!RELEASE_TYPES.has(type)||!RELEASE_STATUSES.has(status)||!Number.isInteger(version)||version<1)return json({error:"invalid_release"},422);
    if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))))return json({error:"invalid_release_date"},422);
    // Preserve the current cover when older clients omit cover_asset_id.
    // An explicit null or empty value still clears the cover.
    if (!coverWasProvided) {
      const current = await env.DB.prepare(
        "SELECT cover_asset_id FROM releases WHERE id=? AND version=?"
      ).bind(releaseMatch[1],version).first();
      if (!current) return json({error:"version_conflict_or_not_found"},409);
      coverAssetId = current.cover_asset_id || null;
    }
    // A release may only reference an existing image asset.
    if (coverAssetId) {
      const asset = await env.DB.prepare(
        "SELECT id,content_type FROM assets WHERE id=?"
      ).bind(coverAssetId).first();
      if (!asset) return json({error:"cover_asset_not_found"},422);
      if (!["image/jpeg","image/png","image/webp","image/avif"].includes(String(asset.content_type||"").toLowerCase())) {
        return json({error:"cover_asset_not_image"},422);
      }
    }
    const now=new Date().toISOString();
    const result=await env.DB.prepare("UPDATE releases SET title=?,release_type=?,status=?,release_date=?,description=?,cover_asset_id=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=?").bind(title,type,status,date,description,coverAssetId,now,claims.email,releaseMatch[1],version).run();
    if(!result.meta?.changes)return json({error:"version_conflict_or_not_found"},409);
    await writeAudit(env,{actor:claims.email,action:"release.update",entityType:"release",entityId:releaseMatch[1],outcome:"success"});
    return json({id:releaseMatch[1],title,release_type:type,status,release_date:date,description,cover_asset_id:coverAssetId,version:version+1,updated_at:now});
  }
  if (request.method === "DELETE" && releaseMatch) {
    const parsed=await readJson(request); if(parsed.error)return json({error:parsed.error},400);
    const version=Number(parsed.value?.version); if(!Number.isInteger(version)||version<1)return json({error:"invalid_version"},422);
    const guard="EXISTS (SELECT 1 FROM releases WHERE id=? AND version=?)";
    const results=await env.DB.batch([
      env.DB.prepare("UPDATE lyrics SET release_id=NULL,track_id=NULL WHERE release_id=? AND "+guard).bind(releaseMatch[1],releaseMatch[1],version),
      env.DB.prepare("DELETE FROM tracks WHERE release_id=? AND "+guard).bind(releaseMatch[1],releaseMatch[1],version),
      env.DB.prepare("DELETE FROM release_links WHERE release_id=? AND "+guard).bind(releaseMatch[1],releaseMatch[1],version),
      env.DB.prepare("DELETE FROM releases WHERE id=? AND version=?").bind(releaseMatch[1],version)
    ]);
    if(!results[3]?.meta?.changes)return json({error:"version_conflict_or_not_found"},409);
    await writeAudit(env,{actor:claims.email,action:"release.delete",entityType:"release",entityId:releaseMatch[1],outcome:"success"});
    return json({deleted:true});
  }
  if (request.method === "POST" && tracksMatch) {
    const parsed=await readJson(request); if(parsed.error)return json({error:parsed.error},400);
    const v=parsed.value||{},number=Number(v.track_number),title=typeof v.title==="string"?v.title.trim():"",status=String(v.status||"draft");
    const duration=v.duration_seconds==null||v.duration_seconds===""?null:Number(v.duration_seconds),notes=typeof v.notes==="string"?v.notes.slice(0,2000):"";
    if(!Number.isInteger(number)||number<1||number>999||!title||title.length>180||!TRACK_STATUSES.has(status)||(duration!==null&&(!Number.isInteger(duration)||duration<1||duration>7200)))return json({error:"invalid_track"},422);
    const id=crypto.randomUUID(),now=new Date().toISOString();
    try{await env.DB.prepare("INSERT INTO tracks (id,release_id,track_number,title,duration_seconds,status,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(id,tracksMatch[1],number,title,duration,status,notes,now,now).run();}
    catch{return json({error:"track_number_conflict_or_release_missing"},409);}
    await writeAudit(env,{actor:claims.email,action:"track.create",entityType:"track",entityId:id,outcome:"success"});
    return json({id,release_id:tracksMatch[1],track_number:number,title,duration_seconds:duration,status,notes,created_at:now,updated_at:now},201);
  }
  if (request.method === "PUT" && trackMatch) {
    const parsed=await readJson(request); if(parsed.error)return json({error:parsed.error},400);
    const v=parsed.value||{},number=Number(v.track_number),title=typeof v.title==="string"?v.title.trim():"",status=String(v.status||"draft");
    const duration=v.duration_seconds==null||v.duration_seconds===""?null:Number(v.duration_seconds),notes=typeof v.notes==="string"?v.notes.slice(0,2000):"";
    if(!Number.isInteger(number)||number<1||number>999||!title||title.length>180||!TRACK_STATUSES.has(status)||(duration!==null&&(!Number.isInteger(duration)||duration<1||duration>7200)))return json({error:"invalid_track"},422);
    const now=new Date().toISOString();
    try{const result=await env.DB.prepare("UPDATE tracks SET track_number=?,title=?,duration_seconds=?,status=?,notes=?,updated_at=? WHERE id=? AND release_id=?").bind(number,title,duration,status,notes,now,trackMatch[2],trackMatch[1]).run();if(!result.meta?.changes)return json({error:"track_not_found"},404);}
    catch{return json({error:"track_number_conflict"},409);}
    await writeAudit(env,{actor:claims.email,action:"track.update",entityType:"track",entityId:trackMatch[2],outcome:"success"});
    return json({id:trackMatch[2],release_id:trackMatch[1],track_number:number,title,duration_seconds:duration,status,notes,updated_at:now});
  }
  if (request.method === "DELETE" && trackMatch) {
    const results=await env.DB.batch([
      env.DB.prepare("UPDATE lyrics SET track_id=NULL WHERE track_id=? AND EXISTS (SELECT 1 FROM tracks WHERE id=? AND release_id=?)").bind(trackMatch[2],trackMatch[2],trackMatch[1]),
      env.DB.prepare("DELETE FROM tracks WHERE id=? AND release_id=?").bind(trackMatch[2],trackMatch[1])
    ]);
    if(!results[1]?.meta?.changes)return json({error:"track_not_found"},404);
    await writeAudit(env,{actor:claims.email,action:"track.delete",entityType:"track",entityId:trackMatch[2],outcome:"success"});
    return json({deleted:true});
  }
  return json({error:"not_found"},404);
}


const LYRIC_STATUSES = new Set(["draft","review","final"]);
async function handleLyrics(request, env, claims, url) {
 if(!env.DB)return json({error:"storage_not_configured"},503);
 const idMatch=url.pathname.match(/^\/api\/v1\/lyrics\/([a-f0-9-]{36})$/i);
 const versionsMatch=url.pathname.match(/^\/api\/v1\/lyrics\/([a-f0-9-]{36})\/versions$/i);
 if(request.method==="GET"&&url.pathname==="/api/v1/lyrics"){
  const result=await env.DB.prepare("SELECT id,title,release_id,track_id,status,notes,version,created_at,updated_at,length(body) AS body_length FROM lyrics ORDER BY updated_at DESC LIMIT 300").all();
  return json({lyrics:result.results||[]});
 }
 if(request.method==="GET"&&idMatch){
  const row=await env.DB.prepare("SELECT id,title,release_id,track_id,status,body,notes,version,created_at,updated_at FROM lyrics WHERE id=?").bind(idMatch[1]).first();
  return row?json({lyric:row}):json({error:"lyric_not_found"},404);
 }
 if(request.method==="GET"&&versionsMatch){
  const result=await env.DB.prepare("SELECT id,lyric_id,version,title,status,body,notes,created_at,created_by FROM lyric_versions WHERE lyric_id=? ORDER BY version DESC LIMIT 100").bind(versionsMatch[1]).all();
  return json({versions:result.results||[]});
 }
 if(!requireSameOrigin(request,env))return json({error:"origin_not_allowed"},403);
 if(request.method==="POST"&&url.pathname==="/api/v1/lyrics"){
  const parsed=await readJson(request);if(parsed.error)return json({error:parsed.error},400);
  const v=parsed.value||{},title=typeof v.title==="string"?v.title.trim():"",body=typeof v.body==="string"?v.body:"",status=String(v.status||"draft"),notes=typeof v.notes==="string"?v.notes.slice(0,5000):"",releaseId=typeof v.release_id==="string"&&v.release_id?v.release_id:null,trackId=typeof v.track_id==="string"&&v.track_id?v.track_id:null;
  if(!title||title.length>180||body.length>50000||!LYRIC_STATUSES.has(status))return json({error:"invalid_lyric"},422);
  let resolvedReleaseId=releaseId;
  if(trackId){
   const track=await env.DB.prepare("SELECT release_id FROM tracks WHERE id=?").bind(trackId).first();
   if(!track)return json({error:"track_not_found"},422);
   if(releaseId&&releaseId!==track.release_id)return json({error:"lyric_track_release_mismatch"},422);
   resolvedReleaseId=track.release_id;
  }else if(releaseId){
   const release=await env.DB.prepare("SELECT id FROM releases WHERE id=?").bind(releaseId).first();
   if(!release)return json({error:"release_not_found"},422);
  }
  const id=crypto.randomUUID(),now=new Date().toISOString();
  await env.DB.batch([
   env.DB.prepare("INSERT INTO lyrics (id,title,release_id,track_id,status,body,notes,version,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,1,?,?,?,?)").bind(id,title,resolvedReleaseId,trackId,status,body,notes,now,now,claims.email,claims.email),
   env.DB.prepare("INSERT INTO lyric_versions (id,lyric_id,version,title,status,body,notes,created_at,created_by) VALUES (?,?,1,?,?,?,?,?,?)").bind(crypto.randomUUID(),id,title,status,body,notes,now,claims.email),
   env.DB.prepare("INSERT INTO audit_log (id,actor_email,action,entity_type,entity_id,occurred_at,outcome) VALUES (?,?,'lyric.create','lyric',?,?,'success')").bind(crypto.randomUUID(),claims.email,id,now)
  ]);
  return json({id,title,release_id:resolvedReleaseId,track_id:trackId,status,body,notes,version:1,created_at:now,updated_at:now},201);
 }
 if(request.method==="DELETE"&&idMatch){
  const parsed=await readJson(request);if(parsed.error)return json({error:parsed.error},400);
  const version=Number(parsed.value?.version);
  if(!Number.isInteger(version)||version<1)return json({error:"invalid_version"},422);
  const now=new Date().toISOString();
  const results=await env.DB.batch([
   env.DB.prepare("DELETE FROM lyrics WHERE id=? AND version=?").bind(idMatch[1],version),
   env.DB.prepare("INSERT INTO audit_log (id,actor_email,action,entity_type,entity_id,occurred_at,outcome) SELECT ?,?,'lyric.delete','lyric',?,?,CASE WHEN changes()>0 THEN 'success' ELSE 'conflict' END").bind(crypto.randomUUID(),claims.email,idMatch[1],now)
  ]);
  if(!results[0]?.meta?.changes)return json({error:"version_conflict_or_not_found"},409);
  return json({deleted:true});
 }
 if(request.method==="PUT"&&idMatch){
  const parsed=await readJson(request);if(parsed.error)return json({error:parsed.error},400);
  const v=parsed.value||{},title=typeof v.title==="string"?v.title.trim():"",body=typeof v.body==="string"?v.body:"",status=String(v.status||"draft"),notes=typeof v.notes==="string"?v.notes.slice(0,5000):"",releaseId=typeof v.release_id==="string"&&v.release_id?v.release_id:null,trackId=typeof v.track_id==="string"&&v.track_id?v.track_id:null,version=Number(v.version);
  if(!title||title.length>180||body.length>50000||!LYRIC_STATUSES.has(status)||!Number.isInteger(version)||version<1)return json({error:"invalid_lyric"},422);
  let resolvedReleaseId=releaseId;
  if(trackId){
   const track=await env.DB.prepare("SELECT release_id FROM tracks WHERE id=?").bind(trackId).first();
   if(!track)return json({error:"track_not_found"},422);
   if(releaseId&&releaseId!==track.release_id)return json({error:"lyric_track_release_mismatch"},422);
   resolvedReleaseId=track.release_id;
  }else if(releaseId){
   const release=await env.DB.prepare("SELECT id FROM releases WHERE id=?").bind(releaseId).first();
   if(!release)return json({error:"release_not_found"},422);
  }
  const now=new Date().toISOString(),next=version+1;
  const result=await env.DB.batch([
   env.DB.prepare("UPDATE lyrics SET title=?,release_id=?,track_id=?,status=?,body=?,notes=?,version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=?").bind(title,resolvedReleaseId,trackId,status,body,notes,now,claims.email,idMatch[1],version),
   env.DB.prepare("INSERT INTO lyric_versions (id,lyric_id,version,title,status,body,notes,created_at,created_by) SELECT ?,id,?, ?,?,?,?, ?,? FROM lyrics WHERE id=? AND version=?").bind(crypto.randomUUID(),next,title,status,body,notes,now,claims.email,idMatch[1],next),
   env.DB.prepare("INSERT INTO audit_log (id,actor_email,action,entity_type,entity_id,occurred_at,outcome) SELECT ?,?,'lyric.update','lyric',?,?, 'success' WHERE EXISTS (SELECT 1 FROM lyrics WHERE id=? AND version=?)").bind(crypto.randomUUID(),claims.email,idMatch[1],now,idMatch[1],next)
  ]);
  if(!result[0]?.meta?.changes)return json({error:"version_conflict_or_not_found"},409);
  return json({id:idMatch[1],title,release_id:resolvedReleaseId,track_id:trackId,status,body,notes,version:next,updated_at:now});
 }
 return json({error:"not_found"},404);
}


const LINK_HOSTS = {
 spotify:["open.spotify.com"], youtube:["youtube.com","www.youtube.com","youtu.be"],
 youtube_music:["music.youtube.com"], apple_music:["music.apple.com"],
 amazon_music:["music.amazon.com"], soundcloud:["soundcloud.com","www.soundcloud.com"],
 deezer:["deezer.com","www.deezer.com"], tidal:["tidal.com","www.tidal.com"],
 audiomack:["audiomack.com","www.audiomack.com"]
};
async function handleReleaseLinks(request, env, claims, url) {
 const m=url.pathname.match(/^\/api\/v1\/catalog\/([a-f0-9-]{36})\/links(?:\/([a-f0-9-]{36}))?$/i);
 if(!m)return json({error:"not_found"},404);
 const releaseId=m[1],linkId=m[2]||null;
 if(request.method==="GET"&&!linkId){
  const result=await env.DB.prepare("SELECT id,release_id,platform,label,url,created_at,updated_at FROM release_links WHERE release_id=? ORDER BY platform,label").bind(releaseId).all();
  return json({links:result.results||[]});
 }
 if(!requireSameOrigin(request,env))return json({error:"origin_not_allowed"},403);
 if(request.method==="POST"&&!linkId){
  const parsed=await readJson(request);if(parsed.error)return json({error:parsed.error},400);
  const v=parsed.value||{},platform=String(v.platform||""),label=typeof v.label==="string"?v.label.trim().slice(0,100):"",raw=typeof v.url==="string"?v.url.trim():"";
  if(!Object.hasOwn(LINK_HOSTS,platform)&&platform!=="other")return json({error:"invalid_platform"},422);
  let parsedUrl;try{parsedUrl=new URL(raw)}catch{return json({error:"invalid_url"},422)}
  if(parsedUrl.protocol!=="https:"||parsedUrl.username||parsedUrl.password||raw.length>2048)return json({error:"invalid_url"},422);
  const allowed=LINK_HOSTS[platform];if(allowed&&!allowed.includes(parsedUrl.hostname.toLowerCase()))return json({error:"platform_host_mismatch"},422);
  const id=crypto.randomUUID(),now=new Date().toISOString();
  try{await env.DB.prepare("INSERT INTO release_links (id,release_id,platform,label,url,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(id,releaseId,platform,label,parsedUrl.toString(),now,now).run()}
  catch{return json({error:"duplicate_link_or_release_missing"},409)}
  await writeAudit(env,{actor:claims.email,action:"release_link.create",entityType:"release_link",entityId:id,outcome:"success"});
  return json({id,release_id:releaseId,platform,label,url:parsedUrl.toString(),created_at:now,updated_at:now},201);
 }
 if(request.method==="DELETE"&&linkId){
  const result=await env.DB.prepare("DELETE FROM release_links WHERE id=? AND release_id=?").bind(linkId,releaseId).run();
  if(!result.meta?.changes)return json({error:"link_not_found"},404);
  await writeAudit(env,{actor:claims.email,action:"release_link.delete",entityType:"release_link",entityId:linkId,outcome:"success"});
  return json({deleted:true});
 }
 return json({error:"method_not_allowed"},405);
}


async function handleTrackLinks(request, env, claims, url) {
  if (!env.DB) return json({error:"storage_not_configured"},503);
  const match=url.pathname.match(/^\/api\/v1\/tracks\/([a-f0-9-]{36})\/links(?:\/([a-f0-9-]{36}))?$/i);
  if(!match)return json({error:"not_found"},404);
  const trackId=match[1],linkId=match[2]||null;
  if(request.method==="GET"&&!linkId){
    const result=await env.DB.prepare("SELECT id,track_id,platform,label,url,created_at,updated_at FROM track_links WHERE track_id=? ORDER BY platform,label").bind(trackId).all();
    return json({links:result.results||[]});
  }
  if(!requireSameOrigin(request,env))return json({error:"origin_not_allowed"},403);
  if(request.method==="POST"&&!linkId){
    const parsed=await readJson(request);if(parsed.error)return json({error:parsed.error},400);
    const v=parsed.value||{},platform=String(v.platform||""),label=typeof v.label==="string"?v.label.trim().slice(0,100):"",raw=typeof v.url==="string"?v.url.trim():"";
    if(!Object.hasOwn(LINK_HOSTS,platform)&&platform!=="other")return json({error:"invalid_platform"},422);
    let parsedUrl;try{parsedUrl=new URL(raw)}catch{return json({error:"invalid_url"},422)}
    if(parsedUrl.protocol!=="https:"||parsedUrl.username||parsedUrl.password||raw.length>2048)return json({error:"invalid_url"},422);
    const allowed=LINK_HOSTS[platform];if(allowed&&!allowed.includes(parsedUrl.hostname.toLowerCase()))return json({error:"platform_host_mismatch"},422);
    const id=crypto.randomUUID(),now=new Date().toISOString();
    try{await env.DB.prepare("INSERT INTO track_links (id,track_id,platform,label,url,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(id,trackId,platform,label,parsedUrl.toString(),now,now).run()}
    catch{return json({error:"duplicate_link_or_track_missing"},409)}
    await writeAudit(env,{actor:claims.email,action:"track_link.create",entityType:"track_link",entityId:id,outcome:"success"});
    return json({id,track_id:trackId,platform,label,url:parsedUrl.toString(),created_at:now,updated_at:now},201);
  }
  if(request.method==="DELETE"&&linkId){
    const result=await env.DB.prepare("DELETE FROM track_links WHERE id=? AND track_id=?").bind(linkId,trackId).run();
    if(!result.meta?.changes)return json({error:"link_not_found"},404);
    await writeAudit(env,{actor:claims.email,action:"track_link.delete",entityType:"track_link",entityId:linkId,outcome:"success"});
    return json({deleted:true});
  }
  return json({error:"method_not_allowed"},405);
}


async function handleBackup(request,env){
 if(request.method!=="GET")return json({error:"method_not_allowed"},405);
 if(!env.DB)return json({error:"storage_not_configured"},503);
 const names=["releases","tracks","release_links","track_links","lyrics","lyric_versions","editorial_items","drafts","assets","audit_log"];
 const backup={format:"rmx-studio-backup",version:1,created_at:new Date().toISOString(),included_tables:names,assets_binary_included:false,restore_supported:false,tables:{}};
 // Fail the export if any expected table is missing. A partial backup must never look complete.
 for(const name of names){
  const result=await env.DB.prepare("SELECT * FROM "+name).all();
  backup.tables[name]=result.results||[];
 }
 return new Response(JSON.stringify(backup,null,2),{status:200,headers:{"Content-Type":"application/json; charset=utf-8","Content-Disposition":"attachment; filename=rmx-studio-backup.json","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}


async function handleOfficialCatalogImport(request, env, claims) {
  if (request.method !== "POST") return json({error:"method_not_allowed"},405);
  if (!env.DB || !requireSameOrigin(request,env)) return json({error:"origin_not_allowed"},403);
  const parsed=await readJson(request,100000);
  if(parsed.error) return json({error:parsed.error},parsed.error==="payload_too_large"?413:400);
  const releases=parsed.value?.releases;
  if(!Array.isArray(releases)||releases.length!==21) return json({error:"invalid_catalog_dataset"},422);
  const now=new Date().toISOString();
  let created=0, matched=0, tracksAdded=0, linksAdded=0;
  for(const item of releases) {
    const title=String(item.title||"").trim();
    const type=String(item.release_type||"");
    if(!title||!RELEASE_TYPES.has(type)||!Array.isArray(item.tracks)) return json({error:"invalid_release_record"},422);
    let release=await env.DB.prepare("SELECT id FROM releases WHERE title=? AND release_type=? ORDER BY created_at LIMIT 1").bind(title,type).first();
    if(!release) {
      const id=crypto.randomUUID();
      await env.DB.prepare("INSERT INTO releases (id,title,release_type,status,description,version,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,'released','',1,?,?,?,?)").bind(id,title,type,now,now,claims.email,claims.email).run();
      release={id}; created++;
    } else matched++;
    const tracks=Array.isArray(item.tracks)?item.tracks:[];
    for(let i=0;i<tracks.length;i++) {
      const t=tracks[i], trackTitle=String(t.name||"").trim(), trackUrl=String(t.url||"").trim();
      if(!trackTitle) continue;
      const existing=await env.DB.prepare("SELECT id FROM tracks WHERE release_id=? AND track_number=?").bind(release.id,i+1).first();
      if(!existing) {
        await env.DB.prepare("INSERT INTO tracks (id,release_id,track_number,title,status,notes,created_at,updated_at) VALUES (?,?,?,?,'final','',?,?)").bind(crypto.randomUUID(),release.id,i+1,trackTitle,now,now).run();
        tracksAdded++;
      }
      if(trackUrl && /^https:\/\//i.test(trackUrl)) {
        const has=await env.DB.prepare("SELECT id FROM release_links WHERE release_id=? AND platform='other' AND url=?").bind(release.id,trackUrl).first();
        if(!has) {
          await env.DB.prepare("INSERT INTO release_links (id,release_id,platform,label,url,created_at,updated_at) VALUES (?,?,'other',?,?,?,?)").bind(crypto.randomUUID(),release.id,trackTitle,trackUrl,now,now).run();
          linksAdded++;
        }
      }
    }
    const links=item.links||{};
    const platformMap={youtube:"youtube",spotify:"spotify",amazon:"amazon_music",apple:"apple_music",soundcloud:"soundcloud",audiomack:"other"};
    for(const [key,platform] of Object.entries(platformMap)) {
      const link=String(links[key]||"").trim();
      if(!link||!/^https:\/\//i.test(link)) continue;
      const has=await env.DB.prepare("SELECT id FROM release_links WHERE release_id=? AND platform=? AND url=?").bind(release.id,platform,link).first();
      if(!has) {
        await env.DB.prepare("INSERT INTO release_links (id,release_id,platform,label,url,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(crypto.randomUUID(),release.id,platform,key,link,now,now).run();
        linksAdded++;
      }
    }
  }
  await writeAudit(env,{actor:claims.email,action:"catalog.official_import",entityType:"catalog",entityId:"official",outcome:"success"});
  const totals=await env.DB.prepare("SELECT COUNT(*) AS releases,(SELECT COUNT(*) FROM tracks) AS tracks FROM releases").first();
  return json({success:true,created,matched,tracks_added:tracksAdded,links_added:linksAdded,totals});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // No unauthenticated OPTIONS shortcut: the Worker is private and Access
    // must protect every request. The UI will use same-origin requests.
    const claims = await verifyAccessJwt(request, env);
    if (!claims) return json({ error: "unauthorized" }, 401);
    if (!isAllowedEmail(claims.email, env)) return json({ error: "forbidden" }, 403);

    if (url.pathname === "/api/v1/catalog/import-official") { try { return await handleOfficialCatalogImport(request, env, claims); } catch (error) { console.error("official_catalog_import_failed", String(error?.message || error)); return json({error:"import_failed"},500); } }
    if (url.pathname === "/api/v1/backup") {
      try { return await handleBackup(request, env); }
      catch { return json({ error: "backup_failed" }, 500); }
    }
    if (request.method === "GET" && url.pathname === "/api/v1/session") {
      return json({ authenticated: true, user: { email: claims.email, name: claims.name || "" } });
    }
    if (url.pathname === "/api/v1/assets" || /^\/api\/v1\/assets\//.test(url.pathname)) {
      try { return await handleAssets(request, env, claims, url); }
      catch { return json({ error: "internal_error" }, 500); }
    }
    if (url.pathname === "/api/v1/editorial" || /^\/api\/v1\/editorial\//.test(url.pathname)) {
      try { return await handleEditorial(request, env, claims, url); }
      catch { return json({ error: "internal_error" }, 500); }
    }
    if (url.pathname === "/api/v1/lyrics" || /^\/api\/v1\/lyrics\//.test(url.pathname)) {
      try { return await handleLyrics(request, env, claims, url); }
      catch { return json({ error: "internal_error" }, 500); }
    }
    if (/^\/api\/v1\/catalog\/[a-f0-9-]{36}\/links(?:\/[a-f0-9-]{36})?$/i.test(url.pathname)) {
      try { return await handleReleaseLinks(request, env, claims, url); }
      catch { return json({ error: "internal_error" }, 500); }
    }
    if (/^\/api\/v1\/tracks\/([a-f0-9-]{36})\/links(?:\/([a-f0-9-]{36}))?$/i.test(url.pathname)) {
      try { return await handleTrackLinks(request, env, claims, url); }
      catch { return json({ error: "internal_error" }, 500); }
    }
    if (url.pathname === "/api/v1/catalog" || /^\/api\/v1\/catalog\//.test(url.pathname)) {
      try { return await handleCatalog(request, env, claims, url); }
      catch { return json({ error: "internal_error" }, 500); }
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
