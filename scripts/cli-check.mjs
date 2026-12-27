#!/usr/bin/env node
// Wardrobed CLI check.
// Usage: node scripts/cli-check.mjs
// Builds the engine bundle, runs bin/wardrobed.mjs end to end and asserts the
// JSON output against the demo engine itself (buildCustomOutfit, generateOutfits).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "bin", "wardrobed.mjs");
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
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const CHECK_KEYS = ["colour", "style", "weather", "freshness", "layers"];
const DEFAULT_PACKS = ["uniform", "smart", "casual"];
const defaultRules = engine.resolveRules(undefined);
const defaultLearning = engine.pretrainedLearning();

function runCli(args) {
  const res = spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: "utf8", timeout: 30000 });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function runJson(args) {
  const res = runCli([...args, "--json"]);
  let json = null;
  try {
    json = JSON.parse(res.stdout);
  } catch {
    json = null;
  }
  return { ...res, json };
}

function hasFiveChecks(checks) {
  return (
    checks &&
    typeof checks === "object" &&
    CHECK_KEYS.every((key) => Number.isInteger(checks[key]) && checks[key] >= 1 && checks[key] <= 5)
  );
}

// --- version + help -------------------------------------------------------
{
  const res = runCli(["--version"]);
  check("version.matchesPackage", res.status === 0 && res.stdout.trim() === pkg.version, res.stdout.trim());
}
{
  const res = runCli(["help"]);
  const ok = res.status === 0 && ["items", "suggest", "score", "explain", "plan", "mcp"].every((cmd) => res.stdout.includes(cmd));
  check("help.listsCommands", ok);
}
{
  const res = runCli(["help", "suggest"]);
  check(
    "help.command",
    res.status === 0 && res.stdout.includes("--slot") && res.stdout.includes("--day-type") && res.stdout.includes("--packs"),
  );
}
{
  const res = runCli(["help"]);
  check(
    "help.mentionsDemoWardrobeAndPacks",
    res.status === 0 && res.stdout.includes("18-piece demo wardrobe") && res.stdout.includes("uniform | smart | casual"),
  );
}

// --- items ----------------------------------------------------------------
{
  const res = runJson(["items"]);
  const j = res.json;
  check(
    "items.count18",
    res.status === 0 && j && j.count === 18 && j.total === 18 && j.physicalPieces === 18 && j.items.length === 18,
    j ? `count=${j.count} physical=${j.physicalPieces}` : "no json",
  );
  const ok = j && j.items.every((item) =>
    typeof item.id === "string" &&
    typeof item.name === "string" &&
    typeof item.category === "string" &&
    typeof item.color === "string" &&
    typeof item.colorLabel === "string" &&
    Number.isInteger(item.warmth) &&
    Array.isArray(item.contexts) &&
    Array.isArray(item.uniform) &&
    typeof item.smartCasual === "boolean" &&
    typeof item.formality === "string",
  );
  check("items.fields", ok);
}
{
  const res = runJson(["items", "--category", "top"]);
  const expected = engine.BASE_ITEMS.filter((item) => item.category === "top").length;
  const ok = res.status === 0 && res.json && res.json.count === expected && res.json.items.every((item) => item.category === "top");
  check("items.categoryTop", ok, `count=${res.json?.count} expected=${expected}`);
}
{
  const res = runJson(["items", "--category", "layer"]);
  const expected = engine.BASE_ITEMS.filter((item) => item.category === "layer").length;
  check("items.categoryLayer", res.status === 0 && res.json?.count === expected, `count=${res.json?.count}`);
}
{
  const res = runJson(["items", "--clean", "--laundry", "12,05"]);
  const ids = res.json?.items.map((item) => item.id) ?? [];
  check(
    "items.cleanLaundry",
    res.status === 0 && res.json?.count === 16 && !ids.includes("12") && !ids.includes("05") && res.json?.filters.clean === true,
    `count=${res.json?.count}`,
  );
}
{
  const res = runJson(["items", "--category", "top", "--clean", "--laundry", "04"]);
  const ids = res.json?.items.map((item) => item.id) ?? [];
  check("items.cleanCategory", res.status === 0 && !ids.includes("04") && res.json?.count === 5, `count=${res.json?.count}`);
}
{
  const res = runJson(["items", "--category", "accessory", "--detail", "full"]);
  const ok = res.status === 0 && res.json?.items.every((item) =>
    typeof item.note === "string" &&
    Array.isArray(item.tags) &&
    typeof item.fit === "string" &&
    typeof item.fabric === "string" &&
    typeof item.pattern === "string" &&
    Array.isArray(item.style) &&
    typeof item.neckline === "string" &&
    Number.isInteger(item.quantity) &&
    typeof item.useType === "string" &&
    typeof item.condition === "string",
  );
  check("items.fullDetail", ok, `count=${res.json?.count}`);
}
{
  const res = runCli(["items"]);
  const ok = res.status === 0 && res.stdout.includes("18 of 18 items") && res.stdout.includes("CATEGORY") && res.stdout.includes("CONTEXTS");
  check("items.humanTable", ok);
}

// --- suggest --------------------------------------------------------------
{
  const res = runJson(["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--limit", "4"]);
  const j = res.json;
  check("suggest.formalCount", res.status === 0 && j?.count === 4 && j.outfits.length === 4, `count=${j?.count}`);
  const checksOk = j?.outfits.every((outfit) => {
    if (!hasFiveChecks(outfit.checks)) return false;
    const sum = CHECK_KEYS.reduce((total, key) => total + outfit.checks[key], 0);
    const pass = CHECK_KEYS.every((key) => outfit.checks[key] >= 4);
    return outfit.total === sum && outfit.pass === pass;
  });
  check("suggest.fiveChecks", checksOk);
  const sorted = j?.outfits.every((outfit, index) => index === 0 || j.outfits[index - 1].score >= outfit.score);
  check("suggest.sorted", sorted);
  const shapeOk = j?.outfits.every((outfit) =>
    typeof outfit.id === "string" &&
    typeof outfit.title === "string" &&
    outfit.title.length > 0 &&
    Number.isInteger(outfit.score) &&
    outfit.score >= 0 &&
    outfit.score <= 99 &&
    Array.isArray(outfit.pieces) &&
    outfit.pieces.length >= 2 &&
    outfit.pieces.every((piece) => typeof piece.id === "string" && typeof piece.name === "string" && typeof piece.role === "string") &&
    Array.isArray(outfit.reasons) &&
    outfit.reasons.length >= 1,
  );
  check("suggest.piecesReasons", shapeOk);
  check(
    "suggest.defaultPacks",
    JSON.stringify(j?.query?.packs) === JSON.stringify(DEFAULT_PACKS),
    JSON.stringify(j?.query?.packs),
  );
  const formalOk = j?.outfits.every((outfit) => outfit.pieces.some((piece) => piece.role === "accessory"));
  check("suggest.formalHasTie", formalOk);
}
{
  const args = ["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--limit", "3"];
  const res = runJson(args);
  const direct = engine
    .generateOutfits({
      items: engine.BASE_ITEMS,
      laundry: [],
      slot: "dress",
      dayType: "formal",
      weather: "cold",
      worn: {},
      todayIso: "2026-12-28",
      limit: 3,
      learning: defaultLearning,
      rules: defaultRules,
    })
    .map((outfit) => engine.withReasons(outfit, engine.BASE_ITEMS, {}, "2026-12-28", defaultRules));
  const first = res.json?.outfits[0];
  const ref = direct[0];
  const refChecks = Object.fromEntries(ref.checks.map((row) => [row.key, row.score]));
  const ok =
    first &&
    ref &&
    first.id === ref.id &&
    first.score === ref.score &&
    CHECK_KEYS.every((key) => first.checks[key] === refChecks[key]) &&
    JSON.stringify(first.reasons) === JSON.stringify(ref.reasons);
  check("suggest.matchesEngine", ok, first ? `${first.id} ${first.score}` : "no outfit");
}
{
  const res = runJson(["suggest", "--slot", "home", "--day-type", "weekend", "--weather", "warm", "--limit", "5"]);
  const noLayers = res.json?.outfits.every((outfit) => outfit.pieces.every((piece) => piece.role !== "layer"));
  check("suggest.warmNoLayers", res.status === 0 && res.json?.count === 5 && noLayers);
}
{
  const res = runJson(["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--laundry", "04"]);
  check("suggest.laundryExcluded", res.status === 0 && res.json?.count === 0, `count=${res.json?.count}`);
}
{
  const args = ["suggest", "--slot", "out", "--day-type", "weekend", "--weather", "mild", "--limit", "4"];
  const a = runCli([...args, "--json"]);
  const b = runCli([...args, "--json"]);
  check("suggest.deterministic", a.status === 0 && a.stdout === b.stdout && a.stdout.length > 0);
}
{
  const res = runCli(["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--limit", "2"]);
  const ok =
    res.status === 0 &&
    res.stdout.includes("Wardrobed suggest") &&
    res.stdout.includes("packs: uniform, smart, casual") &&
    res.stdout.includes("Checks:") &&
    res.stdout.includes("Why:");
  check("suggest.human", ok);
}

// --- suggest with packs ---------------------------------------------------
{
  const res = runJson(["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--limit", "4", "--packs", "smart"]);
  const j = res.json;
  const outfits = j?.outfits ?? [];
  const smartOk =
    res.status === 0 &&
    JSON.stringify(j?.query?.packs) === JSON.stringify(["smart"]) &&
    outfits.length > 0 &&
    outfits.every((outfit) => {
      const top = engine.ITEM_BY_ID[outfit.pieces.find((piece) => piece.role === "top")?.id];
      const bottom = engine.ITEM_BY_ID[outfit.pieces.find((piece) => piece.role === "bottom")?.id];
      return (
        !outfit.pieces.some((piece) => piece.role === "accessory") &&
        engine.isSmartCasualTop(top) &&
        engine.isSmartCasualBottom(bottom) &&
        outfit.reasons.some((reason) => reason.includes("Smart-casual pick"))
      );
    });
  check("suggest.packsSmart", smartOk, outfits[0] ? `${outfits[0].id} ${outfits[0].title}` : "no outfits");
}
{
  const res = runJson(["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--limit", "3", "--packs", "uniform,casual"]);
  const j = res.json;
  const outfits = j?.outfits ?? [];
  const ok =
    res.status === 0 &&
    JSON.stringify(j?.query?.packs) === JSON.stringify(["uniform", "casual"]) &&
    outfits.length > 0 &&
    outfits.every((outfit) => {
      const ids = outfit.pieces.map((piece) => piece.id);
      return (
        outfit.pieces.some((piece) => piece.role === "accessory") &&
        ids.every((id) => engine.isUniformSafe(engine.ITEM_BY_ID[id]))
      );
    });
  check("suggest.packsUniformCasual", ok, outfits[0] ? outfits[0].id : "no outfits");
}
{
  const dress = runJson(["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--no-packs"]);
  const home = runJson(["suggest", "--slot", "home", "--day-type", "weekend", "--weather", "cold", "--limit", "2", "--no-packs"]);
  const ok =
    dress.status === 0 &&
    JSON.stringify(dress.json?.query?.packs) === JSON.stringify([]) &&
    dress.json?.count === 0 &&
    home.status === 0 &&
    home.json?.count === 2;
  check("suggest.noPacks", ok, `dress=${dress.json?.count} home=${home.json?.count}`);
}

// --- score ----------------------------------------------------------------
const SCORE_ARGS = [
  "score",
  "--top", "04",
  "--bottom", "15",
  "--layer", "18",
  "--accessory", "16",
  "--slot", "dress",
  "--day-type", "formal",
  "--weather", "cold",
];
{
  const res = runJson(SCORE_ARGS);
  const j = res.json;
  const ref = engine.buildCustomOutfit({
    items: engine.BASE_ITEMS,
    laundry: [],
    slot: "dress",
    dayType: "formal",
    weather: "cold",
    topId: "04",
    bottomId: "15",
    layerIds: ["18"],
    accessoryId: "16",
    todayIso: "2026-12-28",
    worn: {},
    learning: defaultLearning,
    rules: defaultRules,
  });
  const refChecks = Object.fromEntries(ref.outfit.checks.map((row) => [row.key, row.score]));
  const ok =
    res.status === 0 &&
    j &&
    ref.outfit &&
    j.valid === true &&
    j.score === ref.outfit.score &&
    j.outfit.id === ref.outfit.id &&
    CHECK_KEYS.every((key) => j.checks[key] === refChecks[key]) &&
    JSON.stringify(j.reasons) === JSON.stringify(ref.outfit.reasons) &&
    JSON.stringify(j.warnings) === JSON.stringify(ref.warnings) &&
    JSON.stringify(j.errors) === JSON.stringify(ref.errors);
  check("score.matchesBuildCustomOutfit", ok, j ? `score=${j.score} total=${j.total}` : "no json");
  check(
    "score.validShape",
    j?.valid === true &&
      j.errors.length === 0 &&
      j.warnings.length === 0 &&
      j.score === 99 &&
      j.total === 22 &&
      j.pass === true &&
      hasFiveChecks(j.checks) &&
      j.pieces.length === 4 &&
      j.outfit.title.includes("White shirt") &&
      JSON.stringify(j.query.packs) === JSON.stringify(DEFAULT_PACKS),
    j ? `score=${j.score} total=${j.total}` : "",
  );
}
{
  const res = runJson(["score", "--top", "04", "--bottom", "15", "--slot", "dress", "--day-type", "formal", "--weather", "cold"]);
  const j = res.json;
  check(
    "score.warningNoTie",
    res.status === 0 && j?.valid === true && j.warnings.includes("Formal days need a tie.") && j.errors.length === 0,
    JSON.stringify(j?.warnings),
  );
}
{
  const res = runJson(["score", "--top", "99", "--bottom", "15", "--slot", "dress", "--day-type", "formal", "--weather", "cold"]);
  const j = res.json;
  check(
    "score.errorUnknownTop",
    res.status === 0 && j?.valid === false && j.outfit === null && j.score === null && j.errors.includes("Top item 99 was not found."),
    JSON.stringify(j?.errors),
  );
}
{
  const res = runJson(["score", "--top", "04", "--bottom", "15", "--layer", "04", "--slot", "dress", "--day-type", "formal", "--weather", "cold"]);
  const j = res.json;
  check("score.errorDuplicate", res.status === 0 && j?.valid === false && j.errors.some((e) => e.includes("Duplicate item")), JSON.stringify(j?.errors));
}
{
  const res = runJson([
    "score",
    "--top", "04",
    "--bottom", "15",
    "--layer", "18",
    "--accessory", "16",
    "--inner", "thermal",
    "--slot", "dress",
    "--day-type", "formal",
    "--weather", "cold",
  ]);
  const j = res.json;
  check(
    "score.innerThermal",
    res.status === 0 && j?.valid === true && j.outfit.inner === "thermal" && j.checks.layers === 5 && j.pieces.length === 4,
    `inner=${j?.outfit?.inner} layers=${j?.checks?.layers}`,
  );
}
{
  const res = runJson([...SCORE_ARGS, "--detail", "full"]);
  const o = res.json?.outfit;
  const ok =
    res.status === 0 &&
    o &&
    Array.isArray(o.palette) &&
    o.palette.length >= 3 &&
    Array.isArray(o.checkRows) &&
    o.checkRows.length === 5 &&
    o.topId === "04" &&
    o.bottomId === "15" &&
    JSON.stringify(o.layerIds) === JSON.stringify(["18"]) &&
    o.accessoryId === "16" &&
    o.slot === "dress" &&
    o.dayType === "formal" &&
    o.weather === "cold";
  check("score.fullDetail", ok);
}
{
  const res = runCli(SCORE_ARGS);
  const ok = res.status === 0 && res.stdout.includes("Score 99/99") && res.stdout.includes("Checks:") && res.stdout.includes("Warnings: none");
  check("score.human", ok);
}
{
  const res = runCli(["score", "--top", "99", "--bottom", "15", "--slot", "dress", "--day-type", "formal", "--weather", "cold"]);
  check("score.humanInvalid", res.status === 0 && res.stdout.includes("Invalid outfit") && res.stdout.includes("Top item 99 was not found."));
}
{
  const res = runJson([...SCORE_ARGS, "--packs", "smart"]);
  const j = res.json;
  check(
    "score.packsSmartWarnsTie",
    res.status === 0 &&
      j?.valid === true &&
      JSON.stringify(j.query.packs) === JSON.stringify(["smart"]) &&
      j.warnings.includes("Ties don't belong in the smart-casual slot."),
    JSON.stringify(j?.warnings),
  );
}
{
  const res = runJson(["score", "--top", "04", "--bottom", "15", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--no-packs"]);
  const j = res.json;
  check(
    "score.noPacksWarnsNoDressPack",
    res.status === 0 &&
      j?.valid === true &&
      JSON.stringify(j.query.packs) === JSON.stringify([]) &&
      j.warnings.some((warning) => warning.includes("No dress-code pack is active")),
    JSON.stringify(j?.warnings),
  );
}

// --- explain --------------------------------------------------------------
{
  const scoreRes = runJson(SCORE_ARGS);
  const res = runJson(["explain", ...SCORE_ARGS.slice(1)]);
  const j = res.json;
  const ok =
    res.status === 0 &&
    j &&
    j.valid === true &&
    j.score === scoreRes.json.score &&
    Array.isArray(j.checks) &&
    j.checks.length === 5 &&
    CHECK_KEYS.every((key, index) => j.checks[index].key === key) &&
    j.checks.every((row) =>
      typeof row.label === "string" &&
      Number.isInteger(row.score) &&
      (row.verdict === "pass" || row.verdict === "below-bar") &&
      typeof row.measures === "string" &&
      row.measures.length > 0 &&
      typeof row.explanation === "string" &&
      row.explanation.length > 0,
    ) &&
    JSON.stringify(j.reasons) === JSON.stringify(scoreRes.json.reasons);
  check("explain.breakdown", ok, j ? j.checks.map((row) => `${row.key}:${row.score}`).join(" ") : "no json");
}
{
  const res = runCli(["explain", ...SCORE_ARGS.slice(1)]);
  const ok = res.status === 0 && res.stdout.includes("Five-check breakdown:") && res.stdout.includes("Measures:") && res.stdout.includes("Plain-English reasons:");
  check("explain.human", ok);
}

// --- plan -----------------------------------------------------------------
{
  const res = runJson(["plan", "--weather", "cold", "--days", "7", "--start", "2026-12-28"]);
  const j = res.json;
  const ok =
    res.status === 0 &&
    j &&
    j.dayCount === 7 &&
    j.slotCount === 14 &&
    j.plannedCount === 14 &&
    j.missing.length === 0 &&
    j.days.length === 7 &&
    j.days[0].date === "2026-12-28" &&
    j.days[0].dayKey === "mon" &&
    j.days[0].dayType === "formal" &&
    JSON.stringify(j.days[0].slots.map((slot) => slot.slot)) === JSON.stringify(["home", "dress"]) &&
    j.days[5].dayKey === "sat" &&
    j.days[5].dayType === "weekend" &&
    JSON.stringify(j.days[5].slots.map((slot) => slot.slot)) === JSON.stringify(["home", "out"]) &&
    JSON.stringify(j.query.packs) === JSON.stringify(DEFAULT_PACKS);
  check("plan.14slots", ok, j ? `days=${j.dayCount} slots=${j.slotCount} planned=${j.plannedCount}` : "no json");
  const outfitsOk = j?.days.every((day) =>
    day.slots.every((slot) => {
      const outfit = slot.outfit;
      return (
        slot.missing === false &&
        outfit &&
        typeof outfit.title === "string" &&
        outfit.title.length > 0 &&
        Number.isInteger(outfit.score) &&
        hasFiveChecks(outfit.checks) &&
        Number.isInteger(outfit.total) &&
        typeof outfit.pass === "boolean" &&
        Array.isArray(outfit.pieces) &&
        outfit.pieces.length >= 2 &&
        Array.isArray(outfit.reasons) &&
        outfit.reasons.length >= 1
      );
    }),
  );
  check("plan.slotOutfits", outfitsOk);
}
{
  const res = runJson(["plan", "--weather", "warm", "--days", "3", "--start", "2026-12-28"]);
  const j = res.json;
  check("plan.3days", res.status === 0 && j?.dayCount === 3 && j.slotCount === 6 && j.plannedCount === 6 && j.days.length === 3);
}
{
  const res = runJson(["plan", "--start", "2026-12-28"]);
  check("plan.defaults", res.status === 0 && res.json?.dayCount === 7 && res.json?.slotCount === 14 && res.json?.weather === "cold");
}
{
  const args = ["plan", "--weather", "mild", "--days", "7", "--start", "2026-12-28", "--json"];
  const a = runCli(args);
  const b = runCli(args);
  check("plan.deterministic", a.status === 0 && a.stdout === b.stdout && a.stdout.length > 0);
}
{
  const res = runCli(["plan", "--weather", "cold", "--days", "7", "--start", "2026-12-28"]);
  const ok = res.status === 0 && res.stdout.includes("Wardrobed plan") && res.stdout.includes("Mon 28 Dec 2026") && res.stdout.includes("14/14 looks planned");
  check("plan.human", ok);
}
{
  const res = runJson(["plan", "--weather", "cold", "--days", "7", "--start", "2026-12-28", "--packs", "smart"]);
  const j = res.json;
  const ok =
    res.status === 0 &&
    JSON.stringify(j?.query?.packs) === JSON.stringify(["smart"]) &&
    j.dayCount === 7 &&
    j.slotCount === 14 &&
    j.plannedCount === 14 &&
    j.days.slice(0, 5).every((day) => day.dayType === "smart" && JSON.stringify(day.slots.map((slot) => slot.slot)) === JSON.stringify(["home", "dress"])) &&
    j.days.slice(5).every((day) => day.dayType === "weekend" && JSON.stringify(day.slots.map((slot) => slot.slot)) === JSON.stringify(["home", "out"]));
  check("plan.packsSmart", ok, j ? j.days.map((day) => day.dayType).join(",") : "no json");
}
{
  const res = runJson(["plan", "--weather", "cold", "--days", "7", "--start", "2026-12-28", "--packs", "casual"]);
  const j = res.json;
  const ok =
    res.status === 0 &&
    JSON.stringify(j?.query?.packs) === JSON.stringify(["casual"]) &&
    j.dayCount === 7 &&
    j.slotCount === 14 &&
    j.plannedCount === 14 &&
    j.days.every((day) => day.dayType === "weekend" && JSON.stringify(day.slots.map((slot) => slot.slot)) === JSON.stringify(["home", "out"]));
  check("plan.packsCasualAllWeekend", ok, j ? j.days.map((day) => day.dayType).join(",") : "no json");
}
{
  const res = runJson(["plan", "--weather", "cold", "--days", "2", "--start", "2026-12-28", "--no-packs"]);
  const j = res.json;
  const ok =
    res.status === 0 &&
    JSON.stringify(j?.query?.packs) === JSON.stringify([]) &&
    j.days.every((day) => day.dayType === "weekend" && JSON.stringify(day.slots.map((slot) => slot.slot)) === JSON.stringify(["home", "out"]));
  check("plan.noPacks", ok, j ? j.days.map((day) => day.dayType).join(",") : "no json");
}

{
  const res = runJson(["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--limit", "1", "--detail", "full"]);
  const o = res.json?.outfits?.[0];
  const ok =
    res.status === 0 &&
    o &&
    Array.isArray(o.palette) &&
    o.palette.length >= 3 &&
    Array.isArray(o.checkRows) &&
    o.checkRows.length === 5 &&
    typeof o.topId === "string" &&
    Array.isArray(o.layerIds) &&
    o.slot === "dress" &&
    o.dayType === "formal" &&
    o.weather === "cold";
  check("suggest.fullDetail", ok);
}
{
  const res = runJson([
    "score",
    "--top", "01",
    "--bottom", "10",
    "--layer", "07",
    "--layer", "06",
    "--slot", "out",
    "--day-type", "weekend",
    "--weather", "cold",
    "--detail", "full",
  ]);
  const j = res.json;
  const ok =
    res.status === 0 &&
    j?.valid === true &&
    JSON.stringify(j.outfit.layerIds) === JSON.stringify(["06", "07"]) &&
    j.warnings.some((warning) => warning.includes("Layers reordered inner-to-outer"));
  check("score.layerOrdering", ok, JSON.stringify(j?.outfit?.layerIds));
}
{
  const res = runJson(["plan", "--weather", "cold", "--days", "2", "--start", "2026-12-28", "--detail", "full"]);
  const o = res.json?.days?.[0]?.slots?.[0]?.outfit;
  const ok =
    res.status === 0 &&
    o &&
    Array.isArray(o.palette) &&
    Array.isArray(o.checkRows) &&
    o.checkRows.length === 5 &&
    typeof o.topId === "string" &&
    o.slot === "home";
  check("plan.fullDetail", ok);
}

// --- errors ---------------------------------------------------------------
{
  const res = runJson(["suggest", "--slot", "moon", "--day-type", "formal", "--weather", "cold"]);
  check(
    "errors.invalidSlot",
    res.status === 2 && res.json?.error?.includes("slot") && res.stderr.includes("slot"),
    `status=${res.status}`,
  );
}
{
  const res = runJson(["suggest", "--slot", "school", "--day-type", "formal", "--weather", "cold"]);
  check("errors.oldSlotRejected", res.status === 2 && res.json?.error?.includes("slot"), `status=${res.status}`);
}
{
  const res = runJson(["items", "--category", "hat"]);
  check("errors.invalidCategory", res.status === 2 && res.json?.error?.includes("category"), `status=${res.status}`);
}
{
  const res = runJson(["suggest", "--slot", "dress", "--day-type", "formal"]);
  check("errors.missingRequired", res.status === 2 && res.json?.error?.includes("weather"), `status=${res.status}`);
}
{
  const res = runJson(["items", "--bogus"]);
  check("errors.unknownFlag", res.status === 2 && res.json?.error?.includes("--bogus"), `status=${res.status}`);
}
{
  const res = runJson(["items", "--laundry", "99"]);
  check("errors.unknownLaundry", res.status === 2 && res.json?.error?.includes("99"), `status=${res.status}`);
}
{
  const res = runJson(["plan", "--start", "2026-02-31"]);
  check("errors.badDate", res.status === 2 && res.json?.error?.includes("start"), `status=${res.status}`);
}
{
  const res = runJson(["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--limit", "0"]);
  check("errors.badLimit", res.status === 2 && res.json?.error?.includes("limit"), `status=${res.status}`);
}
{
  const res = runJson(["plan", "--days", "8"]);
  check("errors.badDays", res.status === 2 && res.json?.error?.includes("days"), `status=${res.status}`);
}
{
  const res = runJson(["score", "--bottom", "15", "--slot", "dress", "--day-type", "formal", "--weather", "cold"]);
  check("errors.missingTop", res.status === 2 && res.json?.error?.includes("top"), `status=${res.status}`);
}
{
  const res = runJson(["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--packs", "nope"]);
  check(
    "errors.unknownPack",
    res.status === 2 && res.json?.error?.includes("Unknown pack") && res.json?.error?.includes("uniform, smart, casual"),
    `status=${res.status}`,
  );
}
{
  const res = runJson(["suggest", "--slot", "dress", "--day-type", "formal", "--weather", "cold", "--packs", "smart", "--no-packs"]);
  check("errors.conflictingPackFlags", res.status === 2 && res.json?.error?.includes("--packs"), `status=${res.status}`);
}

const passed = results.filter((r) => r.ok).length;
const failed = results.length - passed;
console.log(`\n${passed}/${results.length} checks passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
