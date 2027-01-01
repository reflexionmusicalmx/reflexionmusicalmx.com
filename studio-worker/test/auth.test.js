import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = {
  ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com",
  ACCESS_AUD: "test-audience",
  ALLOWED_EMAILS: "admin@example.com",
  APP_ORIGIN: "https://studio.example.com",
};

test("rejects requests without a Cloudflare Access JWT", async () => {
  const paths = [
    "/api/v1/session",
    "/api/v1/drafts",
    "/api/v1/catalog",
    "/api/v1/tracks/123e4567-e89b-42d3-a456-426614174000/links",
    "/api/v1/lyrics",
    "/api/v1/editorial",
    "/api/v1/assets",
    "/api/v1/backup",
  ];

  for (const path of paths) {
    const response = await worker.fetch(
      new Request("https://worker.example.com" + path),
      env,
    );
    assert.equal(response.status, 401, path + " must require Access authentication");
    assert.deepEqual(await response.json(), { error: "unauthorized" });
  }
});

test("rejects OPTIONS without an Access JWT (no unauthenticated preflight bypass)", async () => {
  const response = await worker.fetch(
    new Request("https://worker.example.com/api/v1/session", { method: "OPTIONS" }),
    env,
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
});

test("rejects malformed Access JWTs without reaching application routes", async () => {
  const response = await worker.fetch(
    new Request("https://worker.example.com/api/v1/session", {
      headers: { "Cf-Access-Jwt-Assertion": "not-a-jwt" },
    }),
    env,
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
});

test("enforces allowlist, same-origin writes, and draft input validation with a valid Access JWT", async () => {
  const encoder = new TextEncoder();
  const toBase64Url = (value) => Buffer.from(value).toString("base64url");
  const keyPair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const kid = "rmx-test-" + crypto.randomUUID();
  const publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    assert.match(String(input), /\/cdn-cgi\/access\/certs$/);
    return new Response(JSON.stringify({ keys: [{ ...publicJwk, kid, alg: "RS256", use: "sig" }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const makeToken = async (email, overrides = {}) => {
    const header = toBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT", kid }));
    const now = Math.floor(Date.now() / 1000);
    const claims = toBase64Url(JSON.stringify({
      iss: "https://example.cloudflareaccess.com",
      aud: ["test-audience"],
      exp: now + 300,
      iat: now,
      email,
      email_verified: true,
      ...overrides,
    }));
    const signingInput = header + "." + claims;
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keyPair.privateKey, encoder.encode(signingInput));
    return signingInput + "." + toBase64Url(signature);
  };

  try {
    const envWithDb = { ...env, DB: {} };
    const deniedToken = await makeToken("intruder@example.com");
    const denied = await worker.fetch(new Request("https://worker.example.com/api/v1/session", {
      headers: { "Cf-Access-Jwt-Assertion": deniedToken },
    }), env);
    assert.equal(denied.status, 403);
    assert.deepEqual(await denied.json(), { error: "forbidden" });

    const expiredToken = await makeToken("admin@example.com", { exp: Math.floor(Date.now() / 1000) - 60 });
    const expired = await worker.fetch(new Request("https://worker.example.com/api/v1/session", {
      headers: { "Cf-Access-Jwt-Assertion": expiredToken },
    }), env);
    assert.equal(expired.status, 401);
    assert.deepEqual(await expired.json(), { error: "unauthorized" });

    const wrongAudienceToken = await makeToken("admin@example.com", { aud: ["different-audience"] });
    const wrongAudience = await worker.fetch(new Request("https://worker.example.com/api/v1/session", {
      headers: { "Cf-Access-Jwt-Assertion": wrongAudienceToken },
    }), env);
    assert.equal(wrongAudience.status, 401);
    assert.deepEqual(await wrongAudience.json(), { error: "unauthorized" });

    const previewAudienceEnv = { ...env, ACCESS_AUDS: "preview-audience" };
    const previewAudienceToken = await makeToken("admin@example.com", { aud: ["preview-audience"] });
    const previewAudience = await worker.fetch(new Request("https://worker.example.com/api/v1/session", {
      headers: { "Cf-Access-Jwt-Assertion": previewAudienceToken },
    }), previewAudienceEnv);
    assert.equal(previewAudience.status, 200);
    assert.deepEqual(await previewAudience.json(), { authenticated: true, user: { email: "admin@example.com", name: "" } });

    const productionAudienceWithPreviewConfigured = await worker.fetch(new Request("https://worker.example.com/api/v1/session", {
      headers: { "Cf-Access-Jwt-Assertion": await makeToken("admin@example.com") },
    }), previewAudienceEnv);
    assert.equal(productionAudienceWithPreviewConfigured.status, 200);

    const allowedToken = await makeToken("admin@example.com");
    const wrongOrigin = await worker.fetch(new Request("https://worker.example.com/api/v1/drafts", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": allowedToken,
        "Origin": "https://attacker.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "Prueba", body: "Contenido" }),
    }), envWithDb);
    assert.equal(wrongOrigin.status, 403);
    assert.deepEqual(await wrongOrigin.json(), { error: "origin_not_allowed" });

    // A preview origin may be explicitly added without weakening the existing origin check.
    const previewEnv = { ...envWithDb, APP_ORIGINS: "https://8cd9f8ec.rmx-studio-pages.pages.dev" };
    const previewOrigin = await worker.fetch(new Request("https://worker.example.com/api/v1/drafts", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": allowedToken,
        "Origin": "https://8cd9f8ec.rmx-studio-pages.pages.dev",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "   ", body: "Contenido" }),
    }), previewEnv);
    assert.equal(previewOrigin.status, 422);
    assert.deepEqual(await previewOrigin.json(), { error: "invalid_draft" });

    const productionOrigin = await worker.fetch(new Request("https://worker.example.com/api/v1/drafts", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": allowedToken,
        "Origin": "https://studio.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "   ", body: "Contenido" }),
    }), previewEnv);
    assert.equal(productionOrigin.status, 422);
    assert.deepEqual(await productionOrigin.json(), { error: "invalid_draft" });

    const invalidDraft = await worker.fetch(new Request("https://worker.example.com/api/v1/drafts", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": allowedToken,
        "Origin": "https://studio.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "   ", body: "Contenido" }),
    }), envWithDb);
    assert.equal(invalidDraft.status, 422);
    assert.deepEqual(await invalidDraft.json(), { error: "invalid_draft" });

    const unsupportedType = await worker.fetch(new Request("https://worker.example.com/api/v1/drafts", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": allowedToken,
        "Origin": "https://studio.example.com",
        "Content-Type": "text/plain",
      },
      body: "no es JSON",
    }), envWithDb);
    assert.equal(unsupportedType.status, 415);
    assert.deepEqual(await unsupportedType.json(), { error: "unsupported_media_type" });

    const invalidRelease = await worker.fetch(new Request("https://worker.example.com/api/v1/catalog", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": allowedToken,
        "Origin": "https://studio.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "Lanzamiento de prueba", release_type: "compilation", status: "draft" }),
    }), envWithDb);
    assert.equal(invalidRelease.status, 422);
    assert.deepEqual(await invalidRelease.json(), { error: "invalid_release" });

    const invalidTrack = await worker.fetch(new Request("https://worker.example.com/api/v1/catalog/123e4567-e89b-42d3-a456-426614174000/tracks", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": allowedToken,
        "Origin": "https://studio.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ track_number: 0, title: "Pista de prueba", status: "draft" }),
    }), envWithDb);
    assert.equal(invalidTrack.status, 422);
    assert.deepEqual(await invalidTrack.json(), { error: "invalid_track" });

    const invalidLyric = await worker.fetch(new Request("https://worker.example.com/api/v1/lyrics", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": allowedToken,
        "Origin": "https://studio.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "", body: "Letra de prueba", status: "draft" }),
    }), envWithDb);
    assert.equal(invalidLyric.status, 422);
    assert.deepEqual(await invalidLyric.json(), { error: "invalid_lyric" });

    const invalidEditorialKind = await worker.fetch(new Request("https://worker.example.com/api/v1/editorial", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": allowedToken,
        "Origin": "https://studio.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ kind: "unknown", title: "Prueba", body: "Contenido", status: "draft" }),
    }), envWithDb);
    assert.equal(invalidEditorialKind.status, 422);
    assert.deepEqual(await invalidEditorialKind.json(), { error: "invalid_editorial_item" });

    const invalidPublishDate = await worker.fetch(new Request("https://worker.example.com/api/v1/editorial", {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": allowedToken,
        "Origin": "https://studio.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ kind: "reflection", title: "Prueba", body: "Contenido", status: "draft", publish_at: "fecha-inventada" }),
    }), envWithDb);
    assert.equal(invalidPublishDate.status, 422);
    assert.deepEqual(await invalidPublishDate.json(), { error: "invalid_publish_at" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
