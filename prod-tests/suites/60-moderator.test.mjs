// Moderator panel with a real moderator account. Looks only: no approvals, bans or edits.
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { Client, expect } from "../lib/client.mjs";
import { config, skipUnless } from "../lib/config.mjs";

const mod = new Client(config.web);
const slow = { timeout: 120_000 };

describe("moderator panel", skipUnless(config.moderatorEmail && config.moderatorPassword, "MODERATOR_EMAIL / MODERATOR_PASSWORD not set"), () => {
  before(async () => {
    expect(await mod.post("/api/moderator/auth/login", { email: config.moderatorEmail, password: config.moderatorPassword }, slow), 200, "moderator login");
  });

  it("is signed in", async () => {
    expect(await mod.get("/api/moderator/auth/me"), 200);
  });

  for (const list of ["users", "employers", "companies", "campuses", "events", "internships", "moderators", "notifications", "scrapes", "usage", "analytics", "analyze"]) {
    it(`loads ${list}`, async () => {
      const r = expect(await mod.get(`/api/moderator/${list}`, slow), 200);
      assert.equal(/"password"|\$2[aby]\$/.test(r.text), false, "password hashes are exposed");
    });
  }

  it("pages the scrape runs and counts them all", async () => {
    const { data, total, totalPages, page, stats } = expect(await mod.get("/api/moderator/scrapes?days=90&limit=2", slow), 200).data;
    assert.ok(data.length <= 2, "the whole list was returned");
    assert.equal(typeof total, "number");
    assert.equal(totalPages, Math.max(Math.ceil(total / 2), 1));
    assert.equal(page, 1);
    assert.ok(stats.sel, "chart statistics are missing");
  });

  it("filters and searches the internship queue", async () => {
    expect(await mod.get("/api/moderator/internships?status=pending_review&source=employer&limit=5&search=intern", slow), 200);
    expect(await mod.get("/api/moderator/users?search=%28%5B*&limit=5", slow), 200, "hostile search text");
  });

  it("opens the panel pages", async () => {
    const name = config.moderatorEmail.split("@")[0];
    for (const page of ["", "/analytics", "/analyze", "/campuses", "/companies", "/employers", "/events", "/internships", "/moderators", "/notifications", "/scrapes", "/usage", "/users"]) {
      expect(await mod.get(`/moderator/${encodeURIComponent(name)}${page}`, slow), [200, 307, 308], page || "home");
    }
  });
});
