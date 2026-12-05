// The Cloudflare proxy in front of the web app. Read-only, and well under its rate limits.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client, expect } from "../lib/client.mjs";
import { config } from "../lib/config.mjs";

const proxy = new Client(config.ifind);
const hosts = config.origins.map((o) => new URL(o).hostname);

describe("web proxy", () => {
  it("balances across exactly the origins in IFIND_ORIGINS, none of them tripped", async () => {
    const r = expect(await proxy.get("/__proxy/health"), 200);
    assert.deepEqual(r.data.backends.map((b) => new URL(b.url).hostname).sort(), [...hosts].sort(), "proxy ORIGINS and IFIND_ORIGINS differ");
    assert.deepEqual(r.data.backends.filter((b) => b.open).map((b) => b.url), [], "circuit breaker open");
  });

  it("names the origin that served a request", async () => {
    const r = expect(await proxy.get("/api/version"), 200);
    assert.ok(hosts.includes(r.headers.get("x-served-by")), `x-served-by: ${r.headers.get("x-served-by")}`);
    assert.ok(r.headers.get("x-request-id"));
  });

  it("keeps a browser on the origin that served its page, and its assets load", async () => {
    const browser = new Client(config.ifind);
    const page = expect(await browser.get("/user"), 200);
    assert.ok(browser.jar.has("ifind_o"), "no sticky cookie on HTML");
    const asset = page.text.match(/\/_next\/static\/[^"'\\ ]+\.js/)?.[0];
    assert.ok(asset);
    expect(await browser.get(asset), 200);
  });

  it("redirects stay on the public host", async () => {
    const r = expect(await proxy.get("/employer/profile"), [302, 307]);
    assert.equal(new URL(r.headers.get("location"), config.ifind).host, new URL(config.ifind).host);
  });

  it("blocks cross-site writes at the edge", async () => {
    expect(await proxy.post("/api/auth/logout", {}, { headers: { origin: "https://evil.example" } }), 403);
  });

  it("a same-site write reaches the origin (the Origin header is accepted there too)", async () => {
    expect(await proxy.post("/api/auth/logout", {}, { headers: { origin: config.ifind } }), 200);
  });

  it("serves a signed-out API refusal unchanged", async () => {
    expect(await proxy.get("/api/auth/me"), 401);
  });
});

describe("resume extractor proxy", { skip: config.extractorProxy ? false : "RESUME_PROXY_URL not set (not deployed)" }, () => {
  const client = new Client(config.extractorProxy);
  it("refuses callers without the client secret", async () => {
    expect(await client.post("/extract", {}), 401);
  });
  it("answers 404 for other paths when authorised", { skip: config.proxySecret ? false : "RESUME_PROXY_SECRET not set" }, async () => {
    expect(await client.get("/nope", { headers: { "x-proxy-secret": config.proxySecret } }), 404);
  });
});
