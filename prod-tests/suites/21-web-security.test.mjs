// Every API route refuses what it should. Nothing here creates data (a few rate-limit counters aside).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client, expect, pool } from "../lib/client.mjs";
import { config, skipUnless } from "../lib/config.mjs";
import { discoverRoutes, PUBLIC_ROUTES } from "../lib/routes.mjs";

const web = new Client(config.web);
const routes = discoverRoutes();
const guarded = routes.filter((r) => !PUBLIC_ROUTES.has(`${r.method} ${r.route}`));

async function sweep(client) {
  const bad = await pool(guarded, 5, async ({ method, route, path }) => {
    const r = await client.request(path, { method, json: method === "GET" ? undefined : {} });
    return [401, 403].includes(r.status) ? null : `${method} ${route} -> ${r.status} ${r.text.slice(0, 80)}`;
  });
  return bad.filter(Boolean);
}

describe(`access control: ${guarded.length} protected API routes`, () => {
  it("route discovery found the app's routes", () => {
    assert.ok(routes.length > 100, `only ${routes.length} found`);
    const known = new Set(routes.map((r) => `${r.method} ${r.route}`));
    const stale = [...PUBLIC_ROUTES].filter((r) => !known.has(r));
    assert.deepEqual(stale, [], "PUBLIC_ROUTES lists routes that no longer exist");
  });

  it("all of them refuse a signed-out caller", { timeout: 600_000 }, async () => {
    assert.deepEqual(await sweep(web), []);
  });

  it("all of them refuse forged session cookies", { timeout: 600_000 }, async () => {
    const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${Buffer.from(
      '{"userId":"000000000000000000000000","moderatorId":"000000000000000000000000","employerId":"000000000000000000000000","role":"moderator","isVerified":true}',
    ).toString("base64url")}.`;
    const forged = new Client(config.web, { headers: { cookie: `ifind_token=${unsigned}; ifind_emp_token=${unsigned}; ifind_mod_token=${unsigned}` } });
    assert.deepEqual(await sweep(forged), []);
  });
});

describe("cross-site requests and oversized bodies", () => {
  it("cross-site writes are blocked", async () => {
    expect(await web.post("/api/auth/logout", {}, { headers: { origin: "https://evil.example" } }), 403);
    expect(await web.post("/api/auth/logout", {}, { headers: { "sec-fetch-site": "cross-site" } }), 403);
  });

  it("oversized API bodies are refused", async () => {
    expect(await web.post("/api/chat/sessions", { pad: "a".repeat(3 * 1024 * 1024) }), 413);
  });
});

describe("sign-in and sign-up validation", () => {
  for (const [name, path, id] of [
    ["student", "/api/auth/login", "identifier"],
    ["employer", "/api/employer/auth/login", "email"],
    ["moderator", "/api/moderator/auth/login", "email"],
  ]) {
    it(`${name} login rejects empty and wrong credentials`, async () => {
      expect(await web.post(path, {}), 400);
      expect(await web.post(path, { [id]: `nobody-${Date.now()}@${config.emailDomain}`, password: "Wrong-Passw0rd-123" }), [401, 429]);
    });
  }

  // Registration allows 10 attempts an hour per address, so 429 is also a pass here
  it("student sign-up rejects a bad username and a weak password", async () => {
    const base = { name: "Prod Test", email: `invalid@${config.emailDomain}` };
    expect(await web.post("/api/auth/register", { ...base, username: "Bad Name!", password: "Xk9mQ2vLp8Rt" }), [400, 429]);
    expect(await web.post("/api/auth/register", { ...base, username: "prodtest_weak", password: "Password1" }), [400, 429]);
  });

  it("LinkedIn sign-in redirects to LinkedIn with the app's callback", async () => {
    const r = expect(await web.get("/api/auth/linkedin"), [302, 307], "is LINKEDIN_CLIENT_ID set?");
    const target = new URL(r.headers.get("location"));
    assert.equal(target.hostname, "www.linkedin.com");
    assert.match(target.searchParams.get("redirect_uri") ?? "", /^https:\/\/.+\/api\/auth\/linkedin\/callback$/);
  });
});

describe("secret-protected endpoints", () => {
  it("the reminder cron refuses callers without the secret", async () => {
    expect(await web.get("/api/cron/campus-reminders"), [401, 503]);
    expect(await web.get("/api/cron/campus-reminders", { headers: { "x-cron-secret": "wrong" } }), [401, 503]);
  });

  it("the deep health check looks like it does not exist without the secret", async () => {
    expect(await web.get("/api/health/deep"), 404);
    expect(await web.get("/api/health/deep", { headers: { "x-health-secret": "x".repeat(32) } }), 404);
  });

  it("the reminder cron runs with the secret", skipUnless(config.write && config.cronSecret, "needs --write and CRON_SECRET"), async () => {
    const r = expect(await web.get("/api/cron/campus-reminders", { headers: { "x-cron-secret": config.cronSecret }, timeout: 120_000 }), 200);
    assert.equal(r.data.success, true);
  });
});
