// All targets and switches for the production tests. Order of precedence: shell variable, secrets.env, urls.env.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

function readEnvFile(name) {
  let text = "";
  try {
    text = readFileSync(join(ROOT, "prod-tests", name), "utf8");
  } catch {
    return {};
  }
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return out;
}

const values = { ...readEnvFile("urls.env"), ...readEnvFile("secrets.env") };
const get = (key) => (process.env[key] ?? values[key] ?? "").trim();
const url = (key) => get(key).replace(/\/+$/, "");

const origins = get("IFIND_ORIGINS").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);

export const config = {
  ifind: url("IFIND_URL"),
  origins,
  web: url("IFIND_DIRECT_URL") || origins[0] || url("IFIND_URL"),
  vectoriser: url("VECTORISER_URL"),
  scraper: url("INTERNSCRAPER_URL"),
  extractor: url("RESUME_EXTRACTOR_URL"),
  extractorProxy: url("RESUME_PROXY_URL"),
  emailDomain: get("TEST_EMAIL_DOMAIN") || "example.com",
  checkCommits: get("CHECK_COMMITS") === "1",
  healthSecret: get("HEALTH_CHECK_SECRET"),
  scraperKey: get("INTERNSCRAPER_API_KEY"),
  cronSecret: get("CRON_SECRET"),
  moderatorEmail: get("MODERATOR_EMAIL"),
  moderatorPassword: get("MODERATOR_PASSWORD"),
  hfToken: get("HF_TOKEN"),
  proxySecret: get("RESUME_PROXY_SECRET"),
  // Switches set by run-all.mjs
  write: get("PROD_WRITE") === "1",
  ai: get("PROD_AI") === "1",
  publish: get("PROD_PUBLISH") === "1",
};

/** `describe(name, skipUnless(value, "reason"), fn)` */
export const skipUnless = (condition, reason) => ({ skip: condition ? false : reason });
