import { test } from "node:test";
import assert from "node:assert/strict";
import { api, ApiError } from "../api.ts";

test("safe reads recover from a restart and non-JSON proxy failure", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (calls === 1) throw new TypeError("Connection refused");
    if (calls === 2) return new Response("Proxy unavailable", { status: 500 });
    return Response.json({ data: { ready: true } });
  });
  assert.deepEqual(await api("/auth/csrf"), { ready: true });
  assert.equal(calls, 3);
});
test("mutations are never replayed and plain-text proxy errors are readable", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Response("Proxy unavailable", { status: 502 }); });
  await assert.rejects(api("/inventory", { method: "POST" }), (e: unknown) => e instanceof ApiError && e.code === "SERVER_UNAVAILABLE");
  assert.equal(calls, 1);
});
test("aborting a read cancels the restart backoff without another request", async (t) => {
  let calls = 0;
  const controller = new AbortController();
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Response("Offline", { status: 503 }); });
  const pending = api("/auth/csrf", { signal: controller.signal });
  setTimeout(() => controller.abort(), 25);
  await assert.rejects(pending, (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  assert.equal(calls, 1);
});
