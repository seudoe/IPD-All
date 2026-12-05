// Resume extractor Space (and its proxy when deployed). Extraction stores nothing.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client, expect } from "../lib/client.mjs";
import { config, skipUnless } from "../lib/config.mjs";
import { RESUME_PDF } from "../lib/samples.mjs";

const api = new Client(config.extractor, { headers: config.hfToken ? { authorization: `Bearer ${config.hfToken}` } : {} });
const pdf = (client, path = "/extract") => client.upload(path, "file", RESUME_PDF, "application/pdf", "resume.pdf");

describe("resume extractor", () => {
  it("describes itself and its limits", async () => {
    assert.equal(expect(await api.get("/"), 200).data.service, "resume-extractor-v3");
    const health = expect(await api.get("/health"), 200).data;
    assert.ok(health.limits.max_pages >= 1);
    assert.equal(expect(await api.get("/version"), 200).data.version, health.version);
  });

  it("extracts the contents of a PDF resume", async () => {
    const r = expect(await pdf(api), 200);
    assert.match(r.data._meta.email, /test\.candidate@example\.com/);
    for (const word of ["Python", "Docker", "Acme"]) assert.ok(r.text.includes(word), `"${word}" missing from the extraction`);
  });

  it("adds confidence and debug detail on request", async () => {
    const r = expect(await pdf(api, "/extract?confidence=true&debug=true"), 200);
    assert.ok(r.data._confidence);
    assert.ok(r.data._debug);
  });

  it("rejects unsupported, empty and corrupt files cleanly", async () => {
    expect(await api.upload("/extract", "file", Buffer.from("hello"), "text/plain", "resume.txt"), 415);
    expect(await api.upload("/extract", "file", Buffer.alloc(0), "application/pdf", "resume.pdf"), 422);
    expect(await api.upload("/extract", "file", Buffer.from("%PDF-1.4 not really"), "application/pdf", "resume.pdf"), 422);
    expect(await api.post("/extract", {}), 422);
  });
});

describe("resume extractor through its proxy", skipUnless(config.extractorProxy && config.proxySecret, "RESUME_PROXY_URL / RESUME_PROXY_SECRET not set"), () => {
  it("extracts a PDF and names the backend", async () => {
    const r = expect(await pdf(new Client(config.extractorProxy, { headers: { "x-proxy-secret": config.proxySecret } })), 200);
    assert.ok(r.headers.get("x-served-by"));
    assert.match(r.data._meta.email, /test\.candidate@example\.com/);
  });
});
