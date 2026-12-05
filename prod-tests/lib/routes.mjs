// Reads the web app's API routes from the source tree, so a new route is covered without editing any test.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { ROOT } from "./config.mjs";
import { FAKE_ID } from "./samples.mjs";

const API = join(ROOT, "ifind", "app", "api");
const PARAMS = { action: "publish", kind: "employer" };

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : name === "route.ts" ? [full] : [];
  });
}

export function discoverRoutes() {
  return walk(API).flatMap((file) => {
    const source = readFileSync(file, "utf8");
    const methods = new Set();
    for (const m of source.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)) methods.add(m[1]);
    for (const m of source.matchAll(/export\s+const\s+\{([^}]*)\}/g)) for (const x of m[1].match(/GET|POST|PUT|PATCH|DELETE/g) ?? []) methods.add(x);
    const route = `/api/${relative(API, file).split(sep).slice(0, -1).join("/")}`;
    const path = route.replace(/\[(\.\.\.)?([^\]]+)\]/g, (_, __, name) => PARAMS[name] ?? FAKE_ID);
    return [...methods].map((method) => ({ method, route, path }));
  });
}

/** Routes meant to work without a session. Everything NOT listed here must answer 401 or 403 when signed out. */
export const PUBLIC_ROUTES = new Set([
  "POST /api/auth/login",
  "POST /api/auth/register",
  "POST /api/auth/logout",
  "GET /api/auth/linkedin",
  "GET /api/auth/linkedin/callback",
  "POST /api/employer/auth/login",
  "POST /api/employer/auth/register",
  "POST /api/employer/auth/logout",
  "GET /api/employer/auth/linkedin",
  "POST /api/moderator/auth/login",
  "POST /api/moderator/auth/register",
  "POST /api/moderator/auth/logout",
  "GET /api/internships/[id]",
  "GET /api/version",
  // Secret-protected rather than session-protected: checked on their own
  "GET /api/cron/campus-reminders",
  "GET /api/health/deep",
]);
