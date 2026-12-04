// Local loopback HTTP server for magpie-quota-4col.
// Security model matches Magpie community page plugins:
// - Binds 127.0.0.1 only
// - Loopback Host validation + Origin validation (allows sandboxed opaque origin "null")
// - Per-start random key injected into index.html on navigation requests only
// - Constant-time key verification on all /api/* endpoints (except /api/ping and /api/icon/*)
import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, extname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
import { loadQuotaBoardData } from "./data.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const UI_ROOT = join(here, "..", "ui");
const THIS_FILE = fileURLToPath(import.meta.url);
const DEFAULT_PORT = 3475;
const SERVICE_ID = "magpie-quota-4col";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

const ICON_EXTS = new Set([".png", ".svg", ".ico", ".webp", ".jpg", ".jpeg"]);

let CONFIG_OVERRIDE = "";

export function configDir() {
  if (CONFIG_OVERRIDE) return CONFIG_OVERRIDE;
  if (process.env.MAGPIE_CONFIG_DIR) return process.env.MAGPIE_CONFIG_DIR;
  try {
    const cwd = process.cwd();
    for (const f of ["quotas.json", "plugins.json", "providers.json", "usage.jsonl"]) {
      if (existsSync(join(cwd, f))) return cwd;
    }
  } catch {}
  const xdg = process.env.XDG_CONFIG_HOME;
  if (xdg && isAbsolute(xdg)) return join(xdg, "magpie");
  return join(os.homedir(), ".config", "magpie");
}

const DEFAULT_PREFS = {
  cols: 4,
  layout: "masonry",
  compact: false,
  mask: true,
  showLeft: true,
  showHidden: false,
  refreshSec: 30,
  expandAll: false,
  expanded: {},
  order: [],
};

function prefsFile(dir) {
  return join(dir, "page-quota-4col", "prefs.json");
}

function readPrefs(dir) {
  try {
    const file = prefsFile(dir);
    if (!existsSync(file)) return { ...DEFAULT_PREFS };
    const raw = JSON.parse(readFileSync(file, "utf8"));
    return {
      ...DEFAULT_PREFS,
      ...(raw && typeof raw === "object" ? raw : {}),
      cols: [2, 3, 4, 5, 6].includes(Number(raw?.cols)) ? Number(raw.cols) : 4,
      layout: raw?.layout === "grid" ? "grid" : "masonry",
      expanded: raw?.expanded && typeof raw.expanded === "object" ? raw.expanded : {},
      order: Array.isArray(raw?.order) ? raw.order.map(String) : [],
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function writePrefs(dir, next) {
  const file = prefsFile(dir);
  mkdirSync(join(dir, "page-quota-4col"), { recursive: true });
  const merged = {
    ...readPrefs(dir),
    ...(next && typeof next === "object" ? next : {}),
  };
  merged.cols = [2, 3, 4, 5, 6].includes(Number(merged.cols)) ? Number(merged.cols) : 4;
  merged.layout = merged.layout === "grid" ? "grid" : "masonry";
  writeFileSync(file, JSON.stringify(merged, null, 2), { encoding: "utf8", mode: 0o600 });
  return merged;
}

function readBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const PKG = (() => {
  try {
    return JSON.parse(readFileSync(join(here, "..", "package.json"), "utf8"));
  } catch {
    return {};
  }
})();

const BUILD_ID = createHash("sha1")
  .update(readFileSync(THIS_FILE))
  .update(String(PKG.version || ""))
  .digest("hex")
  .slice(0, 10);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startServer({ port, configDir: given } = {}) {
  CONFIG_OVERRIDE = given && (existsSync(join(given, "quotas.json")) || existsSync(join(given, "settings.json")))
    ? given
    : "";

  const dir = configDir();
  const KEY = randomBytes(24).toString("base64url");
  let actualPort = 0;
  let OWN = new Set();
  let HOSTS = new Set();

  const setOwn = (p) => {
    actualPort = p;
    OWN = new Set([`http://127.0.0.1:${p}`, `http://localhost:${p}`]);
    HOSTS = new Set([`127.0.0.1:${p}`, `localhost:${p}`]);
  };

  const hostAllowed = (req) => HOSTS.has(String(req.headers.host || "").toLowerCase());
  const originAllowed = (req) => {
    const o = req.headers.origin;
    return o === undefined || o === "null" || OWN.has(o);
  };
  const corsHeaders = (req) => {
    const o = req.headers.origin;
    const h = { vary: "Origin" };
    if (o === "null") h["access-control-allow-origin"] = "null";
    else if (o && OWN.has(o)) h["access-control-allow-origin"] = o;
    return h;
  };
  const send = (res, status, body, type = "application/json; charset=utf-8", withCors = true) => {
    const data = typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body);
    res.writeHead(status, {
      "content-type": type,
      "cache-control": "no-store",
      ...(withCors ? corsHeaders(res.req) : {}),
      "x-content-type-options": "nosniff",
    });
    res.end(data);
  };
  const keyOK = (req) => {
    const got = Buffer.from(String(req.headers["x-magpie-4col-key"] || ""));
    const want = Buffer.from(KEY);
    return got.length === want.length && timingSafeEqual(got, want);
  };

  // Short cache to keep rapid UI reloads snappy
  let cachedPayload = null;
  let cachedAt = 0;
  let inflight = null;

  async function getQuotas(force = false) {
    if (!force && cachedPayload && Date.now() - cachedAt < 4000) {
      return cachedPayload;
    }
    if (inflight) return inflight;
    inflight = loadQuotaBoardData(dir)
      .then((data) => {
        cachedPayload = data;
        cachedAt = Date.now();
        return data;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://127.0.0.1:${actualPort || DEFAULT_PORT}`);
    const pathname = url.pathname;

    if (!hostAllowed(req)) return send(res, 403, { error: "invalid host" }, undefined, false);
    if (!originAllowed(req)) return send(res, 403, { error: "cross-origin not allowed" });

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        ...corsHeaders(req),
        "access-control-allow-methods": "GET,POST,OPTIONS",
        "access-control-allow-headers": "content-type, x-magpie-4col-key",
        "access-control-max-age": "86400",
      });
      return res.end();
    }

    try {
      if (pathname === "/api/ping") {
        return send(res, 200, { ok: true, service: SERVICE_ID, build: BUILD_ID, port: actualPort });
      }

      if (pathname.startsWith("/api/icon/")) {
        const name = basename(decodeURIComponent(pathname.slice("/api/icon/".length)));
        const ext = extname(name).toLowerCase();
        if (!/^[a-zA-Z0-9._-]+$/.test(name) || !ICON_EXTS.has(ext)) {
          return send(res, 400, { error: "invalid icon" }, undefined, false);
        }
        const iconPath = join(dir, "icons", name);
        const buf = await readFile(iconPath).catch(() => null);
        if (!buf) return send(res, 404, "not found", "text/plain; charset=utf-8", false);
        res.writeHead(200, {
          "content-type": MIME[ext] || "application/octet-stream",
          "cache-control": "public, max-age=86400",
          "x-content-type-options": "nosniff",
        });
        return res.end(buf);
      }

      if (pathname.startsWith("/api/")) {
        if (!keyOK(req)) {
          return send(res, 401, { error: "unauthorized: missing x-magpie-4col-key" });
        }
        if (pathname === "/api/quotas") {
          const force = req.method === "POST" || url.searchParams.get("force") === "1";
          const data = await getQuotas(force);
          const prefs = readPrefs(dir);
          return send(res, 200, { ...data, prefs });
        }
        if (pathname === "/api/prefs") {
          if (req.method === "POST") {
            const raw = await readBody(req);
            const body = raw ? JSON.parse(raw) : {};
            const saved = writePrefs(dir, body);
            return send(res, 200, saved);
          }
          return send(res, 200, readPrefs(dir));
        }
        return send(res, 404, { error: "not found" });
      }

      // Static UI files
      const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const file = join(UI_ROOT, rel);
      if (!file.startsWith(UI_ROOT)) return send(res, 403, { error: "forbidden" }, undefined, false);
      const data = await readFile(file).catch(() => null);
      if (!data) return send(res, 404, "not found", "text/plain; charset=utf-8", false);
      const type = MIME[extname(file).toLowerCase()] || "application/octet-stream";

      if (rel === "index.html") {
        const mode = String(req.headers["sec-fetch-mode"] || "");
        if (mode && mode !== "navigate") {
          return send(res, 403, { error: "cross-origin page read not allowed" }, undefined, false);
        }
        const html = data
          .toString("utf8")
          .replace("<head>", `<head>\n  <meta name="magpie-4col-key" content="${KEY}">`);
        return send(res, 200, html, type, false);
      }

      return send(res, 200, data, type, false);
    } catch (err) {
      if (res.headersSent) {
        try { res.end(); } catch {}
        return;
      }
      return send(res, 500, { error: String(err?.message || err) });
    }
  });

  const rawWant = port ?? process.env.MAGPIE_QUOTA_4COL_PORT;
  let target = DEFAULT_PORT;
  if (rawWant !== undefined && rawWant !== null && rawWant !== "" && Number.isFinite(Number(rawWant))) {
    const n = Number(rawWant);
    if (Number.isInteger(n) && n >= 0 && n <= 65535) target = n;
  }

  const probe = async (p) => {
    try {
      const r = await fetch(`http://127.0.0.1:${p}/api/ping`, { signal: AbortSignal.timeout(800) });
      if (!r.ok) return null;
      const j = await r.json();
      return j && j.service === SERVICE_ID ? j : null;
    } catch {
      return null;
    }
  };

  const bindOnce = (p) =>
    new Promise((resolve, reject) => {
      const cleanup = () => {
        server.removeListener("listening", onOk);
        server.removeListener("error", onErr);
      };
      const onOk = () => {
        cleanup();
        setOwn(server.address().port);
        resolve(true);
      };
      const onErr = (e) => {
        cleanup();
        if (e.code !== "EADDRINUSE" && e.code !== "EACCES") reject(e);
        else resolve(false);
      };
      server.once("listening", onOk);
      server.once("error", onErr);
      server.listen(p, "127.0.0.1");
    });

  const takeover = (p) => {
    (async () => {
      for (;;) {
        await sleep(1000);
        try {
          if (await bindOnce(p)) {
            console.log(`[${SERVICE_ID}] took over port ${p} (build ${BUILD_ID})`);
            return;
          }
        } catch {
          return;
        }
      }
    })();
  };

  const reused = (p) => ({
    port: p,
    listening: false,
    reused: true,
    server,
    close: async () => { if (server.listening) server.close(); },
  });

  const deadline = Date.now() + 20000;
  let foreignSince = 0;
  for (;;) {
    if (await bindOnce(target)) break;
    const st = await probe(target);
    if (st) {
      if (st.build === BUILD_ID) {
        await sleep(1200);
        const again = await probe(target);
        if (again && again.build === BUILD_ID) {
          setOwn(target);
          takeover(target);
          return reused(target);
        }
        continue;
      }
      setOwn(target);
      takeover(target);
      return reused(target);
    }
    if (!foreignSince) foreignSince = Date.now();
    if (Date.now() - foreignSince > 4000 || Date.now() >= deadline) {
      throw new Error(`port ${target} is in use — change the plugin's port option`);
    }
    await sleep(150);
  }

  console.log(`[${SERVICE_ID}] listening on http://127.0.0.1:${actualPort}`);
  return {
    port: actualPort,
    listening: true,
    reused: false,
    server,
    close: async () => { if (server.listening) server.close(); },
  };
}
