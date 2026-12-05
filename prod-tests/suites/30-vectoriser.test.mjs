// Vectoriser Space. Only calls that compute and return: no user_id, and no pipeline run.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client, expect } from "../lib/client.mjs";
import { config } from "../lib/config.mjs";
import { PARSED_RESUME } from "../lib/samples.mjs";

const api = new Client(config.vectoriser);
const slow = { timeout: 120_000 };
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const encode = async (title, description) =>
  expect(await api.post("/encode-internships", { internships: [{ id: "t", title, description }] }, slow), 200).data.vectors[0];

describe("vectoriser", () => {
  it("describes itself", async () => {
    assert.equal(expect(await api.get("/"), 200).data.status, "ready");
  });

  it("encodes internships to the stored vector sizes, accepting API and MongoDB shapes", async () => {
    const r = expect(await api.post("/encode-internships", {
      internships: [
        { id: "a1", title: "Python Backend Intern", description: "REST APIs with Python and PostgreSQL" },
        { _id: { $oid: "664a00000000000000000001" }, name: "Graphic Design Intern", summary: "Figma and Photoshop" },
      ],
    }, slow), 200);
    assert.equal(r.data.encoded, 2);
    assert.deepEqual(r.data.vectors.map((v) => v.id), ["a1", "664a00000000000000000001"]);
    for (const v of r.data.vectors) {
      assert.equal(v.tfidf.length, 15000);
      assert.equal(v.bert.length, 768);
      assert.ok(Math.abs(dot(v.bert, v.bert) - 1) < 1e-3, "BERT vector is not normalised");
    }
  });

  it("is deterministic and tells different jobs apart", async () => {
    const a = await encode("Python Backend Intern", "FastAPI, PostgreSQL, Docker");
    const again = await encode("Python Backend Intern", "FastAPI, PostgreSQL, Docker");
    const other = await encode("Digital Marketing Intern", "SEO and social media campaigns");
    assert.ok(dot(a.bert, again.bert) > 0.999);
    assert.ok(dot(a.bert, other.bert) < 0.9);
  });

  it("encodes a resume from parsed JSON and from text, saving nothing without a user_id", async () => {
    for (const resume of [PARSED_RESUME, "Python developer with FastAPI and Docker experience"]) {
      const r = expect(await api.post("/encode-resume", { resume }, slow), 200);
      assert.equal(r.data.tfidf.length, 15000);
      assert.equal(r.data.bert.length, 768);
      assert.equal(r.data.recommended, null);
    }
  });

  it("rejects bad input", async () => {
    expect(await api.post("/encode-resume", { resume: "   " }), 422);
    expect(await api.post("/encode-resume", {}), 422);
    expect(await api.post("/encode-internships", {}), 422);
    expect(await api.post("/encode-internships", { internships: Array.from({ length: 71 }, (_, i) => ({ id: String(i), title: "t" })) }), 422);
    expect(await api.post("/search-internships", { vector: [0.1], k: 0 }), 422);
  });

  it("searches the live internship graph, nearest first", async () => {
    const { bert } = await encode("Python Backend Intern", "Build REST APIs with Python");
    const r = expect(await api.post("/search-internships", { vector: bert, k: 5 }, slow), 200);
    assert.ok(r.data.results.length > 0, "the HNSW graph is empty: run /rebuild-graph from the moderator panel");
    assert.ok(r.data.results.every((x) => x.id));
  });
});

// These probes send input the server must reject anyway, so no job runs. A 422 shows the request got past any
// authentication. Reported as TODO: a known gap, not a failed deployment, until the service requires a key.
describe("vectoriser: pipeline endpoints require authentication", () => {
  for (const [path, body] of [["/vectorize-hnsw", { ids: 5 }], ["/vectorize-platform", {}], ["/recommend-all", { user_ids: 5 }]]) {
    it(`${path} refuses anonymous callers`, { todo: "no authentication on the vectoriser yet: anyone can trigger pipeline jobs" }, async () => {
      expect(await api.post(path, body), [401, 403]);
    });
  }
});
