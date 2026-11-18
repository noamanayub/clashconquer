import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { DEFAULT_APPEARANCE, DEFAULT_PREFERENCES } from "@clash/shared";

const config = readConfig({ ...process.env, NODE_ENV: "test" });
const { app, prisma } = buildApp(config);
const unique = randomUUID().slice(0, 8);
const email = `phase1-${unique}@example.test`,
  password = "A-long-test-password-1";
let userId = "";
let csrf = "";
const cookies: Record<string, string> = {};
function merge(response: { cookies: { name: string; value: string }[] }) {
  for (const cookie of response.cookies) cookies[cookie.name] = cookie.value;
}
const headers = () => ({ origin: config.APP_ORIGIN, "x-csrf-token": csrf });
before(async () => {
  await app.ready();
});
after(async () => {
  if (userId) await prisma.user.delete({ where: { id: userId } });
  await app.close();
});

test("phase 1 account, session, CSRF, revision and persistence flow", async () => {
  let response = await app.inject({ url: "/api/v1/auth/csrf" });
  assert.equal(response.statusCode, 200);
  merge(response);
  csrf = response.json().data.csrf;
  response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    cookies,
    payload: { email, password, username: `hero_${unique}` },
  });
  assert.equal(response.statusCode, 403);
  response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    cookies,
    headers: headers(),
    payload: { email, password, username: `hero_${unique}` },
  });
  assert.equal(response.statusCode, 201, response.body);
  merge(response);
  csrf = response.json().data.csrf;
  userId = response.json().data.profile.id;
  assert.equal(response.json().data.profile.email, email);
  assert.equal(response.json().data.profile.passwordHash, undefined);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assert.ok(user.passwordHash.startsWith("scrypt$"));
  assert.ok(!user.passwordHash.includes(password));
  response = await app.inject({ url: "/api/v1/me", cookies });
  assert.equal(response.statusCode, 200);
  const oldCookies = { ...cookies },
    oldCsrf = csrf;
  response = await app.inject({
    method: "PATCH",
    url: "/api/v1/me/appearance",
    cookies,
    headers: headers(),
    payload: {
      expectedRevision: 0,
      appearance: { ...DEFAULT_APPEARANCE, cape: "azure" },
    },
  });
  assert.equal(response.statusCode, 200, response.body);
  response = await app.inject({
    method: "PATCH",
    url: "/api/v1/me/appearance",
    cookies,
    headers: headers(),
    payload: { expectedRevision: 0, appearance: DEFAULT_APPEARANCE },
  });
  assert.equal(response.statusCode, 409);
  response = await app.inject({
    method: "PATCH",
    url: "/api/v1/me/appearance",
    cookies,
    headers: headers(),
    payload: {
      expectedRevision: 1,
      appearance: { ...DEFAULT_APPEARANCE, cape: "cheat" },
    },
  });
  assert.equal(response.statusCode, 422);
  response = await app.inject({
    method: "PATCH",
    url: "/api/v1/me/preferences",
    cookies,
    headers: headers(),
    payload: {
      expectedRevision: 0,
      preferences: { ...DEFAULT_PREFERENCES, volume: 25, reducedMotion: true },
    },
  });
  assert.equal(response.statusCode, 200, response.body);
  response = await app.inject({
    method: "PATCH",
    url: "/api/v1/me/preferences",
    cookies,
    headers: { ...headers(), origin: "https://other.example" },
    payload: { expectedRevision: 1, preferences: DEFAULT_PREFERENCES },
  });
  assert.equal(response.statusCode, 403);
  response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/refresh",
    cookies,
    headers: headers(),
  });
  assert.equal(response.statusCode, 200, response.body);
  merge(response);
  response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/refresh",
    cookies: oldCookies,
    headers: { origin: config.APP_ORIGIN, "x-csrf-token": oldCsrf },
  });
  assert.equal(response.statusCode, 401);
  const activeCookies = { ...cookies };
  response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/logout",
    cookies,
    headers: headers(),
  });
  assert.equal(response.statusCode, 200, response.body);
  response = await app.inject({ url: "/api/v1/me", cookies: activeCookies });
  assert.equal(response.statusCode, 401);
  response = await app.inject({ url: "/api/v1/auth/csrf" });
  merge(response);
  csrf = response.json().data.csrf;
  response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    cookies,
    headers: headers(),
    payload: { email, password: "wrong" },
  });
  assert.equal(response.statusCode, 401);
  response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    cookies,
    headers: headers(),
    payload: { email, password },
  });
  assert.equal(response.statusCode, 200, response.body);
  merge(response);
  csrf = response.json().data.csrf;
  assert.equal(response.json().data.profile.appearance.cape, "azure");
  assert.equal(response.json().data.profile.preferences.volume, 25);
  response = await app.inject({ url: "/api/v1/me", cookies });
  assert.equal(response.json().data.appearanceRevision, 1);
  const priorSession = { ...cookies };
  response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    cookies,
    headers: headers(),
    payload: { email, password },
  });
  assert.equal(response.statusCode, 200, response.body);
  merge(response);
  csrf = response.json().data.csrf;
  response = await app.inject({ url: "/api/v1/me", cookies: priorSession });
  assert.equal(response.statusCode, 401);
});
test("manifest honestly exposes the phase 2 capabilities", async () => {
  const response = await app.inject({ url: "/api/v1/content/manifest" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().data.capabilities, {
    localExploration: false,
    multiplayer: true,
    inventory: false,
    combat: false,
  });
  const asset = response.json().data.assets[0];
  const bytes = readFileSync("apps/client/public/assets/wayfarer-v1.glb");
  assert.equal(asset.sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(bytes.toString("ascii", 0, 4), "glTF");
  const json = JSON.parse(
    bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString("utf8"),
  );
  assert.deepEqual(
    json.animations.map((clip: { name: string }) => clip.name),
    ["Idle", "Walk", "Run", "Jump", "Dodge"],
  );
});
test("unsafe configuration cannot silently start in production", () => {
  assert.throws(() => readConfig({ ...process.env, JWT_SECRET: "short" }));
  assert.throws(() =>
    readConfig({
      ...process.env,
      NODE_ENV: "production",
      APP_ORIGIN: "http://localhost:5173",
    }),
  );
});
test("production session-related cookie has required security flags", async () => {
  const { app: productionApp } = buildApp({
    ...config,
    NODE_ENV: "production",
    APP_ORIGIN: "https://game.example.test",
  });
  try {
    const response = await productionApp.inject({ url: "/api/v1/auth/csrf" });
    assert.equal(response.statusCode, 200);
    const header = response.headers["set-cookie"];
    assert.equal(typeof header, "string");
    assert.match(String(header), /HttpOnly/);
    assert.match(String(header), /Secure/);
    assert.match(String(header), /SameSite=Strict/);
  } finally {
    await productionApp.close();
  }
});
