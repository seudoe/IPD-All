#!/usr/bin/env node
// Runs every test suite: the local ones of each project, then the production tests. See prod-tests/README.md.
//
//   node run-all.mjs                local suites + read-only production tests
//   node run-all.mjs --write        also sign-up and feature journeys in production
//   node run-all.mjs --full         --write --ai --publish
//   --local | --prod                only one half
//   --only=vectoriser,proxy         only suites whose name contains one of these
//   --skip-e2e                      skip the web app's local build + end-to-end test
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const unknown = args.filter((a) => !/^--(local|prod|write|ai|publish|full|skip-e2e|only=.+)$/.test(a));
if (unknown.length) {
  console.error(`Unknown option(s): ${unknown.join(" ")}`);
  process.exit(2);
}
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");

// Local suites must never reach a real database or service, even where a project loads its own .env
const OFFLINE = { MONGODB_URI: "mongodb://127.0.0.1:1/offline-tests", MONGODB_DB_NAME: "offline_tests", VECTORISER_URL: "", INTERNSCRAPER_URL: "", MAIN_URL: "", MAIN_PROJECT_URL: "" };

const dir = (name) => join(root, name);
const python = (project) => {
  const exe = join(dir(project), ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  return existsSync(exe) ? `"${exe}" -m pytest` : "uv run --with pytest pytest";
};
const webTests = () => readdirSync(join(dir("ifind"), "tests")).filter((f) => f.endsWith(".test.ts") && !f.includes(".e2e.")).map((f) => `tests/${f}`).join(" ");

const local = [
  { name: "web app: unit and database", cwd: "ifind", run: () => `npx tsx --test ${webTests()}` },
  { name: "web app: end-to-end security (builds first)", cwd: "ifind", e2e: true, env: OFFLINE, run: () => "npm run build && npm run test:e2e" },
  { name: "vectoriser", cwd: "vectoriser", env: OFFLINE, run: () => `${python("vectoriser")} tests -q -p no:cacheprovider` },
  // The scam detector tests append to a tracked data file, so it is put back afterwards
  { name: "internScraper", cwd: "internScraper", env: OFFLINE, keep: "scam_detector/reputation.jsonl", run: () => `${python("internScraper")} tests scam_detector/tests scrapers/telegram_bot/tests -q -p no:cacheprovider` },
  // `pytest`, not `python -m pytest`: the latter puts types/ ahead of the standard library
  { name: "resume extractor", cwd: "resume-extractor-v3", env: OFFLINE, run: () => "uv run --no-sync --with pytest --with hypothesis --with httpx --with httpx2 --with scipy --with psutil pytest -q -p no:cacheprovider" },
  { name: "web proxy", cwd: "proxy-ifind", run: () => "npx vitest run" },
  { name: "resume extractor proxy", cwd: "proxy-resume-extractor", run: () => "npx vitest run" },
];

function production() {
  const suites = readdirSync(join(root, "prod-tests", "suites")).filter((f) => f.endsWith(".test.mjs")).sort();
  const env = {
    PROD_WRITE: has("--write") || has("--full") || has("--ai") || has("--publish") ? "1" : "0",
    PROD_AI: has("--ai") || has("--full") ? "1" : "0",
    PROD_PUBLISH: has("--publish") || has("--full") ? "1" : "0",
  };
  return suites.map((file) => ({
    name: `production: ${file.replace(/^\d+-|\.test\.mjs$/g, "")}`,
    cwd: ".",
    env,
    run: () => `node --test --test-concurrency=1 --test-reporter=spec prod-tests/suites/${file}`,
  }));
}

let selected = [...(has("--prod") ? [] : local), ...(has("--local") ? [] : production())];
if (has("--skip-e2e")) selected = selected.filter((s) => !s.e2e);
if (only) selected = selected.filter((s) => only.some((o) => s.name.includes(o)));
if (!selected.length) {
  console.error("Nothing to run.");
  process.exit(2);
}

const results = [];
for (const suite of selected) {
  console.log(`\n\x1b[1m━━━ ${suite.name} ━━━\x1b[0m`);
  const env = { ...process.env, ...suite.env };
  delete env.VECTORISER_TEST_URL; // that suite writes to a database; run it by hand
  const kept = suite.keep ? join(dir(suite.cwd), suite.keep) : null;
  const original = kept && existsSync(kept) ? readFileSync(kept) : null;
  const started = Date.now();
  const { status } = spawnSync(suite.run(), { cwd: dir(suite.cwd), env, shell: true, stdio: "inherit" });
  if (original) writeFileSync(kept, original);
  results.push({ name: suite.name, ok: status === 0, seconds: Math.round((Date.now() - started) / 1000) });
}

console.log("\n\x1b[1m━━━ summary ━━━\x1b[0m");
for (const r of results) console.log(`${r.ok ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m"}  ${r.name}  (${r.seconds}s)`);
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} of ${results.length} suites failed.` : `\nAll ${results.length} suites passed.`);
process.exit(failed ? 1 : 0);
