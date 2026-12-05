// Signed-in feature journeys against production. OPT-IN (--write): creates two throwaway students and one employer
// (usernames start "e2e_"), uses every feature as them, then deletes what it made. Account deletion in iFind is a
// soft delete, so the account rows stay in the database.
//
// Real users are not touched: the test campus is join-by-code only (never listed or announced), listings are never
// approved, and test accounts get no campus email. Sign-up is limited to 10 an hour per address.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { Client, eventually, expect } from "../lib/client.mjs";
import { config, skipUnless } from "../lib/config.mjs";
import { FAKE_ID, RESUME_PDF } from "../lib/samples.mjs";

const RUN = Date.now().toString(36);
const password = () => `Tz9!${randomBytes(12).toString("base64url")}`;
const account = (kind) => ({
  name: `E2E Test ${kind}`,
  username: `e2e_${kind}_${RUN}`.slice(0, 20),
  email: `e2e_${kind}_${RUN}@${config.emailDomain}`,
  password: password(),
  client: new Client(config.web),
});
const student = account("stu");
const other = account("oth");
const employer = account("emp");
const slow = { timeout: 120_000 };
const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString();

async function registerStudent(who) {
  const r = await who.client.post("/api/auth/register", { name: who.name, username: who.username, email: who.email, password: who.password, city: "Pune" }, slow);
  expect(r, 201, r.status === 429 ? "sign-up limit reached (10 per hour), try later" : "register student");
  who.created = true;
  return r;
}

/** Skip the remaining steps of a journey when an earlier one did not produce what they need. */
const need = (t, value, what) => {
  if (value) return false;
  t.skip(`needs ${what}`);
  return true;
};

describe("production journeys", skipUnless(config.write, "writes to production: run with --write"), () => {
  before(async () => {
    await registerStudent(student);
    await registerStudent(other);
    const r = expect(await employer.client.post("/api/employer/auth/register", { name: employer.name, email: employer.email, password: employer.password }, slow), 201, "register employer");
    employer.created = true;
    employer.id = r.data.data.employerId;
  });

  after(async () => {
    for (const who of [student, other]) {
      if (!who.created) continue;
      await who.client.post("/api/auth/login", { identifier: who.username, password: who.password }, slow);
      const r = await who.client.post("/api/user/delete-account", { confirmUsername: who.username }, slow);
      if (r.status !== 200) console.error(`CLEANUP: delete ${who.username} by hand (${r.status})`);
    }
    if (employer.created) {
      await employer.client.post("/api/employer/auth/login", { email: employer.email, password: employer.password }, slow);
      const r = await employer.client.delete("/api/employer/account", slow);
      if (r.status !== 200) console.error(`CLEANUP: delete ${employer.email} by hand (${r.status} ${r.text.slice(0, 200)})`);
    }
  });

  describe("student: account and profile", () => {
    const s = () => student.client;

    it("is signed in, with no secrets in the response", async () => {
      const r = expect(await s().get("/api/auth/me"), 200);
      assert.equal(r.data.data.username, student.username);
      assert.equal(/"password"|\$2[aby]\$|tokenVersion|failedLoginAttempts/.test(r.text), false);
    });

    it("keeps session cookies HttpOnly and Secure", async () => {
      const r = expect(await new Client(config.web).post("/api/auth/login", { identifier: student.username, password: student.password }, slow), 200);
      const cookie = r.headers.getSetCookie().find((c) => c.startsWith("ifind_token="));
      assert.match(cookie ?? "", /HttpOnly/i);
      assert.match(cookie ?? "", /Secure/i);
    });

    it("issues a bearer token that works without cookies (mobile app)", async () => {
      const token = expect(await s().get("/api/auth/token"), 200).data.token;
      const app = new Client(config.web, { headers: { authorization: `Bearer ${token}` } });
      assert.equal(expect(await app.get("/api/auth/me"), 200).data.data.username, student.username);
    });

    it("refuses a duplicate username or email", async () => {
      expect(await new Client(config.web).post("/api/auth/register", { name: student.name, username: student.username, email: student.email, password: password() }), [409, 429]);
    });

    it("can open every student page", async () => {
      for (const page of ["overview", "browse", "saved", "applied-internships", "profile", "resume", "settings", "notifications", "events", "chat", "career", "internship-match", "campus", "campus/details", "campus/campuses", "campus/internships", "campus/applied"]) {
        const r = expect(await s().get(`/user/${student.username}/${page}`), 200, page);
        assert.match(r.headers.get("cache-control") ?? "", /no-store/, `${page} is cacheable`);
      }
    });

    it("loads the dashboard", async () => {
      assert.ok(expect(await s().get("/api/user/dashboard", slow), 200).data.data);
    });

    it("updates the profile and rejects hostile values", async () => {
      expect(await s().put("/api/user/profile", { userUpdate: { city: "Mumbai", skills: ["react", "python"] } }, slow), 200);
      const me = expect(await s().get("/api/auth/me"), 200).data.data;
      assert.equal(me.city, "Mumbai");
      assert.deepEqual(me.skills, ["react", "python"]);
      expect(await s().put("/api/user/profile", { userUpdate: { profilePicture: "javascript:alert(1)" } }), 400);
      expect(await s().put("/api/user/profile", { userUpdate: { name: { $ne: "" } } }), 400);
    });

    it("rejects disguised uploads", async () => {
      expect(await s().upload("/api/user/upload-picture", "file", Buffer.from("<svg onload=alert(1)/>"), "image/png", "a.png"), 400);
      expect(await s().upload("/api/user/resume/upload-temp", "resume", Buffer.from("MZ not a pdf"), "application/pdf", "r.pdf"), 400);
    });

    it("receives the welcome notification and can mark all as read", async () => {
      const r = expect(await s().get("/api/user/notifications"), 200);
      assert.match(r.text, /Welcome to iFind/);
      expect(await s().patch("/api/user/notifications", { all: true }), 200);
      expect(await s().patch("/api/user/notifications", {}), 400);
    });

    it("saves notification preferences", async () => {
      expect(await s().put("/api/user/notification-prefs", { applicationUpdates: false }), 200);
      assert.equal(expect(await s().get("/api/user/notification-prefs"), 200).data.data.applicationUpdates, false);
      expect(await s().put("/api/user/notification-prefs", { applicationUpdates: "no" }), 400);
    });

    it("shows usage, events and vectorisation status", async () => {
      for (const path of ["/api/usage/me", "/api/events", "/api/user/vectorization-status", "/api/user/applications"]) expect(await s().get(path, slow), 200);
    });

    it("saves, un-saves and applies to a public internship", async (t) => {
      const ids = [...(await s().get("/internships")).text.matchAll(/href="\/internships\/[^"?#]*?([a-f\d]{24})"/g)].map((m) => m[1]);
      if (need(t, ids.length, "a public listing")) return;
      const id = ids[0];
      expect(await s().post(`/api/internships/${id}/save`), 200);
      assert.ok(JSON.stringify(expect(await s().get("/api/user/dashboard", slow), 200).data).includes(id), "saved listing is missing from the dashboard");
      expect(await s().delete(`/api/internships/${id}/save`), 200);
      expect(await s().post(`/api/internships/${id}/apply`), [200, 201, 400]);
      expect(await s().post(`/api/internships/${FAKE_ID}/apply`), 404);
    });

    it("manages chat sessions, invisible to another student", async () => {
      const id = expect(await s().post("/api/chat/sessions", { resumeId: "current", title: "E2E chat" }), 200).data.data._id;
      assert.ok(expect(await s().get("/api/chat/sessions"), 200).text.includes(id));
      expect(await other.client.get(`/api/chat/sessions/${id}`), 404);
      expect(await other.client.delete(`/api/chat/sessions/${id}`), 404);
      expect(await s().patch(`/api/chat/sessions/${id}`, { title: "Renamed" }), 200);
      expect(await s().get(`/api/chat/messages?sessionId=${id}`), 200);
      expect(await s().delete(`/api/chat/sessions/${id}`), 200);
    });

    it("lists job descriptions and matches (empty for a new student)", async () => {
      expect(await s().get("/api/job-descriptions"), 200);
      expect(await s().get("/api/internship-match"), 200);
    });

    it("cannot use employer or moderator features", async () => {
      expect(await s().get("/api/employer/profile"), 401);
      expect(await s().get("/api/moderator/users"), 401);
      expect(await s().post("/api/admin/rebuild-index"), 401);
    });

    it("one session works on every deployment and through the proxy (shared secrets and database)", async () => {
      for (const base of [...config.origins, config.ifind]) {
        const r = expect(await s().on(base).get("/api/auth/me"), 200, `session rejected by ${base}: JWT_SECRET or database differs`);
        assert.equal(r.data.data.username, student.username);
      }
    });

    it("changes the password and signs in with the new one", async () => {
      const next = password();
      expect(await s().post("/api/user/password", { currentPassword: "wrong-Passw0rd", newPassword: next }, slow), [400, 401, 403]);
      expect(await s().post("/api/user/password", { currentPassword: student.password, newPassword: next }, slow), 200);
      student.password = next;
      expect(await s().post("/api/auth/login", { identifier: student.email, password: next }, slow), 200);
    });

    it("logging out revokes a copied token", async () => {
      const copy = s().on(config.web);
      expect(await s().post("/api/auth/logout"), 200);
      expect(await s().get("/api/auth/me"), 401);
      await eventually(async () => (await copy.get("/api/auth/me")).status === 401, { timeout: 40_000, what: "the copied token to be refused" });
      expect(await s().post("/api/auth/login", { identifier: student.username, password: student.password }, slow), 200);
    });
  });

  describe("resume: web app → image storage → extractor → vectoriser → recommendations", () => {
    const s = () => student.client;
    let uploaded = false;
    const upload = () => s().upload("/api/user/resume/upload-temp", "resume", RESUME_PDF, "application/pdf", "resume.pdf", { timeout: 180_000 });

    it("uploads and extracts the first resume", { timeout: 200_000 }, async () => {
      const r = expect(await upload(), 200);
      assert.equal(r.data.data.autoCommitted, true);
      assert.ok(r.text.includes("Python"), "extraction returned none of the resume's skills");
      uploaded = true;
    });

    it("serves the stored file back", async (t) => {
      if (need(t, uploaded, "an uploaded resume")) return;
      expect(await s().get("/api/user/resume/file", slow), [200, 302, 307]);
    });

    it("the vectoriser finishes and recommends internships", { timeout: 320_000 }, async (t) => {
      if (need(t, uploaded, "an uploaded resume")) return;
      const status = await eventually(async () => {
        const x = (await s().get("/api/user/vectorization-status")).data?.status;
        return x === "completed" || x === "failed" ? x : null;
      }, { timeout: 240_000, every: 5_000, what: "vectorisation to finish" });
      assert.equal(status, "completed", "the web app could not vectorise the resume (check VECTORISER_URL and its logs)");
      const dashboard = expect(await s().get("/api/user/dashboard", slow), 200).data.data;
      assert.ok(dashboard.recommended.length > 0, "no recommendations after vectorisation");
    });

    it("edits a section of the extracted resume", async (t) => {
      if (need(t, uploaded, "an uploaded resume")) return;
      expect(await s().put("/api/user/profile", { resumeUpdate: { summary: "Backend developer (e2e)" } }, slow), 200);
    });

    it("a second upload waits for confirmation and can be discarded or committed", { timeout: 420_000 }, async (t) => {
      if (need(t, uploaded, "an uploaded resume")) return;
      assert.equal(expect(await upload(), 200).data.data.autoCommitted, false);
      expect(await s().post("/api/user/resume/discard-temp", {}, slow), 200);
      expect(await s().post("/api/user/resume/commit", {}, slow), 400);
      expect(await upload(), 200);
      expect(await s().post("/api/user/resume/commit", {}, slow), 200);
    });

    describe("AI features", skipUnless(config.ai, "spends AI credits: run with --ai"), () => {
      const ai = async (path, body) => expect(await s().post(path, body, { timeout: 180_000 }), 200, path);

      it("analyses the resume", { timeout: 200_000 }, async () => {
        await ai("/api/user/resume/analyze", {});
        expect(await s().get("/api/user/resume/analyze"), 200);
      });

      it("re-extracts the resume", { timeout: 200_000 }, async () => {
        await ai("/api/user/resume/reextract", {});
      });

      for (const [tool, body] of [
        ["interview", { jobRole: "Backend Developer", count: 2 }],
        ["career-roadmap", { currentRole: "Student", targetRole: "Backend Developer" }],
        ["learning-roadmap", { targetSkills: ["Python"] }],
        ["projects", { targetRole: "Backend Developer", count: 1 }],
        ["star", { experience: "Built REST APIs for a college project used by 50 students." }],
        ["rewrite", { content: "I made APIs and they worked." }],
      ]) {
        it(`career assistant: ${tool}`, { timeout: 200_000 }, async () => {
          await ai(`/api/career-assistant/${tool}`, body);
        });
      }

      it("answers a chat question about the resume", { timeout: 200_000 }, async () => {
        const id = expect(await s().post("/api/chat/sessions", { resumeId: "current", title: "E2E AI" }), 200).data.data._id;
        await ai("/api/chat/messages", { sessionId: id, content: "Which skills are on my resume?" });
        await s().delete(`/api/chat/sessions/${id}`);
      });

      it("adds a job description and scores the match", { timeout: 420_000 }, async () => {
        const jd = (await ai("/api/job-descriptions", { title: "E2E Backend Intern", company: "E2E", description: "Python, FastAPI, Docker and PostgreSQL." })).data.data._id;
        await ai("/api/internship-match", { resumeId: "current", jobDescriptionId: jd });
        expect(await s().delete(`/api/job-descriptions/${jd}`), 200);
      });
    });

    after(async () => {
      if (uploaded) await s().delete("/api/user/resume", slow);
    });
  });

  describe("employer: profile and company recruitment", () => {
    const e = () => employer.client;
    let companyId;
    let internshipId;
    const base = () => `/api/employer/companies/${companyId}`;

    after(async () => {
      if (!companyId) return;
      const list = await e().get(`${base()}/internships`);
      for (const item of list.data?.data?.items ?? []) {
        if (["published", "paused"].includes(item.status)) await e().post(`${base()}/internships/${item._id ?? item.id}/close`);
      }
      const r = await e().delete(base(), slow);
      if (r.status !== 200) console.error(`CLEANUP: delete test company ${companyId} by hand (${r.status} ${r.text.slice(0, 200)})`);
    });

    it("reads and updates the profile", async () => {
      assert.equal(expect(await e().get("/api/employer/profile"), 200).data.data.email, employer.email);
      assert.equal(expect(await e().patch("/api/employer/profile", { designation: "E2E Recruiter" }), 200).data.data.designation, "E2E Recruiter");
      expect(await e().get("/api/employer/auth/me"), 200);
      assert.equal(expect(await e().get("/api/auth/token"), 200).data.role, "employer");
      expect(await e().get("/api/employer/institutes"), 200);
      expect(await e().get("/api/employer/notifications"), 200);
      expect(await e().patch("/api/employer/notifications", { all: true }), 200);
    });

    it("cannot use student features", async () => {
      expect(await e().get("/api/auth/me"), 401);
      expect(await e().get("/api/user/dashboard"), 401);
    });

    it("registers a company", async () => {
      expect(await e().post("/api/employer/companies", { name: "x" }), 400);
      const r = expect(await e().post("/api/employer/companies", {
        name: `E2E TEST ${RUN} (ignore)`, description: "Temporary company created by the production test suite.", industry: "Software",
        companyType: "startup", size: "1-10", headquarters: { city: "Pune" }, contactEmail: employer.email,
      }, slow), 201);
      companyId = r.data.data._id;
      assert.ok(expect(await e().get("/api/employer/companies"), 200).text.includes(companyId));
      expect(await e().get(base()), 200);
      expect(await e().get(`${base()}/members`), 200);
      expect(await e().get(`${base()}/applications`), 200);
    });

    it("drafts, edits, duplicates and validates an internship", async (t) => {
      if (need(t, companyId, "a company")) return;
      const r = expect(await e().post(`${base()}/internships`, { name: "E2E draft internship" }, slow), 201);
      internshipId = r.data.data._id ?? r.data.data.id;
      const url = `${base()}/internships/${internshipId}`;
      expect(await e().post(`${url}/publish`), 400, "an incomplete draft must not publish");
      expect(await e().patch(url, { name: "E2E draft internship (edited)", workMode: "remote", skills: ["Python"] }, slow), 200);
      assert.match(expect(await e().get(url), 200).text, /edited/);
      expect(await e().get(`${url}/applications`), 200);
      const copy = expect(await e().post(`${url}/duplicate`), 201).data.data;
      expect(await e().delete(`${base()}/internships/${copy._id ?? copy.id}`), 200);
      expect(await e().post(`${url}/nonsense`), 404);
    });

    it("can open every company page", async (t) => {
      if (need(t, internshipId, "an internship")) return;
      const root = `/employer/company/${companyId}`;
      for (const page of ["/employer/institutes", "/employer/notifications", "/employer/profile", "/employer/settings", root,
        `${root}/overview`, `${root}/internships`, `${root}/applicants`, `${root}/settings`, `${root}/team`, `${root}/post-new-internship`,
        `${root}/internships/${internshipId}/overview`]) expect(await e().get(page), [200, 307, 308], page);
    });

    it("publishes through scam detection, then pauses, closes and archives", { timeout: 200_000, ...skipUnless(config.publish, "puts a listing in your moderation queue: run with --publish") }, async (t) => {
      if (need(t, internshipId, "an internship")) return;
      const url = `${base()}/internships/${internshipId}`;
      expect(await e().patch(url, {
        name: "E2E TEST listing (ignore)", summary: "Temporary listing created by the production test suite. Please reject or ignore it.",
        workMode: "remote", skills: ["Python"], duration: { value: 2, unit: "months" }, stipend: { type: "unpaid" }, deadlineDate: days(7),
      }, slow), 200);
      const published = expect(await e().post(`${url}/publish`, {}, slow), 200).data.data;
      // A brand new company is unverified, so the listing must never go live on its own
      assert.notEqual(published.moderation.status, "auto_approved");
      expect(await new Client(config.web).get(`/api/internships/${internshipId}`), 404, "an unapproved listing is public");
      expect(await e().post(`${url}/pause`), 200);
      expect(await e().post(`${url}/close`), 200);
      expect(await e().post(`${url}/archive`), 200);
    });

    it("changes the password, which revokes older tokens", async () => {
      const copy = e().on(config.web);
      const next = password();
      expect(await e().post("/api/employer/account/password", { currentPassword: employer.password, newPassword: next }, slow), 200);
      employer.password = next;
      expect(await copy.get("/api/employer/profile"), 401);
      expect(await e().get("/api/employer/profile"), 200);
    });

    it("signs out and in again", async () => {
      expect(await e().post("/api/employer/auth/logout"), 200);
      expect(await e().get("/api/employer/profile"), 401);
      expect(await e().post("/api/employer/auth/login", { email: employer.email, password: employer.password }, slow), 200);
    });
  });

  describe("campus recruitment, end to end", () => {
    const e = () => employer.client;
    const s = () => student.client;
    const batch = new Date().getFullYear() + 1;
    let college, entityId, joinCode, internshipId, applicationId;
    const base = () => `/api/employer/campus/${entityId}`;

    after(async () => {
      if (!entityId) return;
      if (applicationId) await s().post(`/api/user/campus/applications/${applicationId}/withdraw`, { confirmAccepted: true });
      await s().post("/api/user/campus/entities/leave", { confirm: true });
      const r = await e().delete(base(), slow);
      if (r.status !== 200) console.error(`CLEANUP: delete test campus ${entityId} by hand (${r.status} ${r.text.slice(0, 200)})`);
    });

    it("finds a college and creates a code-only campus", async () => {
      const found = expect(await e().get("/api/employer/colleges/search?q=institute"), 200).data.data;
      assert.ok(found.length, "no colleges in the database");
      college = found[0]._id;
      expect(await e().get("/api/employer/colleges/entities?collegeId=" + college), 200);
      const r = expect(await e().post("/api/employer/campus", { name: `E2E TEST CELL ${RUN} (ignore)`, collegeId: college, listing: "code_only" }, slow), 201);
      entityId = r.data.data._id;
      joinCode = r.data.data.joinCode;
      expect(await e().get(base()), 200);
      expect(await e().get(`${base()}/members`), 200);
      expect(await e().get(`${base()}/blacklist`), 200);
    });

    it("the student enrols, opts out of email and joins by code", async (t) => {
      if (need(t, entityId, "a campus")) return;
      assert.ok(expect(await s().get("/api/user/campus/colleges?q=institute"), 200).data.data.length);
      expect(await s().put("/api/user/campus/enrollment", { collegeId: college, course: "B.Tech", department: "Computer", collegeUid: `E2E-${RUN}`, batch, cgpa: 8 }, slow), 200);
      expect(await s().patch("/api/user/campus/preferences", { emailUpdates: false, smsUpdates: false }), 200);
      assert.equal(expect(await s().get("/api/user/campus/entities"), 200).text.includes(entityId), false, "a code-only campus is listed");
      assert.match(expect(await s().post("/api/user/campus/entities/lookup", { code: joinCode }), 200).text, /E2E TEST CELL/);
      expect(await s().post("/api/user/campus/entities/join", { code: joinCode }), 400, "joining needs confirmation");
      expect(await s().post("/api/user/campus/entities/join", { code: joinCode, confirm: true }), 200);
      expect(await s().get("/api/user/campus/state"), 200);
      assert.ok(expect(await e().get(`${base()}/students`), 200).text.includes(student.username));
    });

    it("staff publish a drive that only members can see", async (t) => {
      if (need(t, entityId, "a campus")) return;
      const r = expect(await e().post(`${base()}/internships`, { company: { name: "E2E Test Co" }, designation: "E2E SDE Intern", deadlineDate: days(5), requireResume: false }, slow), 201);
      internshipId = r.data.data._id ?? r.data.data.id;
      expect(await e().patch(`${base()}/internships/${internshipId}`, { company: { name: "E2E Test Co" }, designation: "E2E SDE Intern", description: "Temporary drive", deadlineDate: days(5), requireResume: false }, slow), 200);
      expect(await e().post(`${base()}/internships/${internshipId}/publish`), 200);
      assert.ok(expect(await s().get("/api/user/campus/internships"), 200).text.includes(internshipId));
      expect(await s().get(`/api/user/campus/internships/${internshipId}`), 200);
      expect(await other.client.get(`/api/user/campus/internships/${internshipId}`), [403, 404]);
    });

    it("the student applies once, and cannot leave while the application is active", async (t) => {
      if (need(t, internshipId, "a published drive")) return;
      const r = expect(await s().post(`/api/user/campus/internships/${internshipId}/apply`, { confirm: true }, slow), 201);
      applicationId = r.data.data.applicationId;
      expect(await s().post(`/api/user/campus/internships/${internshipId}/apply`, { confirm: true }), [400, 409]);
      assert.ok(expect(await s().get("/api/user/campus/applications"), 200).text.includes(applicationId));
      expect(await s().get(`/api/user/campus/applications/${applicationId}`), 200);
      expect(await s().post("/api/user/campus/entities/leave", { confirm: true }), 409);
    });

    it("staff review the applicant: note, rating, status and export", async (t) => {
      if (need(t, applicationId, "an application")) return;
      const url = `${base()}/applications/${applicationId}`;
      assert.ok(expect(await e().get(`${base()}/applications`), 200).text.includes(applicationId));
      expect(await e().post(`${url}/notes`, { text: "E2E private note" }), [200, 201]);
      expect(await e().patch(url, { rating: 4 }, slow), 200);
      expect(await e().patch(url, { status: "shortlisted" }, slow), 200);
      const mine = expect(await s().get(`/api/user/campus/applications/${applicationId}`), 200);
      assert.match(mine.text, /shortlisted/);
      assert.equal(mine.text.includes("E2E private note"), false, "staff notes are visible to the student");
      for (const format of ["csv", "json", "xlsx"]) {
        const x = expect(await e().get(`${base()}/export?format=${format}`, slow), 200, format);
        assert.match(x.headers.get("content-disposition"), new RegExp(`\\.${format}"`));
      }
      expect(await e().get(`${base()}/export?format=pdf`), 400);
    });

    it("events reach members, with a calendar file", async (t) => {
      if (need(t, entityId, "a campus")) return;
      const r = expect(await e().post(`${base()}/events`, { title: "E2E test event", startsAt: days(2), notify: { email: false, sms: false } }, slow), 201);
      const eventId = r.data.data._id;
      assert.ok(expect(await s().get("/api/user/campus/home"), 200).text.includes("E2E test event"));
      assert.match(expect(await s().get(`/api/user/campus/events/${eventId}/ics`), 200).text, /BEGIN:VCALENDAR/);
      expect(await e().patch(`${base()}/events/${eventId}`, { title: "E2E test event (moved)", startsAt: days(3), notify: { email: false, sms: false } }, slow), 200);
      expect(await e().post(`${base()}/events/${eventId}/cancel`, {}, slow), 200);
      expect(await e().delete(`${base()}/events/${eventId}`), [200, 409]);
    });

    it("can open every campus page", async (t) => {
      if (need(t, internshipId, "a drive")) return;
      const root = `/employer/campus/${entityId}`;
      for (const page of [root, `${root}/overview`, `${root}/internships`, `${root}/students`, `${root}/events`, `${root}/team`, `${root}/settings`, `${root}/post-new-internship`,
        `${root}/internships/${internshipId}/applicants`]) expect(await e().get(page), [200, 307, 308], page);
    });

    it("rotates the join code, and the old one stops working", async (t) => {
      if (need(t, entityId, "a campus")) return;
      expect(await e().post(`${base()}/code/rotate`), 200);
      expect(await other.client.put("/api/user/campus/enrollment", { collegeId: college, course: "B.Tech", department: "Computer", collegeUid: `E2E-O-${RUN}`, batch }, slow), 200);
      expect(await other.client.post("/api/user/campus/entities/lookup", { code: joinCode }), [400, 404]);
    });

    it("the student withdraws and leaves, and the drive closes", async (t) => {
      if (need(t, applicationId, "an application")) return;
      expect(await s().post(`/api/user/campus/applications/${applicationId}/withdraw`, {}, slow), 200);
      applicationId = null;
      expect(await s().post("/api/user/campus/entities/leave", { confirm: true }, slow), 200);
      expect(await e().post(`${base()}/internships/${internshipId}/close`), 200);
      expect(await e().post(`${base()}/internships/${internshipId}/archive`), 200);
    });
  });
});
