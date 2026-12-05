// Tiny HTTP client with a cookie jar, timeouts and a retry for sleeping free-tier services.
import assert from "node:assert/strict";

const RETRYABLE = new Set([502, 503, 504]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Client {
  constructor(base, { headers = {}, jar = new Map() } = {}) {
    this.base = base;
    this.headers = headers;
    this.jar = jar;
  }

  /** The same browser (cookies) talking to another origin. */
  on(base) {
    return new Client(base, { headers: this.headers, jar: new Map(this.jar) });
  }

  async request(path, { method = "GET", json, body, headers = {}, timeout = 60_000, retries } = {}) {
    const h = new Headers({ "user-agent": "ifind-prod-tests", ...this.headers, ...headers });
    if (this.jar.size && !h.has("cookie")) h.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    if (json !== undefined) {
      h.set("content-type", "application/json");
      body = JSON.stringify(json);
    }
    const url = path.startsWith("http") ? path : `${this.base}${path}`;
    // Only reads are retried: repeating a write could create things twice
    const attempts = 1 + (retries ?? (method === "GET" || method === "HEAD" ? 2 : 0));
    for (let i = 1; ; i++) {
      const started = Date.now();
      try {
        const res = await fetch(url, { method, headers: h, body, redirect: "manual", signal: AbortSignal.timeout(timeout) });
        if (RETRYABLE.has(res.status) && i < attempts) {
          await res.body?.cancel();
          await sleep(5_000);
          continue;
        }
        const buffer = Buffer.from(await res.arrayBuffer());
        const text = buffer.toString("utf8");
        let data = null;
        try {
          data = JSON.parse(text);
        } catch {
          /* not JSON */
        }
        for (const cookie of res.headers.getSetCookie()) {
          const [pair] = cookie.split(";");
          const eq = pair.indexOf("=");
          const name = pair.slice(0, eq);
          const value = pair.slice(eq + 1);
          if (value) this.jar.set(name, value);
          else this.jar.delete(name);
        }
        return { status: res.status, headers: res.headers, buffer, text, data, ms: Date.now() - started, url, method };
      } catch (error) {
        if (i >= attempts) throw new Error(`${method} ${url} failed: ${error.cause?.code ?? error.name}: ${error.message}`);
        await sleep(5_000);
      }
    }
  }

  get(path, options) {
    return this.request(path, { ...options, method: "GET" });
  }
  post(path, json = {}, options) {
    return this.request(path, { ...options, method: "POST", json });
  }
  put(path, json = {}, options) {
    return this.request(path, { ...options, method: "PUT", json });
  }
  patch(path, json = {}, options) {
    return this.request(path, { ...options, method: "PATCH", json });
  }
  delete(path, options) {
    return this.request(path, { ...options, method: "DELETE" });
  }
  upload(path, field, bytes, type, name, options = {}) {
    const form = new FormData();
    form.append(field, new Blob([bytes], { type }), name);
    return this.request(path, { timeout: 120_000, ...options, method: "POST", body: form });
  }
}

/** Assert on the status and show what the server actually said when it differs. Returns the response. */
export function expect(res, status, label = "") {
  const wanted = [status].flat();
  assert.ok(
    wanted.includes(res.status),
    `${label ? `${label}: ` : ""}${res.method} ${res.url} -> ${res.status}, expected ${wanted.join(" or ")}\n    ${res.text.slice(0, 300)}`,
  );
  return res;
}

/** Poll until `check` returns a truthy value or the budget runs out. */
export async function eventually(check, { timeout = 90_000, every = 3_000, what = "condition" } = {}) {
  const end = Date.now() + timeout;
  let last;
  do {
    last = await check();
    if (last) return last;
    await sleep(every);
  } while (Date.now() < end);
  assert.fail(`timed out after ${timeout / 1000}s waiting for ${what}`);
}

/** Runs `worker` over `items`, a few at a time. */
export async function pool(items, size, worker) {
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await worker(items[i]);
      }
    }),
  );
  return results;
}
