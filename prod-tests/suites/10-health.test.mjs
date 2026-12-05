// Is everything up, and is it the code you think you deployed? Runs first, and wakes sleeping services.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Client, eventually, expect } from "../lib/client.mjs";
import { config, ROOT, skipUnless } from "../lib/config.mjs";

const hf = config.hfToken ? { authorization: `Bearer ${config.hfToken}` } : {};

const head = (repo) => {
  try {
    return execFileSync("git", ["-C", join(ROOT, repo), "rev-parse", "HEAD"], { encoding: "utf8" }).trim().slice(0, 7);
  } catch {
    return null;
  }
};

function sameCommit(deployed, repo) {
  const local = head(repo);
  if (!config.checkCommits || !local) return;
  assert.equal(String(deployed).slice(0, 7), local, `${repo}: deployed commit ${deployed} differs from local HEAD ${local} (redeploy, or set CHECK_COMMITS=0)`);
}

/** A sleeping Space or AppSail instance can take a minute or more to answer its first request. */
async function wake(base, path, ready, headers = {}) {
  const client = new Client(base, { headers });
  return eventually(
    async () => {
      const r = await client.get(path, { timeout: 60_000, retries: 0 }).catch(() => null);
      return r && r.status === 200 && ready(r.data) ? r : null;
    },
    { timeout: 240_000, every: 5_000, what: `${base}${path}` },
  );
}

describe("health: web app", () => {
  for (const origin of config.origins) {
    it(`${origin} is up and runs a deployed build`, async () => {
      const r = expect(await new Client(origin).get("/api/version"), 200);
      assert.equal(r.data.service, "ifind");
      assert.notEqual(r.data.instance, "local");
      sameCommit(r.data.commit, "ifind");
    });
  }

  it("every origin runs the same commit", async () => {
    const commits = await Promise.all(config.origins.map(async (o) => `${new URL(o).hostname}=${(await new Client(o).get("/api/version")).data?.commit}`));
    assert.equal(new Set(commits.map((c) => c.split("=")[1])).size, 1, `mixed deployments: ${commits.join(", ")}`);
  });

  it("the public URL answers through the proxy, and /version rewrites to /api/version", async () => {
    const client = new Client(config.ifind);
    assert.equal(expect(await client.get("/api/version"), 200).data.service, "ifind");
    assert.equal(expect(await client.get("/version"), 200).data.service, "ifind");
  });
});

describe("health: companion services", () => {
  it("vectoriser is ready (models loaded)", { timeout: 300_000 }, async () => {
    const r = await wake(config.vectoriser, "/health", (d) => d?.ready === true);
    assert.equal(r.data.error, null);
    sameCommit((await new Client(config.vectoriser).get("/version")).data?.commit, "vectoriser");
  });

  it("internScraper is up", { timeout: 300_000 }, async () => {
    await wake(config.scraper, "/health", (d) => d?.status === "ok");
    sameCommit((await new Client(config.scraper).get("/version")).data?.commit, "internScraper");
  });

  it("resume extractor is up with its models loaded", { timeout: 300_000 }, async () => {
    const r = await wake(config.extractor, "/health", (d) => d?.status === "ok", hf);
    assert.ok(r.data.startup_ms > 0);
    sameCommit(r.data.git_sha, "resume-extractor-v3");
  });

  it("resume extractor proxy reports its backends", skipUnless(config.extractorProxy && config.proxySecret, "RESUME_PROXY_URL / RESUME_PROXY_SECRET not set"), async () => {
    const client = new Client(config.extractorProxy, { headers: { "x-proxy-secret": config.proxySecret } });
    const r = expect(await client.get("/__proxy/health"), 200);
    assert.ok(r.data.slots.some((s) => s.healthy), "no healthy extractor backend");
  });
});
