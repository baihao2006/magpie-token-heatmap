import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  clearSavedToken,
  DEFAULT_PORT,
  validateConfigPatch,
  writeSavedToken,
} from "./config.mjs";
import { getAuthStatus, resetGhTokenCache } from "./publisher.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.join(__dirname, "ui");
const MAX_BODY_BYTES = 64 * 1024;

const CSP_HEADER = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

function isLoopbackHost(hostHeader) {
  if (!hostHeader) return true;
  const h = String(hostHeader).trim().toLowerCase();
  return (
    /^127\.0\.0\.1(:\d+)?$/.test(h) ||
    /^localhost(:\d+)?$/.test(h) ||
    /^\[::1\](:\d+)?$/.test(h)
  );
}

function isAllowedOrigin(originHeader) {
  if (!originHeader) return true;
  const o = String(originHeader).trim();
  if (o === "null") return true; // sandbox="allow-scripts" iframe (desktop & magpie web)
  try {
    const u = new URL(o);
    return (
      (u.protocol === "http:" || u.protocol === "https:") &&
      (u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "::1" || u.hostname === "[::1]")
    );
  } catch {
    return false;
  }
}

function constantTimeEqual(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function readBodyText(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res, status, data, origin) {
  const payload = JSON.stringify(data);
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": CSP_HEADER,
  };
  if (origin === "null") {
    // Allow sandboxed opaque-origin iframe reads on API responses (GET / HTML intentionally omits ACAO)
    headers["Access-Control-Allow-Origin"] = "null";
  }
  res.writeHead(status, headers);
  res.end(payload);
}

function sendText(res, status, contentType, body, extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": CSP_HEADER,
    ...extraHeaders,
  });
  res.end(body);
}

function readUiAsset(filename) {
  return fs.readFileSync(path.join(UI_DIR, filename), "utf8");
}

function tryListen(server, port) {
  return new Promise((resolve) => {
    const onError = (err) => {
      server.removeListener("listening", onListening);
      resolve({ ok: false, error: err });
    };
    const onListening = () => {
      server.removeListener("error", onError);
      const addr = server.address();
      resolve({ ok: true, port: typeof addr === "object" && addr ? addr.port : port });
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}

export async function startServiceServer(scheduler, opts = {}) {
  const parsedPort = opts.port !== undefined && opts.port !== null ? Number(opts.port) : NaN;
  const requestedPort = Number.isInteger(parsedPort) && parsedPort >= 0 ? parsedPort : DEFAULT_PORT;
  const csrfToken = crypto.randomBytes(24).toString("base64url");
  const retries = typeof opts.retries === "number" ? opts.retries : 5;
  const retryDelayMs = typeof opts.retryDelayMs === "number" ? opts.retryDelayMs : 200;

  const verifyCsrf = (req, bodyObj) => {
    const fromBody = bodyObj && typeof bodyObj === "object" ? bodyObj._csrf : "";
    const fromHeader = req.headers["x-heatmap-token"] || "";
    return constantTimeEqual(fromBody, csrfToken) || constantTimeEqual(fromHeader, csrfToken);
  };

  const server = http.createServer(async (req, res) => {
    const host = req.headers.host;
    if (!isLoopbackHost(host)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden: non-loopback Host header.");
      return;
    }

    const origin = req.headers.origin;
    if (origin && !isAllowedOrigin(origin)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden: disallowed Origin.");
      return;
    }

    const url = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = url.pathname;
    const method = (req.method || "GET").toUpperCase();

    // Graceful CORS preflight response for sandboxed opaque origins
    if (method === "OPTIONS") {
      const headers = {
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Heatmap-Token",
        "Access-Control-Max-Age": "600",
        "Cache-Control": "no-store",
      };
      if (origin === "null") headers["Access-Control-Allow-Origin"] = "null";
      else if (origin) headers["Access-Control-Allow-Origin"] = origin;
      res.writeHead(204, headers);
      res.end();
      return;
    }

    try {
      // Static UI shell (NO Access-Control-Allow-Origin so third-party tabs cannot read _csrf)
      if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        const html = readUiAsset("app.html").replace("__HM_CSRF_TOKEN__", csrfToken);
        sendText(res, 200, "text/html; charset=utf-8", html);
        return;
      }
      if (method === "GET" && pathname === "/app.css") {
        sendText(res, 200, "text/css; charset=utf-8", readUiAsset("app.css"));
        return;
      }
      if (method === "GET" && pathname === "/app.js") {
        sendText(res, 200, "application/javascript; charset=utf-8", readUiAsset("app.js"));
        return;
      }

      // Live SVG preview
      if (method === "GET" && pathname === "/api/preview") {
        const theme = url.searchParams.get("theme") === "light" ? "light" : "dark";
        const metric = url.searchParams.get("metric") || "tokens";
        const preset = url.searchParams.get("preset") || undefined;
        const lang = url.searchParams.get("lang") || undefined;
        const showSummary = url.searchParams.has("showSummary")
          ? url.searchParams.get("showSummary") !== "0" && url.searchParams.get("showSummary") !== "false"
          : undefined;
        const showUpdated = url.searchParams.has("showUpdated")
          ? url.searchParams.get("showUpdated") !== "0" && url.searchParams.get("showUpdated") !== "false"
          : undefined;
        const showLegend = url.searchParams.has("showLegend")
          ? url.searchParams.get("showLegend") !== "0" && url.searchParams.get("showLegend") !== "false"
          : undefined;
        const refresh = url.searchParams.get("refresh") === "1";

        const result = await scheduler.renderPreviewSvg({
          theme,
          metric,
          preset,
          lang,
          showSummary,
          showUpdated,
          showLegend,
          refresh,
        });
        const extra = {
          "X-Magpie-Source-Mode": result.meta.sourceMode || "unknown",
        };
        if (origin === "null") extra["Access-Control-Allow-Origin"] = "null";
        sendText(res, 200, "image/svg+xml; charset=utf-8", result.svg, extra);
        return;
      }

      // Read status + config (never includes raw PAT)
      if (method === "GET" && pathname === "/api/status") {
        const status = await scheduler.getStatus();
        sendJson(res, 200, status, origin);
        return;
      }

      if (method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, { ok: true, name: "magpie-token-heatmap" }, origin);
        return;
      }

      // Mutating POST routes require valid per-process CSRF token
      if (method === "POST" && (pathname === "/api/config" || pathname === "/api/token" || pathname === "/api/sync")) {
        const raw = await readBodyText(req);
        let body = {};
        if (raw.trim()) {
          try {
            body = JSON.parse(raw);
          } catch {
            sendJson(res, 400, { ok: false, error: "Invalid JSON payload." }, origin);
            return;
          }
        }
        if (!verifyCsrf(req, body)) {
          sendJson(res, 403, { ok: false, error: "Invalid or missing CSRF token. Reload the page and retry." }, origin);
          return;
        }
        const { _csrf: _drop, ...payload } = body;

        if (pathname === "/api/config") {
          const errors = validateConfigPatch(payload);
          if (errors.length > 0) {
            sendJson(res, 400, { ok: false, error: errors.join(" ") }, origin);
            return;
          }
          const updated = scheduler.updateConfig(payload);
          const status = await scheduler.getStatus();
          sendJson(res, 200, { ok: true, config: updated, status }, origin);
          return;
        }

        if (pathname === "/api/token") {
          const action = payload.action || (payload.token ? "set" : "clear");
          const paths = scheduler.paths();
          if (action === "clear") {
            clearSavedToken(paths);
            resetGhTokenCache();
          } else {
            const tok = typeof payload.token === "string" ? payload.token.trim() : "";
            if (!tok) {
              sendJson(res, 400, { ok: false, error: "Token cannot be empty." }, origin);
              return;
            }
            writeSavedToken(paths, tok);
          }
          const auth = await getAuthStatus(paths, { skipCache: true });
          sendJson(res, 200, { ok: true, auth }, origin);
          return;
        }

        if (pathname === "/api/sync") {
          const result = await scheduler.sync({
            reason: "ui-manual",
            force: payload.force !== false,
            allowFallback: Boolean(payload.allowFallback),
          });
          const status = await scheduler.getStatus();
          sendJson(res, result.ok ? 200 : 500, { ...result, syncStatus: result.status, status }, origin);
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: "Not found." }, origin);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { ok: false, error: msg }, origin);
    }
  });

  let bound = { ok: false, port: requestedPort };
  for (let i = 0; i <= retries; i++) {
    bound = await tryListen(server, requestedPort);
    if (bound.ok) break;
    if (i < retries) {
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }

  let fallback = false;
  if (!bound.ok) {
    // Never hang Magpie's plugin host on a busy port; fall back to an ephemeral loopback port
    fallback = true;
    bound = await tryListen(server, 0);
  }

  const actualPort = bound.ok ? bound.port : null;
  scheduler.setServerInfo({ port: actualPort, requestedPort, fallback });

  if (fallback && actualPort) {
    console.warn(
      `[magpie-token-heatmap] Port ${requestedPort} was busy; fallback server listening on 127.0.0.1:${actualPort}. Set plugin option "port" to match if the sidebar page cannot connect.`
    );
  }

  return {
    server,
    port: actualPort,
    requestedPort,
    fallback,
    csrfToken,
    close: () =>
      new Promise((resolve) => {
        try {
          server.close(() => resolve());
        } catch {
          resolve();
        }
      }),
  };
}
