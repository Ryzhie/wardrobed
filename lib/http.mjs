// Tiny HTTP adapter shared by the Vercel serverless functions under api/.
// Works with Vercel's Node (req, res) helpers and with plain mock objects in
// tests. Adds CORS headers, parses GET query / POST JSON body and maps
// WardrobedError to a 400 JSON response.
import { WardrobedError } from "./core.mjs";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function isWardrobedError(error) {
  return error instanceof WardrobedError || error?.name === "WardrobedError";
}

function applyHeaders(res, extra = {}) {
  const headers = { ...CORS_HEADERS, ...extra };
  if (typeof res.setHeader === "function") {
    for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  } else {
    res.headers = { ...(res.headers ?? {}), ...headers };
  }
}

export function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  applyHeaders(res, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.statusCode = status;
  if (typeof res.end === "function") res.end(body);
  else res.body = body;
}

function queryFromRequest(req) {
  if (req.query && typeof req.query === "object") {
    const out = {};
    for (const [key, value] of Object.entries(req.query)) {
      out[key] = Array.isArray(value) && value.length === 1 ? value[0] : value;
    }
    return out;
  }
  if (typeof req.url === "string") {
    try {
      const url = new URL(req.url, "http://localhost");
      return Object.fromEntries(url.searchParams.entries());
    } catch {
      return {};
    }
  }
  return {};
}

export async function readParams(req) {
  const method = (req.method ?? "GET").toUpperCase();
  const query = queryFromRequest(req);
  if (method === "GET" || method === "HEAD") return query;
  let body = req.body;
  if (typeof body === "string") {
    const trimmed = body.trim();
    if (!trimmed) body = {};
    else {
      try {
        body = JSON.parse(trimmed);
      } catch {
        throw new WardrobedError("Request body must be valid JSON.");
      }
    }
  }
  if (body === undefined || body === null) body = {};
  if (typeof body !== "object" || Array.isArray(body)) {
    throw new WardrobedError("Request body must be a JSON object.");
  }
  return { ...query, ...body };
}

export function createApiHandler(operation) {
  return async function handler(req, res) {
    const method = (req.method ?? "GET").toUpperCase();
    if (method === "OPTIONS") {
      applyHeaders(res);
      res.statusCode = 204;
      if (typeof res.end === "function") res.end();
      return;
    }
    if (method !== "GET" && method !== "POST") {
      sendJson(res, 405, { error: `Method ${method} not allowed. Use GET or POST.` }, { Allow: "GET, POST, OPTIONS" });
      return;
    }
    let params;
    try {
      params = await readParams(req);
    } catch (error) {
      sendJson(res, isWardrobedError(error) ? error.status ?? 400 : 400, { error: error?.message ?? "Bad request." });
      return;
    }
    try {
      const payload = await operation(params);
      sendJson(res, 200, payload);
    } catch (error) {
      if (isWardrobedError(error)) {
        sendJson(res, error.status ?? 400, {
          error: error.message,
          ...(error.details?.length ? { details: error.details } : {}),
        });
        return;
      }
      console.error("wardrobed-api: unhandled error —", error?.stack ?? error);
      sendJson(res, 500, { error: "Internal server error." });
    }
  };
}
