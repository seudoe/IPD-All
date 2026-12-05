// internScraper. No scrape job is started and nothing is written.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client, expect } from "../lib/client.mjs";
import { config, skipUnless } from "../lib/config.mjs";

const api = new Client(config.scraper);
const keyed = { headers: config.scraperKey ? { "x-api-key": config.scraperKey } : {}, timeout: 180_000 };
const needsKey = skipUnless(config.scraperKey, "INTERNSCRAPER_API_KEY not set");

describe("internScraper", () => {
  it("lists jobs and reports unknown ones as missing", async () => {
    const r = expect(await api.get("/scrape"), 200);
    assert.equal(r.data.total, r.data.jobs.length);
    expect(await api.get("/scrape/00000000-0000-0000-0000-000000000000"), 404);
  });

  it("rejects unknown scrapers and bad limits without starting a job", async () => {
    expect(await api.post("/scrape", { scrapers: ["not-a-scraper"] }), 400);
    expect(await api.post("/scrape", { scrapers: [{ github: -1 }] }), 400);
    expect(await api.get("/check/not-a-scraper"), 404);
  });

  it("has a working Chrome driver for the browser scrapers", async () => {
    const r = expect(await api.get("/check/diagnostics", { timeout: 120_000 }), 200);
    assert.ok(r.data.diagnostics);
  });

  it("the processing endpoints require the API key", async () => {
    expect(await api.post("/process", { internship: {} }), 401, "INTERNSCRAPER_API_KEY is not set on the server");
    expect(await api.post("/analyze", { internship: {} }), 401);
    expect(await api.post("/process", { internship: {} }, { headers: { "x-api-key": "wrong" } }), 401);
  });

  it("the Telegram webhook refuses a missing or wrong secret", async () => {
    expect(await api.post("/telegram/webhook", { update_id: 1 }), [401, 503]);
    expect(await api.post("/telegram/webhook", { update_id: 1 }, { headers: { "X-Telegram-Bot-Api-Secret-Token": "wrong" } }), [401, 503]);
  });

  it("only allows the web app's origin to call it from a browser", async () => {
    const r = await api.request("/process", { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "POST" } });
    assert.notEqual(r.headers.get("access-control-allow-origin"), "https://evil.example");
    assert.notEqual(r.headers.get("access-control-allow-origin"), "*");
  });

  it("validates an incomplete listing as rejected (read-only /analyze)", needsKey, async () => {
    const r = expect(await api.post("/analyze", { source: "github", internship: { name: "No company or link" } }, keyed), 200);
    assert.equal(r.data.result.outcome, "rejected");
    assert.equal(r.data.stages[0].status, "failed");
  });

  it("runs the scam detector on a complete listing (read-only /analyze)", needsKey, async () => {
    const internship = { name: "Backend Intern", company: "Acme", applyLink: "https://acme.example/jobs/1", summary: "Build REST APIs in Python", deadlineDate: "2030-01-01T00:00:00" };
    const r = expect(await api.post("/analyze", { source: "ifind", internship }, keyed), 200);
    assert.equal(r.data.result.outcome, "scored", JSON.stringify(r.data.stages));
    assert.equal(r.data.detectorFailed, false, r.data.detectorError);
    assert.equal(typeof r.data.result.score, "number");
  });

  it("rejects an unknown source and an oversized batch", needsKey, async () => {
    expect(await api.post("/process", { source: "nope", internship: { name: "x" } }, keyed), 400);
    expect(await api.post("/process", { source: "ifind", internships: Array.from({ length: 51 }, () => ({})) }, keyed), 400);
    expect(await api.post("/process", { source: "ifind" }, keyed), 400);
  });
});

describe("internScraper: scrape control requires authentication", () => {
  it("POST /scrape refuses anonymous callers", { todo: "anyone can start a scrape job" }, async () => {
    expect(await api.post("/scrape", { scrapers: ["not-a-scraper"] }), [401, 403]);
  });
  it("GET /scrape refuses anonymous callers", { todo: "job list and statistics are public" }, async () => {
    expect(await api.get("/scrape"), [401, 403]);
  });
});
