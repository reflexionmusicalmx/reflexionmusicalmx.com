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
