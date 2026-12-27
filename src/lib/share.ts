import type {
  Category,
  ColorFamily,
  DayType,
  GarmentStyling,
  InnerLayer,
  Item,
  Outfit,
  OutfitCheck,
  OutfitCheckKey,
  OutfitSlot,
  Subcategory,
  WeatherMode,
} from "../types";
import { outfitChecks, outfitInner, outfitLayerIds, outfitTitle } from "./outfits";

/**
 * Shareable look cards — deterministic, backend-free look encoding.
 *
 * A look is serialised to a compact JSON wire object, UTF-8 encoded and
 * written as unpadded URL-safe base64 (`?look=...`). The payload carries the
 * item ids plus names/colours/hex, score, five-check scorecard, slot, day
 * type, weather, inner layer, styling, palette, reasons and title, so a
 * recipient can render the card even when none of the item ids exist in
 * their own copy of the demo wardrobe.
 *
 * Everything here is pure (no DOM, no React, no storage) so the same module
 * runs in the browser and in `scripts/share-check.mjs` under Node.
 */

export const SHARE_PARAM = "look";
export const SHARE_VERSION = 1;
export const SHARE_CARD_WIDTH = 1080;
export const SHARE_CARD_HEIGHT = 1350;
export const SHARE_MAX_ITEMS = 8;
export const SHARE_MAX_REASONS = 4;
export const SHARE_MAX_PALETTE = 8;

export const SHARE_CHECK_KEYS: OutfitCheckKey[] = ["colour", "style", "weather", "freshness", "layers"];

export const SHARE_CHECK_LABELS: Record<OutfitCheckKey, string> = {
  colour: "Colour",
  style: "Style",
  weather: "Weather",
  freshness: "Freshness",
  layers: "Layers",
};

export type SharedLookRole = "top" | "bottom" | "layer" | "tie";

export type SharedLookItem = {
  id: string;
  role: SharedLookRole;
  name: string;
  shortName: string;
  category: Category;
  subcategory: Subcategory;
  color: ColorFamily;
  colorLabel: string;
  colorHex: string;
  secondaryHex?: string;
};

export type SharedLookPalette = {
  label: string;
  hex: string;
};

export type SharedLook = {
  version: 1;
  title: string;
  slot: OutfitSlot;
  dayType: DayType;
  weather: WeatherMode;
  score: number;
  checks: OutfitCheck[];
  reasons: string[];
  palette: SharedLookPalette[];
  items: SharedLookItem[];
  inner?: InnerLayer;
  styling?: Record<string, GarmentStyling>;
  dressPack?: "uniform" | "smart" | null;
};

export type SharedLookDecodeError = "empty" | "encoding" | "json" | "version" | "payload" | "pieces";

export type DecodeSharedLookResult =
  | { ok: true; look: SharedLook }
  | { ok: false; error: SharedLookDecodeError };

export type BuildSharedLookOptions = {
  dressPack?: "uniform" | "smart" | null;
  checks?: OutfitCheck[];
  reasons?: string[];
  title?: string;
};

/* ------------------------------------------------------------------ */
/* Wire format (short keys keep the URL compact)                       */
/* ------------------------------------------------------------------ */

type WireItem = {
  i: string;
  r: SharedLookRole;
  n: string;
  s: string;
  c: Category;
  u: Subcategory;
  f: ColorFamily;
  l: string;
  h: string;
  x?: string;
};

type WireLook = {
  v: number;
  t: string;
  s: OutfitSlot;
  d: DayType;
  w: WeatherMode;
  sc: number;
  c: Array<[OutfitCheckKey, string, number]>;
  r: string[];
  p: Array<[string, string]>;
  i: WireItem[];
  n?: InnerLayer;
  y?: Record<string, GarmentStyling>;
  k?: "uniform" | "smart" | null;
};

/* ------------------------------------------------------------------ */
/* Base64url (unpadded, strict)                                        */
/* ------------------------------------------------------------------ */

const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64_LOOKUP: Record<string, number> = {};
for (let i = 0; i < B64_ALPHABET.length; i++) B64_LOOKUP[B64_ALPHABET[i]] = i;

export function toBase64Url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)];
    if (has1) out += B64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)];
    if (has2) out += B64_ALPHABET[b2 & 63];
  }
  return out;
}

export function fromBase64Url(text: string): Uint8Array | null {
  if (typeof text !== "string") return null;
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  if (text.length % 4 === 1) return null;
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 4) {
    const c0 = B64_LOOKUP[text[i]];
    const c1 = B64_LOOKUP[text[i + 1]];
    if (c0 === undefined || c1 === undefined) return null;
    const c2 = i + 2 < text.length ? B64_LOOKUP[text[i + 2]] : undefined;
    const c3 = i + 3 < text.length ? B64_LOOKUP[text[i + 3]] : undefined;
    if (c2 === undefined) {
      if ((c1 & 15) !== 0) return null;
      bytes.push((c0 << 2) | (c1 >> 4));
      continue;
    }
    bytes.push((c0 << 2) | (c1 >> 4));
    bytes.push(((c1 & 15) << 4) | (c2 >> 2));
    if (c3 === undefined) {
      if ((c2 & 3) !== 0) return null;
      continue;
    }
    bytes.push(((c2 & 3) << 6) | c3);
  }
  return new Uint8Array(bytes);
}

/* ------------------------------------------------------------------ */
/* Sanitising + validation helpers                                     */
/* ------------------------------------------------------------------ */

const CONTROL_RE = /[\u0000-\u001f\u007f]+/g;

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.replace(CONTROL_RE, " ").replace(/\s+/g, " ").trim().slice(0, maxLength).trim();
}

function cleanId(value: unknown): string {
  if (typeof value !== "string") return "";
  const id = value.trim();
  if (!id || id.length > 64) return "";
  return /^[A-Za-z0-9._:-]+$/.test(id) ? id : "";
}

function cleanHex(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const raw = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-f]{3}$/.test(raw)) return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  return fallback;
}

const SLOTS: OutfitSlot[] = ["home", "dress", "out"];
const DAY_TYPES: DayType[] = ["formal", "smart", "weekend"];
const WEATHERS: WeatherMode[] = ["cold", "mild", "warm"];
const ROLES: SharedLookRole[] = ["top", "bottom", "layer", "tie"];
const CATEGORIES: Category[] = ["top", "bottom", "layer", "accessory"];
const INNERS: InnerLayer[] = ["thermal", "vest"];
const COLORS: ColorFamily[] = [
  "black",
  "navy",
  "white",
  "grey",
  "brown",
  "beige",
  "blue",
  "teal",
  "sage",
  "rust",
  "burgundy",
  "red",
  "orange",
  "multi",
];

const SUBCATEGORY_CATEGORY: Record<Subcategory, Category> = {
  shirt: "top",
  polo: "top",
  jumper: "top",
  sweatshirt: "top",
  tshirt: "top",
  longsleeve: "top",
  trousers: "bottom",
  jeans: "bottom",
  joggers: "bottom",
  shorts: "bottom",
  jacket: "layer",
  hoodie: "layer",
  puffer: "layer",
  trackjacket: "layer",
  tie: "accessory",
};

const DEFAULT_SUBCATEGORY: Record<Category, Subcategory> = {
  top: "tshirt",
  bottom: "trousers",
  layer: "jacket",
  accessory: "tie",
};

export function roleCategory(role: SharedLookRole): Category {
  if (role === "top") return "top";
  if (role === "bottom") return "bottom";
  if (role === "layer") return "layer";
  return "accessory";
}

export function roleMatchesCategory(role: SharedLookRole, category: Category): boolean {
  return roleCategory(role) === category;
}

function cleanStyling(raw: unknown): GarmentStyling | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const clean: GarmentStyling = {};
  if (value.sleeves === "rolled" || value.sleeves === "down") clean.sleeves = value.sleeves;
  if (value.tuck === "in" || value.tuck === "out") clean.tuck = value.tuck;
  if (value.zip === "open" || value.zip === "closed") clean.zip = value.zip;
  return Object.keys(clean).length > 0 ? clean : null;
}

/* ------------------------------------------------------------------ */
/* Build a shareable look from a live outfit                           */
/* ------------------------------------------------------------------ */

export function buildSharedLook(outfit: Outfit, items: Item[], opts: BuildSharedLookOptions = {}): SharedLook {
  const byId = (id: string | undefined) => (id ? items.find((item) => item.id === id) : undefined);
  const entries: Array<{ item: Item; role: SharedLookRole }> = [];
  const top = byId(outfit.topId);
  const bottom = byId(outfit.bottomId);
  if (top) entries.push({ item: top, role: "top" });
  if (bottom) entries.push({ item: bottom, role: "bottom" });
  for (const id of outfitLayerIds(outfit)) {
    const layer = byId(id);
    if (layer) entries.push({ item: layer, role: "layer" });
  }
  const tie = byId(outfit.accessoryId);
  if (tie) entries.push({ item: tie, role: "tie" });

  const pieces = entries.map((entry) => entry.item);
  const palette: SharedLookPalette[] = [];
  for (const item of pieces) {
    if (palette.some((entry) => entry.hex === cleanHex(item.colorHex, "#9a9b9c"))) continue;
    palette.push({ label: cleanText(item.colorLabel, 32) || item.color, hex: cleanHex(item.colorHex, "#9a9b9c") });
  }

  const sourceChecks = (opts.checks ?? outfit.checks ?? []).length > 0 ? opts.checks ?? outfit.checks ?? [] : outfitChecks(outfit, items);
  const checks: OutfitCheck[] = [];
  for (const key of SHARE_CHECK_KEYS) {
    const check = sourceChecks.find((entry) => entry.key === key);
    if (!check) continue;
    checks.push({
      key,
      label: cleanText(check.label, 24) || SHARE_CHECK_LABELS[key],
      score: Math.max(1, Math.min(5, Math.round(Number(check.score) || 1))),
    });
  }

  const reasons = (opts.reasons ?? outfit.reasons ?? [])
    .map((reason) => cleanText(reason, 200))
    .filter(Boolean)
    .slice(0, 3);

  const styling: Record<string, GarmentStyling> = {};
  for (const { item } of entries) {
    const clean = cleanStyling(outfit.styling?.[item.id]);
    if (clean) styling[item.id] = clean;
  }
  const sortedStyling: Record<string, GarmentStyling> = {};
  for (const id of Object.keys(styling).sort()) sortedStyling[id] = styling[id];

  const inner = outfitInner(outfit);
  const title =
    cleanText(opts.title ?? outfitTitle(outfit, items), 120) ||
    pieces.map((item) => cleanText(item.shortName || item.name, 40)).filter(Boolean).join(" + ").slice(0, 120) ||
    "Wardrobed look";

  const look: SharedLook = {
    version: SHARE_VERSION,
    title,
    slot: outfit.slot,
    dayType: outfit.dayType,
    weather: outfit.weather,
    score: Math.max(0, Math.min(100, Math.round(Number(outfit.score) || 0))),
    checks,
    reasons,
    palette,
    items: entries.map(({ item, role }) => {
      const secondaryHex = cleanHex(item.secondaryHex, "");
      return {
        id: item.id,
        role,
        name: cleanText(item.name, 80) || cleanText(item.shortName, 40) || "Piece",
        shortName: cleanText(item.shortName || item.name, 40) || "Piece",
        category: roleCategory(role),
        subcategory: SUBCATEGORY_CATEGORY[item.subcategory] === roleCategory(role) ? item.subcategory : DEFAULT_SUBCATEGORY[roleCategory(role)],
        color: COLORS.includes(item.color) ? item.color : "grey",
        colorLabel: cleanText(item.colorLabel, 32) || item.color || "Colour",
        colorHex: cleanHex(item.colorHex, "#9a9b9c"),
        ...(secondaryHex ? { secondaryHex } : {}),
      };
    }),
    ...(inner ? { inner } : {}),
    ...(Object.keys(sortedStyling).length > 0 ? { styling: sortedStyling } : {}),
    ...(opts.dressPack !== undefined ? { dressPack: opts.dressPack } : {}),
  };
  return look;
}

/* ------------------------------------------------------------------ */
/* Encode / decode                                                     */
/* ------------------------------------------------------------------ */

function toWire(look: SharedLook): WireLook {
  const wire: WireLook = {
    v: SHARE_VERSION,
    t: look.title,
    s: look.slot,
    d: look.dayType,
    w: look.weather,
    sc: look.score,
    c: look.checks.map((check) => [check.key, check.label, check.score]),
    r: look.reasons,
    p: look.palette.map((entry) => [entry.label, entry.hex]),
    i: look.items.map((item) => ({
      i: item.id,
      r: item.role,
      n: item.name,
      s: item.shortName,
      c: item.category,
      u: item.subcategory,
      f: item.color,
      l: item.colorLabel,
      h: item.colorHex,
      ...(item.secondaryHex ? { x: item.secondaryHex } : {}),
    })),
  };
  if (look.inner) wire.n = look.inner;
  if (look.styling) {
    const sorted: Record<string, GarmentStyling> = {};
    for (const id of Object.keys(look.styling).sort()) {
      const clean = cleanStyling(look.styling[id]);
      if (clean) sorted[id] = clean;
    }
    if (Object.keys(sorted).length > 0) wire.y = sorted;
  }
  if (look.dressPack !== undefined) wire.k = look.dressPack;
  return wire;
}

export function encodeSharedLook(look: SharedLook): string {
  const json = JSON.stringify(toWire(look));
  return toBase64Url(new TextEncoder().encode(json));
}

export function decodeSharedLook(param: unknown): DecodeSharedLookResult {
  if (typeof param !== "string") return { ok: false, error: "empty" };
  let raw = param.trim();
  if (!raw) return { ok: false, error: "empty" };
  raw = raw.replace(/=+$/, "");
  if (!raw) return { ok: false, error: "empty" };
  const bytes = fromBase64Url(raw);
  if (!bytes) return { ok: false, error: "encoding" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, error: "json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, error: "payload" };
  const wire = parsed as Record<string, unknown>;
  if (wire.v !== SHARE_VERSION) return { ok: false, error: "version" };
  if (!SLOTS.includes(wire.s as OutfitSlot)) return { ok: false, error: "payload" };
  if (!DAY_TYPES.includes(wire.d as DayType)) return { ok: false, error: "payload" };
  if (!WEATHERS.includes(wire.w as WeatherMode)) return { ok: false, error: "payload" };

  if (!Array.isArray(wire.i)) return { ok: false, error: "pieces" };
  const items: SharedLookItem[] = [];
  const seenIds = new Set<string>();
  for (const rawItem of wire.i) {
    if (items.length >= SHARE_MAX_ITEMS) break;
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) continue;
    const entry = rawItem as Record<string, unknown>;
    const id = cleanId(entry.i);
    const role = ROLES.includes(entry.r as SharedLookRole) ? (entry.r as SharedLookRole) : null;
    if (!id || !role || seenIds.has(id)) continue;
    const name = cleanText(entry.n, 80);
    if (!name) continue;
    const shortName = cleanText(entry.s, 40) || name;
    const category = roleCategory(role);
    const rawCategory = CATEGORIES.includes(entry.c as Category) ? (entry.c as Category) : category;
    const cat = roleMatchesCategory(role, rawCategory) ? rawCategory : category;
    const rawSub = entry.u as Subcategory;
    const sub = rawSub in SUBCATEGORY_CATEGORY && SUBCATEGORY_CATEGORY[rawSub] === cat ? rawSub : DEFAULT_SUBCATEGORY[cat];
    const color = COLORS.includes(entry.f as ColorFamily) ? (entry.f as ColorFamily) : "grey";
    const colorLabel = cleanText(entry.l, 32) || color;
    const colorHex = cleanHex(entry.h, "#9a9b9c");
    const secondaryHex = cleanHex(entry.x, "");
    seenIds.add(id);
    items.push({
      id,
      role,
      name,
      shortName,
      category: cat,
      subcategory: sub,
      color,
      colorLabel,
      colorHex,
      ...(secondaryHex ? { secondaryHex } : {}),
    });
  }
  if (items.length === 0) return { ok: false, error: "pieces" };

  if (!Array.isArray(wire.c)) return { ok: false, error: "payload" };
  const checks: OutfitCheck[] = [];
  const seenChecks = new Set<OutfitCheckKey>();
  for (const rawCheck of wire.c) {
    let key: unknown;
    let label: unknown;
    let score: unknown;
    if (Array.isArray(rawCheck)) {
      [key, label, score] = rawCheck;
    } else if (rawCheck && typeof rawCheck === "object") {
      const obj = rawCheck as Record<string, unknown>;
      key = obj.key;
      label = obj.label;
      score = obj.score;
    } else {
      continue;
    }
    if (!SHARE_CHECK_KEYS.includes(key as OutfitCheckKey) || seenChecks.has(key as OutfitCheckKey)) continue;
    const value = typeof score === "number" && Number.isFinite(score) ? Math.round(score) : NaN;
    if (!Number.isFinite(value) || value < 1 || value > 5) continue;
    const checkKey = key as OutfitCheckKey;
    seenChecks.add(checkKey);
    checks.push({ key: checkKey, label: cleanText(label, 24) || SHARE_CHECK_LABELS[checkKey], score: value });
  }
  if (checks.length === 0) return { ok: false, error: "payload" };
  checks.sort((a, b) => SHARE_CHECK_KEYS.indexOf(a.key) - SHARE_CHECK_KEYS.indexOf(b.key));

  const reasons = Array.isArray(wire.r)
    ? wire.r.map((reason) => cleanText(reason, 200)).filter(Boolean).slice(0, SHARE_MAX_REASONS)
    : [];

  const palette: SharedLookPalette[] = [];
  if (Array.isArray(wire.p)) {
    for (const rawPalette of wire.p) {
      if (palette.length >= SHARE_MAX_PALETTE) break;
      let label: unknown;
      let hex: unknown;
      if (Array.isArray(rawPalette)) {
        [label, hex] = rawPalette;
      } else if (rawPalette && typeof rawPalette === "object") {
        const obj = rawPalette as Record<string, unknown>;
        label = obj.label;
        hex = obj.hex;
      } else {
        continue;
      }
      const cleanLabel = cleanText(label, 32);
      const cleanHexValue = cleanHex(hex, "");
      if (!cleanLabel || !cleanHexValue) continue;
      if (palette.some((entry) => entry.label === cleanLabel && entry.hex === cleanHexValue)) continue;
      palette.push({ label: cleanLabel, hex: cleanHexValue });
    }
  }
  if (palette.length === 0) {
    for (const item of items) {
      if (palette.some((entry) => entry.hex === item.colorHex)) continue;
      palette.push({ label: item.colorLabel, hex: item.colorHex });
    }
  }

  const title = cleanText(wire.t, 120) || items.map((item) => item.shortName).join(" + ").slice(0, 120);
  let score = typeof wire.sc === "number" && Number.isFinite(wire.sc) ? Math.round(wire.sc) : NaN;
  if (!Number.isFinite(score)) {
    const total = checks.reduce((sum, check) => sum + check.score, 0);
    score = Math.round((total / (checks.length * 5)) * 100);
  }
  score = Math.max(0, Math.min(100, score));

  const inner = INNERS.includes(wire.n as InnerLayer) ? (wire.n as InnerLayer) : undefined;

  let styling: Record<string, GarmentStyling> | undefined;
  if (wire.y && typeof wire.y === "object" && !Array.isArray(wire.y)) {
    const itemIds = new Set(items.map((item) => item.id));
    const cleanStylingMap: Record<string, GarmentStyling> = {};
    for (const id of Object.keys(wire.y as Record<string, unknown>).sort()) {
      if (!itemIds.has(id)) continue;
      const clean = cleanStyling((wire.y as Record<string, unknown>)[id]);
      if (clean) cleanStylingMap[id] = clean;
    }
    if (Object.keys(cleanStylingMap).length > 0) styling = cleanStylingMap;
  }

  const dressPack = wire.k === "uniform" || wire.k === "smart" || wire.k === null ? wire.k : undefined;

  const look: SharedLook = {
    version: SHARE_VERSION,
    title,
    slot: wire.s as OutfitSlot,
    dayType: wire.d as DayType,
    weather: wire.w as WeatherMode,
    score,
    checks,
    reasons,
    palette,
    items,
    ...(inner ? { inner } : {}),
    ...(styling ? { styling } : {}),
    ...(dressPack !== undefined ? { dressPack } : {}),
  };
  return { ok: true, look };
}

/* ------------------------------------------------------------------ */
/* Resolve a shared look against the local demo wardrobe               */
/* ------------------------------------------------------------------ */

/** Turn one encoded piece into a minimal Item so the mannequin can draw a fallback. */
export function sharedItemToItem(entry: SharedLookItem): Item {
  const category = roleCategory(entry.role);
  const secondaryHex = cleanHex(entry.secondaryHex, "");
  return {
    id: entry.id,
    n: 0,
    name: entry.name,
    shortName: entry.shortName || entry.name,
    image: "",
    category,
    subcategory: DEFAULT_SUBCATEGORY[category],
    color: entry.color,
    colorLabel: entry.colorLabel,
    colorHex: cleanHex(entry.colorHex, "#9a9b9c"),
    ...(secondaryHex ? { secondaryHex } : {}),
    pattern: "plain",
    formality: "casual",
    uniform: [],
    warmth: 3,
    fit: "regular",
    fabric: "jersey",
    style: [],
    neckline: "none",
    note: "",
    tags: [],
    custom: true,
  };
}

/**
 * Resolve each encoded piece to a demo item when the id exists with the same
 * category; otherwise synthesise a fallback item from the encoded name/colour.
 * The returned array is index-aligned with `look.items`.
 */
export function resolveSharedItems(look: SharedLook, baseItems: Item[]): Item[] {
  return look.items.map((entry) => {
    const known = baseItems.find((item) => item.id === entry.id);
    if (known && roleMatchesCategory(entry.role, known.category)) return known;
    return sharedItemToItem(entry);
  });
}

/** Build an Outfit-shaped object for LookMannequin from a shared look. */
export function sharedLookToOutfit(look: SharedLook): Outfit {
  const top = look.items.find((item) => item.role === "top");
  const bottom = look.items.find((item) => item.role === "bottom");
  const layers = look.items.filter((item) => item.role === "layer");
  const tie = look.items.find((item) => item.role === "tie");
  return {
    id: "shared-look",
    slot: look.slot,
    topId: top?.id ?? "",
    bottomId: bottom?.id ?? "",
    layerIds: layers.map((item) => item.id),
    layerId: layers.length > 0 ? layers[layers.length - 1].id : undefined,
    accessoryId: tie?.id,
    dayType: look.dayType,
    weather: look.weather,
    score: look.score,
    reasons: look.reasons,
    palette: look.palette.map((entry) => entry.label),
    checks: look.checks,
    styling: look.styling,
    inner: look.inner,
    custom: true,
  };
}

/* ------------------------------------------------------------------ */
/* Scorecard helpers                                                   */
/* ------------------------------------------------------------------ */

export function sharedLookCheckTotal(look: SharedLook): number {
  return look.checks.reduce((sum, check) => sum + check.score, 0);
}

export function sharedLookCheckMax(look: SharedLook): number {
  return look.checks.length * 5;
}

export function sharedLookPassed(look: SharedLook): boolean {
  return look.checks.length > 0 && look.checks.every((check) => check.score >= 4);
}

/* ------------------------------------------------------------------ */
/* URL helpers                                                         */
/* ------------------------------------------------------------------ */

/** Full share URL for a look; `base` is usually `window.location.href`. */
export function sharedLookUrl(look: SharedLook, base?: string): string {
  const encoded = encodeSharedLook(look);
  if (!base) return `?${SHARE_PARAM}=${encoded}`;
  try {
    const url = new URL(base);
    url.searchParams.set(SHARE_PARAM, encoded);
    url.hash = "";
    return url.toString();
  } catch {
    return `?${SHARE_PARAM}=${encoded}`;
  }
}

/** Read the `look` param from `?look=...` (preferred) or `#look=...`; null when absent. */
export function readSharedLookParam(search: string, hash: string): string | null {
  const query = new URLSearchParams(search || "");
  if (query.has(SHARE_PARAM)) return query.get(SHARE_PARAM) ?? "";
  const fragment = new URLSearchParams((hash || "").replace(/^#/, ""));
  if (fragment.has(SHARE_PARAM)) return fragment.get(SHARE_PARAM) ?? "";
  return null;
}

/** Deterministic, filesystem-safe PNG filename for a look card. */
export function shareCardFileName(look: SharedLook): string {
  const slug = look.title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return `wardrobed-look-${slug || "card"}.png`;
}
