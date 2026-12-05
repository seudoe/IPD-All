// Everything a signed-out visitor can see. Read-only.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client, expect } from "../lib/client.mjs";
import { config } from "../lib/config.mjs";
import { FAKE_ID } from "../lib/samples.mjs";

const web = new Client(config.web);

/** Ids of public listings, taken from the slugs on /internships. */
async function listedIds() {
  const { text } = expect(await web.get("/internships"), 200);
  return [...new Set([...text.matchAll(/href="\/internships\/([^"?#]*?([a-f\d]{24}))"/g)].map((m) => `${m[1]}|${m[2]}`))].map((x) => {
    const [slug, id] = x.split("|");
    return { slug, id };
  });
}

describe("public pages", () => {
  for (const path of [
    "/user", "/user/login", "/user/register", "/employer", "/employer/login", "/employer/register",
    "/moderator/login", "/moderator/register", "/internships", "/privacy-policy", "/phone",
  ]) {
    it(`GET ${path} renders`, async () => {
      const r = expect(await web.get(path), 200);
      assert.match(r.headers.get("content-type"), /text\/html/);
      assert.match(r.text, /<title>[^<]+<\/title>/);
      assert.equal(/Application error|Internal Server Error/i.test(r.text.replace(/<script[\s\S]*?<\/script>/g, "")), false, "page shows an error");
    });
  }

  it("the root path leads somewhere that works", async () => {
    let r = await web.get("/");
    for (let i = 0; i < 3 && r.status >= 300 && r.status < 400; i++) r = await web.get(new URL(r.headers.get("location"), config.web).href);
    expect(r, 200);
  });

  it("the JavaScript and CSS referenced by the landing page load", async () => {
    const { text } = await web.get("/user");
    const assets = [...new Set(text.match(/\/_next\/static\/[^"'\\ ]+\.(?:js|css)/g) ?? [])].slice(0, 8);
    assert.ok(assets.length, "no static assets found");
    for (const asset of assets) expect(await web.get(asset), 200, "static asset");
  });

  it("unknown routes get a 404", async () => {
    expect(await web.get("/definitely/not/a/page"), 404);
  });

  it("old company URLs redirect permanently to institutes", async () => {
    for (const [from, to] of [["/employer/companies", "/employer/institutes"], ["/employer/companies/new", "/employer/institutes/new"]]) {
      const r = await web.get(from);
      if (r.status === 308) assert.ok(r.headers.get("location").endsWith(to), `${from} -> ${r.headers.get("location")}`);
      else expect(r, 307, "signed-out employer pages may redirect to login first");
    }
  });

  it("signed-out visitors are redirected away from employer and moderator areas", async () => {
    for (const [path, login] of [["/employer/institutes", "/employer/login"], ["/employer/profile", "/employer/login"], ["/moderator/someone/users", "/moderator/login"], ["/moderator/pending", "/moderator/login"]]) {
      const r = expect(await web.get(path), [302, 307], path);
      assert.ok(r.headers.get("location").includes(login), `${path} -> ${r.headers.get("location")}`);
    }
  });
});

describe("headers, SEO and metadata", () => {
  it("sends the security headers and hides the framework", async () => {
    const r = await web.get("/user");
    const csp = r.headers.get("content-security-policy") ?? "";
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
    assert.equal(csp.includes("'unsafe-eval'"), false, "development CSP in production");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("x-frame-options"), "DENY");
    assert.match(r.headers.get("strict-transport-security") ?? "", /max-age=\d+/);
    assert.ok(r.headers.get("referrer-policy"));
    assert.equal(r.headers.get("x-powered-by"), null);
  });

  it("API responses are never cached", async () => {
    assert.match((await web.get("/api/auth/me")).headers.get("cache-control") ?? "", /no-store/);
  });

  it("plain HTTP is redirected to HTTPS", async () => {
    const r = await new Client(config.ifind.replace(/^https:/, "http:")).get("/user");
    expect(r, [301, 302, 307, 308]);
    assert.match(r.headers.get("location"), /^https:/);
  });

  const missing = { todo: "not implemented: the app has no robots, sitemap or opengraph-image route" };

  it("robots.txt and sitemap.xml expose only public pages", missing, async () => {
    const robots = expect(await web.get("/robots.txt"), 200).text;
    assert.match(robots, /Disallow: \/api\//);
    assert.match(robots, /Sitemap: .*\/sitemap\.xml/);
    const sitemap = expect(await web.get("/sitemap.xml"), 200).text;
    assert.match(sitemap, /<urlset/);
    assert.equal(/\/(login|register|moderator)|\/api\//.test(sitemap), false);
    assert.equal(/localhost|127\.0\.0\.1/.test(sitemap + robots), false, "NEXT_PUBLIC_APP_URL is still a local address");
  });

  it("the social image is a real PNG", missing, async () => {
    const r = expect(await web.get("/opengraph-image"), 200);
    assert.equal(r.buffer.subarray(1, 4).toString("ascii"), "PNG");
  });
});

describe("public internship listings (web app + database)", () => {
  it("lists internships", async () => {
    assert.ok((await listedIds()).length > 0, "no listings on /internships: empty database or a broken query");
  });

  it("every listed internship has a working page and API record", async () => {
    for (const { slug, id } of (await listedIds()).slice(0, 3)) {
      expect(await web.get(`/internships/${slug}`), 200);
      const r = expect(await web.get(`/api/internships/${id}`), 200);
      assert.equal(String(r.data.data._id), id);
      assert.ok(r.data.data.name || r.data.data.title);
      assert.equal(/"(tfidf_vector|bert_vector|scamDetails|moderation)"/.test(r.text), false, "internal fields are exposed");
    }
  });

  it("search and category filters render", async () => {
    expect(await web.get("/internships?q=python"), 200);
    expect(await web.get("/internships?q=%28%5B*&page=999999"), 200, "hostile search text");
  });

  it("unknown or malformed ids give 404, never a 500", async () => {
    expect(await web.get(`/api/internships/${FAKE_ID}`), 404);
    expect(await web.get("/api/internships/not-an-id"), 404);
    expect(await web.get("/internships/not-a-slug"), 404);
  });
});
