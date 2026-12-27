// Shared Wardrobed surface logic used by the CLI, the MCP server and the
// Vercel API functions. Everything here is deterministic and read-only: it
// wraps the bundled demo engine (dist-engine/wardrobed-engine.mjs) with input
// validation, constraint-pack selection and token-friendly serialisation.
import * as engine from "../dist-engine/wardrobed-engine.mjs";

export const SLOTS = ["home", "dress", "out"];
export const DAY_TYPES = ["formal", "smart", "weekend"];
export const WEATHERS = ["cold", "mild", "warm"];
export const CATEGORIES = ["top", "bottom", "layer", "accessory"];
export const INNERS = ["thermal", "vest"];
export const DETAIL_LEVELS = ["summary", "full"];
export const CHECK_KEYS = ["colour", "style", "weather", "freshness", "layers"];
export const CHECK_LABELS = {
  colour: "Colour",
  style: "Style",
  weather: "Weather",
  freshness: "Freshness",
  layers: "Layers",
};
export const CHECK_MEASURES = {
  colour: "curated colour pair + colour theory + pattern balance",
  style: "silhouette and fabric affinity + slot fit",
  weather: "warmth fit + layer fit + accessory fit, normalised by weather mode",
  freshness: "how recently worn + re-wear bonus − rotation penalty",
  layers: "layer harmony + weather fit, or inner-layer / no-layer suitability",
};

export const PACK_IDS = engine.DEFAULT_PACKS.map((pack) => pack.id);
export const PACKS_INFO = engine.DEFAULT_PACKS.map((pack) => ({
  id: pack.id,
  name: pack.name,
  scope: pack.scope,
  description: pack.description,
  defaultEnabled: pack.enabled,
}));

export const ENGINE_INFO = Object.freeze({
  name: "wardrobed-engine",
  apiVersion: engine.ENGINE_API_VERSION,
  items: engine.BASE_ITEMS.length,
  deterministic: true,
  priors: true,
});

export class WardrobedError extends Error {
  constructor(message, { code = "VALIDATION", details = [], status = 400 } = {}) {
    super(message);
    this.name = "WardrobedError";
    this.code = code;
    this.details = details;
    this.status = status;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function requireEnum(field, value, allowed) {
  if (value === undefined || value === null || value === "") {
    throw new WardrobedError(`Missing required ${field}. Expected one of: ${allowed.join(", ")}.`, {
      details: [{ field, issue: "required", allowed }],
    });
  }
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : value;
  if (!allowed.includes(normalized)) {
    throw new WardrobedError(`Invalid ${field} "${value}". Expected one of: ${allowed.join(", ")}.`, {
      details: [{ field, issue: "invalid", value, allowed }],
    });
  }
  return normalized;
}

export function optionalEnum(field, value, allowed, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  return requireEnum(field, value, allowed);
}

export function parseBoolean(field, value, fallback = false) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "" || normalized === "true" || normalized === "1" || normalized === "yes" || normalized === "on") {
      return true;
    }
    if (normalized === "false" || normalized === "0" || normalized === "no" || normalized === "off") {
      return false;
    }
  }
  throw new WardrobedError(`Invalid ${field} "${value}". Expected true or false.`, {
    details: [{ field, issue: "invalid_boolean", value }],
  });
}

export function parseList(value) {
  if (value === undefined || value === null || value === "") return [];
  if (Array.isArray(value)) {
    return value.flatMap((entry) => (typeof entry === "number" ? [String(entry)] : parseList(entry)));
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  }
  throw new WardrobedError(`Expected a list of item ids, got ${typeof value}.`, {
    details: [{ field: "list", issue: "invalid_list", value }],
  });
}

export function parseInteger(field, value, { min, max, fallback }) {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new WardrobedError(`Invalid ${field} "${value}". Expected an integer between ${min} and ${max}.`, {
      details: [{ field, issue: "invalid_integer", value, min, max }],
    });
  }
  return parsed;
}

function packTokens(value) {
  if (Array.isArray(value)) return value.flatMap(packTokens);
  if (typeof value === "boolean") return value ? [...PACK_IDS] : [];
  if (typeof value === "number") return [String(value)];
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) return [];
    if (trimmed === "none" || trimmed === "off" || trimmed === "no") return [];
    if (trimmed === "all" || trimmed === "default" || trimmed === "on" || trimmed === "yes") return [...PACK_IDS];
    return trimmed
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  }
  throw new WardrobedError(`Expected packs as a list of pack ids, got ${typeof value}.`, {
    details: [{ field: "packs", issue: "invalid_packs", value }],
  });
}

/**
 * Normalise a packs selection to the enabled pack ids.
 * undefined/null/"" -> undefined (all built-in packs enabled, same as the app).
 * "none"/[]/false -> [] (no packs). "all"/true -> every built-in pack id.
 */
export function normalizePackSelection(value) {
  if (value === undefined || value === null || value === "") return undefined;
  const tokens = packTokens(value);
  const selected = [];
  for (const token of tokens) {
    if (!PACK_IDS.includes(token)) {
      throw new WardrobedError(
        `Unknown pack "${token}". Expected one of: ${PACK_IDS.join(", ")} (or "none").`,
        { details: [{ field: "packs", issue: "unknown_pack", value: token, allowed: PACK_IDS }] },
      );
    }
    if (!selected.includes(token)) selected.push(token);
  }
  return selected;
}

export function resolveRuleSet(packsOption) {
  const selected = normalizePackSelection(packsOption);
  const packs = selected ?? [...PACK_IDS];
  const rules =
    selected === undefined
      ? engine.resolveRules(undefined)
      : engine.resolveRules(
          engine.defaultPacks().map((pack) => ({ ...pack, enabled: selected.includes(pack.id) })),
        );
  return { rules, packs };
}

function requireItemId(field, value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    throw new WardrobedError(`Missing required ${field} item id.`, {
      details: [{ field, issue: "required" }],
    });
  }
  return String(value).trim();
}

function optionalItemId(field, value) {
  if (value === undefined || value === null || String(value).trim() === "") return undefined;
  return String(value).trim();
}

export function normalizeLaundry(value) {
  const ids = parseList(value);
  const unique = [];
  for (const id of ids) {
    if (!engine.ITEM_BY_ID[id]) {
      throw new WardrobedError(`Unknown item id "${id}" in laundry.`, {
        details: [{ field: "laundry", issue: "unknown_item", value: id }],
      });
    }
    if (!unique.includes(id)) unique.push(id);
  }
  return unique;
}

export function normalizeWorn(value) {
  if (value === undefined || value === null) return {};
  if (!isPlainObject(value)) {
    throw new WardrobedError("worn must be an object keyed by item id.", {
      details: [{ field: "worn", issue: "invalid_object" }],
    });
  }
  const out = {};
  for (const [id, record] of Object.entries(value)) {
    if (!engine.ITEM_BY_ID[id]) {
      throw new WardrobedError(`Unknown item id "${id}" in worn.`, {
        details: [{ field: "worn", issue: "unknown_item", value: id }],
      });
    }
    if (!isPlainObject(record)) {
      throw new WardrobedError(`worn["${id}"] must be an object like { count, lastWorn }.`, {
        details: [{ field: "worn", issue: "invalid_record", value: id }],
      });
    }
    const count = Number(record.count ?? 0);
    if (!Number.isFinite(count) || count < 0) {
      throw new WardrobedError(`worn["${id}"].count must be a non-negative number.`, {
        details: [{ field: "worn", issue: "invalid_count", value: id }],
      });
    }
    const lastWorn = record.lastWorn === undefined || record.lastWorn === null ? null : String(record.lastWorn);
    if (lastWorn !== null && !/^\d{4}-\d{2}-\d{2}$/.test(lastWorn)) {
      throw new WardrobedError(`worn["${id}"].lastWorn must be YYYY-MM-DD or null.`, {
        details: [{ field: "worn", issue: "invalid_date", value: id }],
      });
    }
    out[id] = { count, lastWorn };
  }
  return out;
}

export function normalizeIsoDate(field, value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new WardrobedError(`Invalid ${field} "${value}". Expected YYYY-MM-DD.`, {
      details: [{ field, issue: "invalid_date", value }],
    });
  }
  const parsed = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new WardrobedError(`Invalid ${field} "${value}". That date does not exist.`, {
      details: [{ field, issue: "invalid_date", value }],
    });
  }
  const london = engine.getLondonToday(parsed);
  if (london.isoDate !== value) {
    throw new WardrobedError(`Invalid ${field} "${value}". That date does not exist.`, {
      details: [{ field, issue: "invalid_date", value }],
    });
  }
  return london;
}

export function todayLondonIso(now = new Date()) {
  return engine.getLondonToday(now).isoDate;
}

export function engineInfo() {
  return {
    ...ENGINE_INFO,
    slots: [...SLOTS],
    dayTypes: [...DAY_TYPES],
    weathers: [...WEATHERS],
    categories: [...CATEGORIES],
    checks: [...CHECK_KEYS],
    packs: PACKS_INFO.map((pack) => ({ ...pack })),
    defaultPacks: [...PACK_IDS],
  };
}

export function summarizeItem(item, detail = "summary") {
  const base = {
    id: item.id,
    name: item.name,
    shortName: item.shortName,
    category: item.category,
    subcategory: item.subcategory,
    color: item.color,
    colorLabel: item.colorLabel,
    warmth: item.warmth,
    contexts: item.contexts ?? [],
    uniform: item.uniform ?? [],
    smartCasual: Boolean(item.smartCasual),
    formality: item.formality,
  };
  if (detail === "full") {
    const { image, ...rest } = item;
    return { ...base, ...rest };
  }
  return base;
}

function itemRole(outfit, id) {
  if (id === outfit.topId) return "top";
  if (id === outfit.bottomId) return "bottom";
  if (engine.outfitLayerIds(outfit).includes(id)) return "layer";
  if (id === outfit.accessoryId) return "accessory";
  return "piece";
}

export function compactChecks(checks) {
  const out = {};
  for (const key of CHECK_KEYS) {
    const row = (checks ?? []).find((check) => check.key === key);
    out[key] = row ? row.score : null;
  }
  return out;
}

export function scorecard(checks) {
  const rows = CHECK_KEYS.map((key) => {
    const row = (checks ?? []).find((check) => check.key === key);
    return { key, label: CHECK_LABELS[key], score: row ? row.score : null };
  });
  const total = rows.reduce((sum, row) => sum + (row.score ?? 0), 0);
  const pass = rows.every((row) => (row.score ?? 0) >= 4);
  return { rows, total, pass };
}

export function serializeOutfit(outfit, { rank, detail = "summary", items = engine.BASE_ITEMS, rules } = {}) {
  const checks = outfit.checks ?? engine.outfitChecks(outfit, items, {}, "2026-01-01", {}, undefined, rules);
  const card = scorecard(checks);
  const inner = engine.outfitInner(outfit);
  const pieces = engine.outfitItems(outfit, items).map((item) => ({
    id: item.id,
    name: engine.itemLabel(item),
    role: itemRole(outfit, item.id),
  }));
  const summary = {
    ...(rank !== undefined ? { rank } : {}),
    id: outfit.id,
    title: engine.outfitTitle(outfit, items),
    score: outfit.score,
    total: card.total,
    pass: card.pass,
    checks: compactChecks(checks),
    ...(inner ? { inner } : {}),
    pieces,
    reasons: outfit.reasons ?? [],
  };
  if (detail !== "full") return summary;
  return {
    ...summary,
    slot: outfit.slot,
    dayType: outfit.dayType,
    weather: outfit.weather,
    topId: outfit.topId,
    bottomId: outfit.bottomId,
    layerIds: engine.outfitLayerIds(outfit),
    accessoryId: outfit.accessoryId ?? null,
    inner: inner ?? null,
    custom: Boolean(outfit.custom),
    palette: outfit.palette ?? [],
    checkRows: card.rows,
    styling: outfit.styling ?? null,
  };
}

export function listItems(options = {}) {
  const category = optionalEnum("category", options.category, CATEGORIES, undefined);
  const clean = parseBoolean("clean", options.clean, false);
  const laundry = normalizeLaundry(options.laundry);
  const detail = optionalEnum("detail", options.detail, DETAIL_LEVELS, "summary");
  let items = engine.BASE_ITEMS;
  if (category) items = items.filter((item) => item.category === category);
  if (clean) items = items.filter((item) => !laundry.includes(item.id));
  const physicalPieces = items.reduce((sum, item) => sum + (item.quantity ?? 1), 0);
  return {
    count: items.length,
    total: engine.BASE_ITEMS.length,
    physicalPieces,
    filters: { category: category ?? null, clean, laundry },
    items: items.map((item) => summarizeItem(item, detail)),
  };
}

function resolveLearning(options) {
  if (options.learning === null) return undefined;
  if (options.learning !== undefined) return engine.normalizeLearningProfile(options.learning);
  return engine.pretrainedLearning();
}

export function suggestOutfits(options = {}) {
  const slot = requireEnum("slot", options.slot, SLOTS);
  const dayType = requireEnum("dayType", options.dayType, DAY_TYPES);
  const weather = requireEnum("weather", options.weather, WEATHERS);
  const limit = parseInteger("limit", options.limit, { min: 1, max: 24, fallback: 3 });
  const detail = optionalEnum("detail", options.detail, DETAIL_LEVELS, "summary");
  const laundry = normalizeLaundry(options.laundry);
  const worn = normalizeWorn(options.worn);
  const todayIso = options.todayIso ? normalizeIsoDate("todayIso", options.todayIso).isoDate : todayLondonIso();
  const seed = parseInteger("seed", options.seed, { min: 0, max: 1000000, fallback: 0 });
  const learning = resolveLearning(options);
  const { rules, packs } = resolveRuleSet(options.packs);
  const generated = engine.generateOutfits({
    items: engine.BASE_ITEMS,
    laundry,
    slot,
    dayType,
    weather,
    worn,
    todayIso,
    seed,
    limit,
    learning,
    rules,
  });
  const outfits = generated.map((outfit) => engine.withReasons(outfit, engine.BASE_ITEMS, worn, todayIso, rules));
  return {
    query: { slot, dayType, weather, limit, laundry, packs },
    count: outfits.length,
    outfits: outfits.map((outfit, index) => serializeOutfit(outfit, { rank: index + 1, detail, rules })),
  };
}

export function scoreOutfitSelection(options = {}) {
  const slot = requireEnum("slot", options.slot, SLOTS);
  const dayType = requireEnum("dayType", options.dayType, DAY_TYPES);
  const weather = requireEnum("weather", options.weather, WEATHERS);
  const top = requireItemId("top", options.top);
  const bottom = requireItemId("bottom", options.bottom);
  const layers = parseList(options.layers ?? options.layer);
  const accessory = optionalItemId("accessory", options.accessory);
  const inner = optionalEnum("inner", options.inner, INNERS, undefined);
  const detail = optionalEnum("detail", options.detail, DETAIL_LEVELS, "summary");
  const laundry = normalizeLaundry(options.laundry);
  const worn = normalizeWorn(options.worn);
  const todayIso = options.todayIso ? normalizeIsoDate("todayIso", options.todayIso).isoDate : todayLondonIso();
  const seed = parseInteger("seed", options.seed, { min: 0, max: 1000000, fallback: 0 });
  const learning = resolveLearning(options);
  const { rules, packs } = resolveRuleSet(options.packs);
  const result = engine.buildCustomOutfit({
    items: engine.BASE_ITEMS,
    laundry,
    slot,
    dayType,
    weather,
    topId: top,
    bottomId: bottom,
    layerIds: layers,
    accessoryId: accessory,
    inner,
    learning,
    todayIso,
    worn,
    seed,
    rules,
  });
  const outfit = result.outfit;
  const serialized = outfit ? serializeOutfit(outfit, { detail, rules }) : null;
  const card = outfit ? scorecard(outfit.checks) : null;
  return {
    valid: Boolean(outfit) && result.errors.length === 0,
    score: outfit ? outfit.score : null,
    total: card ? card.total : null,
    pass: card ? card.pass : null,
    checks: outfit ? compactChecks(outfit.checks) : null,
    pieces: serialized ? serialized.pieces : [],
    reasons: outfit ? outfit.reasons : [],
    warnings: result.warnings,
    errors: result.errors,
    outfit: serialized,
    query: {
      slot,
      dayType,
      weather,
      top,
      bottom,
      layers,
      accessory: accessory ?? null,
      inner: inner ?? null,
      laundry,
      packs,
    },
  };
}

const CHECK_EXPLANATIONS = {
  colour: {
    5: "Curated colour pair, colour theory and pattern balance all line up.",
    4: "Strong colour pairing; one of colour theory or pattern balance is slightly off.",
    3: "Colour works, but the pairing is not a standout.",
    2: "Weak colour pairing — the pieces compete.",
    1: "Colour clash — swap the top or bottom.",
  },
  style: {
    5: "Silhouette, fabric and slot fit are a natural match.",
    4: "Style and slot fit work well together.",
    3: "Style is acceptable but not a natural match for this slot.",
    2: "Style or slot fit is off.",
    1: "Style and slot clash.",
  },
  weather: {
    5: "Warmth, layers and accessories fit the weather.",
    4: "Good weather fit with a small compromise.",
    3: "Okay for the weather, but not ideal.",
    2: "Poor weather fit — too warm or too cold.",
    1: "Wrong for the weather.",
  },
  freshness: {
    5: "Very fresh — the pieces have rested or are unworn.",
    4: "Fresh in the rotation — no recent wear weighing it down.",
    3: "Some recent wear, but still in rotation.",
    2: "Recently worn — consider rotating other pieces in.",
    1: "Heavily or very recently worn.",
  },
  layers: {
    5: "Layer stack is ideal for the weather.",
    4: "Layers work well for the weather.",
    3: "Layers are acceptable but not ideal.",
    2: "Layer choice is weak for the weather.",
    1: "Layers clash with the weather or each other.",
  },
};

export function explainCheck(key, score) {
  const table = CHECK_EXPLANATIONS[key];
  if (!table || score === null || score === undefined) return "";
  return table[score] ?? "";
}

export function explainOutfit(options = {}) {
  const scored = scoreOutfitSelection(options);
  const compact = scored.checks;
  const checks = compact
    ? CHECK_KEYS.map((key) => {
        const score = compact[key];
        return {
          key,
          label: CHECK_LABELS[key],
          score,
          verdict: score >= 4 ? "pass" : "below-bar",
          measures: CHECK_MEASURES[key],
          explanation: explainCheck(key, score),
        };
      })
    : [];
  return {
    valid: scored.valid,
    score: scored.score,
    total: scored.total,
    pass: scored.pass,
    checks,
    reasons: scored.reasons,
    warnings: scored.warnings,
    errors: scored.errors,
    pieces: scored.pieces,
    outfit: scored.outfit,
    query: scored.query,
  };
}

export function planWeekRange(options = {}) {
  const weather = optionalEnum("weather", options.weather, WEATHERS, "cold");
  const days = parseInteger("days", options.days, { min: 1, max: 7, fallback: 7 });
  const detail = optionalEnum("detail", options.detail, DETAIL_LEVELS, "summary");
  const laundry = normalizeLaundry(options.laundry);
  const worn = normalizeWorn(options.worn);
  const seed = parseInteger("seed", options.seed, { min: 0, max: 1000000, fallback: 0 });
  const learning = resolveLearning(options);
  const { rules, packs } = resolveRuleSet(options.packs);
  const today = options.start ? normalizeIsoDate("start", options.start) : engine.getLondonToday();
  const dayInfos = engine.getUpcomingDays(days, today, rules.schedule);
  const result = engine.planWeek({
    items: engine.BASE_ITEMS,
    laundry,
    weather,
    worn,
    todayIso: today.isoDate,
    days: dayInfos,
    seed,
    learning,
    rules,
  });
  const daysOut = dayInfos.map((day) => {
    const slots = engine.getSlotsForDay(day.type);
    const dayPlan = result.plan[day.key] ?? {};
    return {
      date: day.isoDate,
      dayKey: day.key,
      day: day.long,
      short: day.short,
      dayType: day.type,
      dateLabel: day.dateLabel,
      isToday: day.isToday,
      slots: slots.map((slot) => {
        const outfit = dayPlan[slot];
        if (!outfit) return { slot, missing: true, outfit: null };
        const enriched = engine.withReasons(outfit, engine.BASE_ITEMS, worn, today.isoDate, rules);
        return { slot, missing: false, outfit: serializeOutfit(enriched, { detail, rules }) };
      }),
    };
  });
  const slotCount = daysOut.reduce((sum, day) => sum + day.slots.length, 0);
  const plannedCount = daysOut.reduce((sum, day) => sum + day.slots.filter((slot) => slot.outfit).length, 0);
  return {
    query: { weather, days, start: today.isoDate, laundry, packs },
    weather,
    dayCount: daysOut.length,
    slotCount,
    plannedCount,
    missing: result.missing,
    days: daysOut,
  };
}
