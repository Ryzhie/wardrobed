#!/usr/bin/env node
// Wardrobed HTTP API check.
// Usage: node scripts/api-check.mjs
// Imports the Vercel serverless handlers under api/ with mock (req, res)
// objects and asserts JSON payloads, CORS headers, validation and errors.
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENGINE = path.join(ROOT, "dist-engine", "wardrobed-engine.mjs");

const results = [];
function check(id, ok, detail = "") {
  results.push({ id, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? "PASS" : "FAIL"} ${id}${detail ? " :: " + detail : ""}`);
}

const build = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build-engine.mjs")], {
  cwd: ROOT,
  encoding: "utf8",
});
if (build.status !== 0) {
  console.error(build.stderr || build.stdout);
  process.exit(2);
}

const engine = await import(pathToFileURL(ENGINE).href);
const core = await import(pathToFileURL(path.join(ROOT, "lib", "core.mjs")).href);
const handlers = {
  index: (await import(pathToFileURL(path.join(ROOT, "api", "index.js")).href)).default,
  items: (await import(pathToFileURL(path.join(ROOT, "api", "items.js")).href)).default,
  suggest: (await import(pathToFileURL(path.join(ROOT, "api", "suggest.js")).href)).default,
  score: (await import(pathToFileURL(path.join(ROOT, "api", "score.js")).href)).default,
  explain: (await import(pathToFileURL(path.join(ROOT, "api", "explain.js")).href)).default,
  plan: (await import(pathToFileURL(path.join(ROOT, "api", "plan.js")).href)).default,
};
const CHECK_KEYS = ["colour", "style", "weather", "freshness", "layers"];

function mockRes() {
  const res = {
    statusCode: 0,
    headers: {},
    body: undefined,
    ended: false,
    setHeader(key, value) {
      res.headers[key.toLowerCase()] = value;
    },
    end(body) {
      res.body = body;
      res.ended = true;
    },
  };
  return res;
}

async function callApi(handler, { method = "GET", query, body, url } = {}) {
  const req = { method, query, body, url, headers: {} };
  const res = mockRes();
  await handler(req, res);
  let json = null;
  if (typeof res.body === "string") {
    try {
      json = JSON.parse(res.body);
    } catch {
      json = null;
    }
  }
  return { status: res.statusCode, headers: res.headers, body: res.body, json, ended: res.ended };
}

function hasCors(res) {
  return (
    res.headers["access-control-allow-origin"] === "*" &&
    String(res.headers["access-control-allow-methods"] ?? "").includes("POST") &&
    String(res.headers["access-control-allow-headers"] ?? "").includes("Content-Type")
  );
}

function hasFiveChecks(checks) {
  return (
    checks &&
    typeof checks === "object" &&
    CHECK_KEYS.every((key) => Number.isInteger(checks[key]) && checks[key] >= 1 && checks[key] <= 5)
  );
}

// --- index ----------------------------------------------------------------
{
  const res = await callApi(handlers.index, { method: "GET" });
  const packIds = (res.json?.engine?.packs ?? []).map((pack) => pack.id);
  check(
    "api.index",
    res.status === 200 &&
      res.json?.name === "wardrobed-api" &&
      res.json.engine?.items === 18 &&
      JSON.stringify(packIds) === JSON.stringify(["uniform", "smart", "casual"]) &&
      JSON.stringify(res.json.engine?.defaultPacks) === JSON.stringify(["uniform", "smart", "casual"]) &&
      Object.keys(res.json.endpoints ?? {}).length === 5 &&
      hasCors(res),
    `endpoints=${Object.keys(res.json?.endpoints ?? {}).length} packs=${packIds.join(",")}`,
  );
}

// --- items ----------------------------------------------------------------
{
  const res = await callApi(handlers.items, { method: "GET", query: { category: "top" } });
  check(
    "api.items.get",
    res.status === 200 &&
      res.json?.count === 6 &&
      res.json.items.length === 6 &&
      res.json.items.every((item) => item.category === "top" && Array.isArray(item.uniform) && typeof item.smartCasual === "boolean") &&
      hasCors(res) &&
      String(res.headers["content-type"]).includes("application/json") &&
      res.headers["cache-control"] === "no-store",
    `count=${res.json?.count}`,
  );
}
{
  const res = await callApi(handlers.items, { method: "POST", body: { clean: true, laundry: ["12", "05"] } });
  const ids = res.json?.items.map((item) => item.id) ?? [];
  check("api.items.post", res.status === 200 && res.json?.count === 16 && !ids.includes("12") && !ids.includes("05"), `count=${res.json?.count}`);
}
{
  const res = await callApi(handlers.items, { method: "POST", body: '{"category":"accessory"}' });
  check("api.items.postStringBody", res.status === 200 && res.json?.count === 2, `count=${res.json?.count}`);
}
{
  const res = await callApi(handlers.items, { method: "GET", query: { clean: "true", laundry: "12" } });
  check("api.items.cleanQuery", res.status === 200 && res.json?.count === 17, `count=${res.json?.count}`);
}
{
  const res = await callApi(handlers.items, { method: "GET", query: { category: "accessory", detail: "full" } });
  check(
    "api.items.fullDetail",
    res.status === 200 && res.json?.items.every((item) => typeof item.note === "string" && Array.isArray(item.tags)),
  );
}
{
  const res = await callApi(handlers.items, { method: "GET", query: { category: "hat" } });
  check(
    "api.items.invalidCategory",
    res.status === 400 && res.json?.error?.includes("category") && hasCors(res),
    `status=${res.status}`,
  );
}
{
  const res = await callApi(handlers.items, { method: "GET", query: { laundry: "99" } });
  check("api.items.unknownLaundry", res.status === 400 && res.json?.error?.includes("99"), `status=${res.status}`);
}
{
  const res = await callApi(handlers.items, { method: "GET", url: "/api/items?category=layer" });
  check("api.items.urlQueryFallback", res.status === 200 && res.json?.count === 4, `count=${res.json?.count}`);
}

// --- suggest --------------------------------------------------------------
{
  const res = await callApi(handlers.suggest, {
    method: "GET",
    query: { slot: "dress", dayType: "formal", weather: "cold", limit: "2" },
  });
  const outfits = res.json?.outfits ?? [];
  const ok =
    res.status === 200 &&
    res.json?.count === 2 &&
    outfits.length === 2 &&
    JSON.stringify(res.json?.query?.packs) === JSON.stringify(["uniform", "smart", "casual"]) &&
    outfits.every(
      (outfit, index) =>
        hasFiveChecks(outfit.checks) &&
        typeof outfit.title === "string" &&
        Array.isArray(outfit.pieces) &&
        outfit.pieces.length >= 2 &&
        Array.isArray(outfit.reasons) &&
        outfit.reasons.length >= 1 &&
        (index === 0 || outfits[index - 1].score >= outfit.score),
    ) &&
    hasCors(res);
  check("api.suggest.get", ok, outfits[0] ? `${outfits[0].id} score=${outfits[0].score}` : "no outfits");
}
{
  const res = await callApi(handlers.suggest, {
    method: "POST",
    body: { slot: "home", dayType: "weekend", weather: "warm", limit: 3 },
  });
  const noLayers = res.json?.outfits?.every((outfit) => outfit.pieces.every((piece) => piece.role !== "layer"));
  check("api.suggest.post", res.status === 200 && res.json?.count === 3 && noLayers, `count=${res.json?.count}`);
}
{
  const res = await callApi(handlers.suggest, {
    method: "GET",
    query: { slot: "moon", dayType: "formal", weather: "cold" },
  });
  check("api.suggest.invalidSlot", res.status === 400 && res.json?.error?.includes("slot") && hasCors(res), `status=${res.status}`);
}
{
  const res = await callApi(handlers.suggest, { method: "GET", query: { slot: "dress" } });
  check("api.suggest.missingField", res.status === 400 && res.json?.error?.includes("dayType"), `status=${res.status}`);
}
{
  const res = await callApi(handlers.suggest, {
    method: "GET",
    query: { slot: "dress", dayType: "formal", weather: "cold", limit: "3", packs: "smart" },
  });
  const outfits = res.json?.outfits ?? [];
  const ok =
    res.status === 200 &&
    JSON.stringify(res.json?.query?.packs) === JSON.stringify(["smart"]) &&
    outfits.length > 0 &&
    outfits.every((outfit) => {
      const top = engine.ITEM_BY_ID[outfit.pieces.find((piece) => piece.role === "top")?.id];
      const bottom = engine.ITEM_BY_ID[outfit.pieces.find((piece) => piece.role === "bottom")?.id];
      return (
        !outfit.pieces.some((piece) => piece.role === "accessory") &&
        engine.isSmartCasualTop(top) &&
        engine.isSmartCasualBottom(bottom)
      );
    });
  check("api.suggest.packsSmart", ok, outfits[0] ? outfits[0].id : "no outfits");
}
{
  const res = await callApi(handlers.suggest, {
    method: "POST",
    body: { slot: "dress", dayType: "formal", weather: "cold", packs: ["uniform", "casual"], limit: 2 },
  });
  const outfits = res.json?.outfits ?? [];
  const ok =
    res.status === 200 &&
    JSON.stringify(res.json?.query?.packs) === JSON.stringify(["uniform", "casual"]) &&
    outfits.length > 0 &&
    outfits.every((outfit) => outfit.pieces.some((piece) => piece.role === "accessory"));
  check("api.suggest.packsPostArray", ok, outfits[0] ? outfits[0].id : "no outfits");
}
{
  const res = await callApi(handlers.suggest, {
    method: "GET",
    query: { slot: "dress", dayType: "formal", weather: "cold", packs: "none" },
  });
  check(
    "api.suggest.packsNone",
    res.status === 200 && JSON.stringify(res.json?.query?.packs) === JSON.stringify([]) && res.json?.count === 0,
    `count=${res.json?.count}`,
  );
}
{
  const res = await callApi(handlers.suggest, {
    method: "GET",
    query: { slot: "dress", dayType: "formal", weather: "cold", packs: "nope" },
  });
  check(
    "api.suggest.invalidPack",
    res.status === 400 && res.json?.error?.includes("Unknown pack") && res.json?.error?.includes("uniform, smart, casual") && hasCors(res),
    `status=${res.status}`,
  );
}

// --- score ----------------------------------------------------------------
const SCORE_QUERY = {
  top: "04",
  bottom: "15",
  layers: "18",
  accessory: "16",
  slot: "dress",
  dayType: "formal",
  weather: "cold",
};
{
  const res = await callApi(handlers.score, { method: "GET", query: SCORE_QUERY });
  const ref = core.scoreOutfitSelection({
    top: "04",
    bottom: "15",
    layers: "18",
    accessory: "16",
    slot: "dress",
    dayType: "formal",
    weather: "cold",
  });
  check(
    "api.score.get",
    res.status === 200 &&
      res.json?.valid === true &&
      res.json.score === 99 &&
      hasFiveChecks(res.json.checks) &&
      res.json.errors.length === 0 &&
      res.json.warnings.length === 0 &&
      JSON.stringify(res.json) === JSON.stringify(ref) &&
      hasCors(res),
    res.json ? `score=${res.json.score} total=${res.json.total}` : `status=${res.status}`,
  );
}
{
  const res = await callApi(handlers.score, {
    method: "POST",
    body: { top: "04", bottom: "15", layers: ["18"], accessory: "16", inner: "thermal", slot: "dress", dayType: "formal", weather: "cold" },
  });
  check(
    "api.score.post",
    res.status === 200 && res.json?.valid === true && res.json.outfit.inner === "thermal" && res.json.checks.layers === 5,
    `inner=${res.json?.outfit?.inner}`,
  );
}
{
  const res = await callApi(handlers.score, {
    method: "GET",
    query: { top: "99", bottom: "15", slot: "dress", dayType: "formal", weather: "cold" },
  });
  check(
    "api.score.unknownItem",
    res.status === 200 && res.json?.valid === false && res.json.outfit === null && res.json.errors.includes("Top item 99 was not found."),
    JSON.stringify(res.json?.errors),
  );
}
{
  const res = await callApi(handlers.score, {
    method: "GET",
    query: { bottom: "15", slot: "dress", dayType: "formal", weather: "cold" },
  });
  check("api.score.missingTop", res.status === 400 && res.json?.error?.includes("top"), `status=${res.status}`);
}
{
  const res = await callApi(handlers.score, {
    method: "GET",
    query: { ...SCORE_QUERY, inner: "parka" },
  });
  check("api.score.invalidInner", res.status === 400 && res.json?.error?.includes("inner"), `status=${res.status}`);
}
{
  const res = await callApi(handlers.score, {
    method: "GET",
    query: { ...SCORE_QUERY, packs: "smart" },
  });
  check(
    "api.score.packsSmart",
    res.status === 200 &&
      res.json?.valid === true &&
      JSON.stringify(res.json.query.packs) === JSON.stringify(["smart"]) &&
      res.json.warnings.includes("Ties don't belong in the smart-casual slot."),
    JSON.stringify(res.json?.warnings),
  );
}
{
  const res = await callApi(handlers.score, {
    method: "GET",
    query: { top: "04", bottom: "15", slot: "dress", dayType: "formal", weather: "cold", packs: "none" },
  });
  check(
    "api.score.packsNone",
    res.status === 200 &&
      res.json?.valid === true &&
      JSON.stringify(res.json.query.packs) === JSON.stringify([]) &&
      res.json.warnings.some((warning) => warning.includes("No dress-code pack is active")),
    JSON.stringify(res.json?.warnings),
  );
}

// --- explain --------------------------------------------------------------
{
  const scoreRes = await callApi(handlers.score, { method: "GET", query: SCORE_QUERY });
  const res = await callApi(handlers.explain, { method: "GET", query: SCORE_QUERY });
  const j = res.json;
  const ok =
    res.status === 200 &&
    j?.valid === true &&
    j.score === scoreRes.json.score &&
    Array.isArray(j.checks) &&
    j.checks.length === 5 &&
    CHECK_KEYS.every((key, index) => j.checks[index].key === key) &&
    j.checks.every(
      (row) =>
        typeof row.label === "string" &&
        Number.isInteger(row.score) &&
        (row.verdict === "pass" || row.verdict === "below-bar") &&
        typeof row.measures === "string" &&
        row.measures.length > 0 &&
        typeof row.explanation === "string" &&
        row.explanation.length > 0,
    ) &&
    JSON.stringify(j.reasons) === JSON.stringify(scoreRes.json.reasons) &&
    hasCors(res);
  check("api.explain.get", ok, j ? j.checks.map((row) => `${row.key}:${row.score}`).join(" ") : `status=${res.status}`);
}

// --- plan -----------------------------------------------------------------
{
  const res = await callApi(handlers.plan, {
    method: "GET",
    query: { weather: "cold", days: "7", start: "2026-12-28" },
  });
  const j = res.json;
  const ok =
    res.status === 200 &&
    j?.dayCount === 7 &&
    j.slotCount === 14 &&
    j.plannedCount === 14 &&
    j.missing.length === 0 &&
    j.days.length === 7 &&
    j.days[0].date === "2026-12-28" &&
    j.days[0].dayKey === "mon" &&
    JSON.stringify(j.days[0].slots.map((slot) => slot.slot)) === JSON.stringify(["home", "dress"]) &&
    j.days.every((day) =>
      day.slots.every((slot) => slot.outfit && typeof slot.outfit.title === "string" && hasFiveChecks(slot.outfit.checks)),
    ) &&
    hasCors(res);
  check("api.plan.get", ok, j ? `days=${j.dayCount} slots=${j.slotCount} planned=${j.plannedCount}` : `status=${res.status}`);
}
{
  const res = await callApi(handlers.plan, {
    method: "POST",
    body: { weather: "warm", days: 3, start: "2026-12-28" },
  });
  check("api.plan.post", res.status === 200 && res.json?.dayCount === 3 && res.json.slotCount === 6, `slots=${res.json?.slotCount}`);
}
{
  const res = await callApi(handlers.plan, {
    method: "GET",
    query: { weather: "cold", days: "7", start: "2026-12-28", packs: "casual" },
  });
  const j = res.json;
  const ok =
    res.status === 200 &&
    JSON.stringify(j?.query?.packs) === JSON.stringify(["casual"]) &&
    j.dayCount === 7 &&
    j.slotCount === 14 &&
    j.plannedCount === 14 &&
    j.days.every(
      (day) =>
        day.dayType === "weekend" &&
        JSON.stringify(day.slots.map((slot) => slot.slot)) === JSON.stringify(["home", "out"]),
    );
  check("api.plan.packsCasual", ok, j ? j.days.map((day) => day.dayType).join(",") : `status=${res.status}`);
}
{
  const res = await callApi(handlers.plan, {
    method: "POST",
    body: { weather: "cold", days: 7, start: "2026-12-28", packs: ["smart"] },
  });
  const j = res.json;
  const ok =
    res.status === 200 &&
    JSON.stringify(j?.query?.packs) === JSON.stringify(["smart"]) &&
    j.days.slice(0, 5).every((day) => day.dayType === "smart") &&
    j.days.slice(5).every((day) => day.dayType === "weekend");
  check("api.plan.packsSmart", ok, j ? j.days.map((day) => day.dayType).join(",") : `status=${res.status}`);
}
{
  const res = await callApi(handlers.plan, { method: "GET", query: { days: "9" } });
  check("api.plan.invalidDays", res.status === 400 && res.json?.error?.includes("days"), `status=${res.status}`);
}
{
  const res = await callApi(handlers.plan, { method: "GET", query: { start: "2026-02-31" } });
  check("api.plan.invalidDate", res.status === 400 && res.json?.error?.includes("start"), `status=${res.status}`);
}

// --- CORS / methods / bad bodies ------------------------------------------
{
  const res = await callApi(handlers.suggest, { method: "OPTIONS" });
  check(
    "api.options",
    res.status === 204 &&
      res.ended === true &&
      res.body === undefined &&
      res.headers["access-control-allow-origin"] === "*" &&
      String(res.headers["access-control-allow-methods"]).includes("OPTIONS") &&
      String(res.headers["access-control-allow-headers"]).includes("Content-Type"),
    `status=${res.status}`,
  );
}
{
  const res = await callApi(handlers.items, { method: "DELETE" });
  check(
    "api.methodNotAllowed",
    res.status === 405 &&
      res.json?.error?.includes("DELETE") &&
      String(res.headers.allow).includes("GET") &&
      hasCors(res),
    `status=${res.status}`,
  );
}
{
  const res = await callApi(handlers.score, { method: "POST", body: "{not json" });
  check("api.badJson", res.status === 400 && res.json?.error?.includes("valid JSON") && hasCors(res), `status=${res.status}`);
}
{
  const res = await callApi(handlers.score, { method: "POST", body: "[1,2]" });
  check("api.arrayBody", res.status === 400 && res.json?.error?.includes("JSON object"), `status=${res.status}`);
}
{
  const res = await callApi(handlers.suggest, {
    method: "POST",
    query: { slot: "dress", dayType: "formal" },
    body: { weather: "cold", limit: 1 },
  });
  check("api.queryPlusBody", res.status === 200 && res.json?.count === 1, `count=${res.json?.count}`);
}

const passed = results.filter((r) => r.ok).length;
const failed = results.length - passed;
console.log(`\n${passed}/${results.length} checks passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
