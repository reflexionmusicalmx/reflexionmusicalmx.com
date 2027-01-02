import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "./[[path]].js";

function binding(name, calls) {
  return {
    async fetch(request) {
      calls.push({ name, url: request.url, method: request.method });
      return Response.json({ worker: name, path: new URL(request.url).pathname });
    },
  };
}

test("Preview fails closed when its dedicated binding is absent", async () => {
  const calls = [];
  const response = await onRequest({
    request: new Request("https://preview.example/api/v1/catalog"),
    env: { RMX_ENV: "preview", RMX_API: binding("production", calls) },
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "preview_api_binding_not_configured" });
  assert.equal(calls.length, 0, "must never fall back to production");
});

test("Preview routes only to RMX_API_PREVIEW", async () => {
  const calls = [];
  const response = await onRequest({
    request: new Request("https://preview.example/api/v1/catalog?limit=5"),
    env: {
      RMX_ENV: "preview",
      RMX_API: binding("production", calls),
      RMX_API_PREVIEW: binding("preview", calls),
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { worker: "preview", path: "/api/v1/catalog" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "preview");
  assert.equal(new URL(calls[0].url).search, "?limit=5");
});

test("Production continues to route to the existing RMX_API binding", async () => {
  const calls = [];
  const response = await onRequest({
    request: new Request("https://studio.example/api/v1/session"),
    env: { RMX_API: binding("production", calls) },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { worker: "production", path: "/api/v1/session" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "production");
});
