// Do the services work with EACH OTHER? Read-only.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client, expect } from "../lib/client.mjs";
import { config, skipUnless } from "../lib/config.mjs";
import { RESUME_PDF } from "../lib/samples.mjs";

const web = new Client(config.web);
const vectoriser = new Client(config.vectoriser);
const extractor = new Client(config.extractor, { headers: config.hfToken ? { authorization: `Bearer ${config.hfToken}` } : {} });
const slow = { timeout: 120_000 };

describe("each web deployment reaches its database and services", skipUnless(config.healthSecret, "HEALTH_CHECK_SECRET not set"), () => {
  const configured = { internscraper: config.scraper, vectoriser: config.vectoriser, resumeExtractor: config.extractorProxy || config.extractor };

  for (const origin of config.origins) {
    it(origin, { timeout: 90_000 }, async () => {
      const r = await new Client(origin).get("/api/health/deep", { headers: { "x-health-secret": config.healthSecret }, timeout: 80_000 });
      expect(r, 200, "404 means: not redeployed, or HEALTH_CHECK_SECRET differs on this deployment");
      const { database, services, features } = r.data.data;
      assert.equal(database.ok, true, "cannot reach MongoDB");
      for (const [name, service] of Object.entries(services)) {
        assert.equal(service.configured, true, `${name} URL is not set on this deployment`);
        assert.equal(service.ok, true, `cannot reach ${name} at ${service.host} (status ${service.status})`);
        assert.equal(service.host, new URL(configured[name]).host, `${name}: deployment calls ${service.host}, the tests call ${new URL(configured[name]).host}`);
      }
      for (const key of ["imagekit", "internscraperApiKey"]) assert.equal(features[key], true, `${key} is not configured`);
    });
  }
});

describe("data flows between services", () => {
  it("the vectoriser's graph points at internships the web app can show", async () => {
    const enc = expect(await vectoriser.post("/encode-internships", { internships: [{ id: "q", title: "Software Developer Intern", description: "web development" }] }, slow), 200);
    const found = expect(await vectoriser.post("/search-internships", { vector: enc.data.vectors[0].bert, k: 10 }, slow), 200).data.results;
    assert.ok(found.length, "empty graph");
    const missing = [];
    for (const { id } of found) if ((await web.get(`/api/internships/${id}`)).status !== 200) missing.push(id);
    assert.ok(missing.length <= found.length * 0.2, `${missing.length}/${found.length} graph entries are unknown to the web app (stale graph, or different databases): ${missing.slice(0, 3)}`);
  });

  it("extractor output can be vectorised and matched to internships", async () => {
    const parsed = expect(await extractor.upload("/extract", "file", RESUME_PDF, "application/pdf", "resume.pdf"), 200).data;
    delete parsed._meta;
    const vectors = expect(await vectoriser.post("/encode-resume", { resume: parsed }, slow), 200).data;
    const found = expect(await vectoriser.post("/search-internships", { vector: vectors.bert, k: 5 }, slow), 200).data.results;
    assert.ok(found.length);
  });

  it("a real public listing passes through the scam detector", skipUnless(config.scraperKey, "INTERNSCRAPER_API_KEY not set"), async () => {
    const id = (await web.get("/internships")).text.match(/href="\/internships\/[^"?#]*?([a-f\d]{24})"/)?.[1];
    assert.ok(id, "no public listing");
    const internship = expect(await web.get(`/api/internships/${id}`), 200).data.data;
    const r = expect(await new Client(config.scraper).post("/analyze", { source: internship.source, internship }, { headers: { "x-api-key": config.scraperKey }, timeout: 180_000 }), 200);
    assert.ok(["scored", "rejected"].includes(r.data.result.outcome), JSON.stringify(r.data.stages));
    assert.equal(r.data.detectorFailed, false, r.data.detectorError);
  });
});
