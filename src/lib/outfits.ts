import type {
  ColorFamily,
  DayInfo,
  DayKey,
  DayPlan,
  DayType,
  InnerLayer,
  Item,
  ItemContext,
  LearningProfile,
  Outfit,
  OutfitCheck,
  OutfitSlot,
  Plan,
  Preset,
  RuleSet,
  UniformRole,
  WearRecord,
  WeatherMode,
} from "../types";
import { COLOR_META, FABRIC_LABELS, FIT_LABELS, itemById, itemLabel } from "../data/items";
import { dayTypeDescription, daysSince, getSlotsForDay, slotLabel, slotShort, weatherLabel } from "./date";
import { isEmptyLearningProfile, learningBonus } from "./learning";
import { activePackNames, resolveRules } from "./packs";

export type RotationPartners = {
  tops: string[];
  layers: string[];
};

export type GenerateOptions = {
  items: Item[];
  laundry: string[];
  slot: OutfitSlot;
  dayType: DayType;
  weather: WeatherMode;
  worn: Record<string, WearRecord>;
  todayIso: string;
  seed?: number;
  rotation?: Record<string, number>;
  rotationPartners?: Record<string, RotationPartners>;
  limit?: number;
  /** Maximum visible layers per outfit. Defaults to 2; manual evaluation allows up to 2. */
  maxLayers?: number;
  learning?: LearningProfile;
  /** Active constraint-pack rules. Defaults to all built-in packs enabled. */
  rules?: RuleSet;
};

export const DEFAULT_RULES: RuleSet = resolveRules(undefined);

const NEUTRALS = new Set<ColorFamily>(["black", "navy", "white", "grey", "beige", "brown"]);
const PATTERNED = new Set(["check", "stripe", "graphic", "colourblock", "camo", "speckle", "watercolour"]);
const SMART_TOP_SUBCATEGORIES = new Set(["shirt", "polo", "jumper"]);
const CASUAL_TOP_SUBCATEGORIES = new Set(["tshirt", "longsleeve", "sweatshirt"]);
const LAYER_SUBCATEGORIES = new Set(["sweatshirt", "jumper", "hoodie", "jacket", "puffer", "trackjacket"]);
const MIDLAYER_SUBCATEGORIES = new Set(["sweatshirt", "jumper"]);
const OUTER_LAYER_SUBCATEGORIES = new Set(["jacket", "puffer", "hoodie", "trackjacket"]);
const HOODIE_TRACK_SUBCATEGORIES = new Set(["hoodie", "trackjacket"]);
const JEANS_JOGGERS = new Set(["jeans", "joggers"]);
const RELAXED_TOPS = new Set(["relaxed", "boxy", "regular"]);
const WIDE_FITS = new Set(["wide", "relaxed", "baggy"]);
const STRAIGHT_WIDE_FITS = new Set(["straight", "wide"]);
const STRAIGHT_REGULAR_FITS = new Set(["straight", "regular"]);
const KNIT_FABRICS = new Set(["knit", "rib-knit", "waffle-knit"]);
const FLEECE_TERRY_FABRICS = new Set(["fleece", "terry"]);
const DENIM_FLEECE_TERRY_FABRICS = new Set(["denim", "fleece", "terry"]);
const DENIM_FLEECE_TERRY_CHINO_FABRICS = new Set(["denim", "fleece", "terry", "chino"]);
const POPLIN_OXFORD_FABRICS = new Set(["poplin", "oxford"]);
export const MAX_LAYERS_DEFAULT = 2;
export const MAX_LAYERS_MANUAL = 2;
export const MAX_VISIBLE_WARMTH = 11;

type LayerRole = "top" | "bottom" | "layer" | "accessory";

export function isLayerEligible(item: Item): boolean {
  return item.category === "layer" || LAYER_SUBCATEGORIES.has(item.subcategory);
}

export function isMidlayer(item: Item): boolean {
  return MIDLAYER_SUBCATEGORIES.has(item.subcategory);
}

export function isOuterLayer(item: Item): boolean {
  return OUTER_LAYER_SUBCATEGORIES.has(item.subcategory);
}

export function isMidlayerWeightTop(top: Item): boolean {
  return MIDLAYER_SUBCATEGORIES.has(top.subcategory) || top.warmth >= 4;
}

export function maxVisibleLayers(top: Item): number {
  return isMidlayerWeightTop(top) ? 1 : 2;
}

export function visibleWarmth(top: Item, layers: Item[]): number {
  let total = top.warmth;
  for (const layer of layers) total += layer.warmth;
  return total;
}

/** All structural layer-sanity violations for a top + layer stack. */
export function layerSelectionIssues(top: Item, layers: Item[], rules: RuleSet = DEFAULT_RULES): string[] {
  const issues: string[] = [];
  if (layers.length === 0) return issues;
  const midlayerTop = isMidlayerWeightTop(top);
  const maxLayers = maxVisibleLayers(top);
  let midCount = 0;
  let outerCount = 0;
  for (const layer of layers) {
    if (isMidlayer(layer)) midCount++;
    else if (isOuterLayer(layer)) outerCount++;
  }
  if (midlayerTop && midCount > 0) {
    issues.push("A midlayer can't be worn over a sweatshirt or jumper top — use an outer layer instead.");
  }
  if (layers.length > maxLayers) {
    issues.push(
      midlayerTop
        ? "A sweatshirt or jumper top can take at most one outer layer."
        : "Use at most two layers: one midlayer and one outer layer.",
    );
  }
  if (midCount > 1) issues.push("Only one midlayer at a time — pick one sweatshirt or jumper.");
  if (outerCount > 1) issues.push("Only one outer layer at a time — pick one jacket, puffer, hoodie or track jacket.");
  if (rules.warmthCap) {
    const total = visibleWarmth(top, layers);
    if (total > rules.warmthCapValue) {
      issues.push(`Too warm/thick: top and layers add up to ${total} warmth (max ${rules.warmthCapValue}).`);
    }
  }
  return issues;
}

/** First structural layer-sanity violation, or null when the stack is sane. */
export function layerSanityError(top: Item, layers: Item[], rules: RuleSet = DEFAULT_RULES): string | null {
  const issues = layerSelectionIssues(top, layers, rules);
  return issues.length > 0 ? issues[0] : null;
}

function layerKindRank(item: Item): number {
  return isMidlayer(item) ? 0 : 1;
}

/** Orders layers inner-to-outer: midlayers (lower warmth first) before outerwear. */
export function orderLayers(layers: Item[]): Item[] {
  return [...layers].sort((a, b) => {
    const kind = layerKindRank(a) - layerKindRank(b);
    if (kind !== 0) return kind;
    const warmth = a.warmth - b.warmth;
    if (warmth !== 0) return warmth;
    return compareIds(a.id, b.id);
  });
}

export function outfitLayerIds(outfit: Pick<Outfit, "layerId" | "layerIds">): string[] {
  if (outfit.layerIds && outfit.layerIds.length > 0) {
    return outfit.layerIds.filter((id): id is string => Boolean(id));
  }
  return outfit.layerId ? [outfit.layerId] : [];
}

function contextsOf(item: Item): ItemContext[] {
  if (item.contexts && item.contexts.length > 0) return item.contexts;
  return isUniformSafe(item) ? ["dress"] : ["home", "out"];
}

function inContext(item: Item, context: ItemContext): boolean {
  return contextsOf(item).includes(context);
}

function isNeglected(item: Item): boolean {
  return Boolean(item.neglected);
}

function isReview(item: Item): boolean {
  return Boolean(item.review);
}

function quantityOf(item: Item): number {
  return item.quantity ?? 1;
}

function useTypeOf(item: Item): "everyday" | "occasional" {
  return item.useType ?? "everyday";
}

function conditionOf(item: Item): "like-new" | "good" | "worn" {
  return item.condition ?? "good";
}

function isClean(item: Item, laundry: string[]): boolean {
  return !laundry.includes(item.id);
}

/* ------------------------------------------------------------------ */
/* Constraint-pack predicates                                          */
/* ------------------------------------------------------------------ */

export function isUniformSafe(item: Item): boolean {
  return (item.uniform?.length ?? 0) > 0;
}

export function hasUniformRole(item: Item, role: UniformRole): boolean {
  return item.uniform?.includes(role) ?? false;
}

export function isFormalTrouser(item: Item): boolean {
  return Boolean(item.formalTrouser) && hasUniformRole(item, "formal");
}

export function isSmartTrouser(item: Item): boolean {
  return Boolean(item.formalTrouser) && hasUniformRole(item, "smart");
}

export function isDressTrouser(item: Item): boolean {
  return isFormalTrouser(item) || isSmartTrouser(item);
}

export function isFormalShirt(item: Item): boolean {
  return Boolean(item.collaredShirt) && hasUniformRole(item, "formal");
}

export function isSmartTop(item: Item): boolean {
  return (
    item.category === "top" &&
    hasUniformRole(item, "smart") &&
    Boolean(item.smartCasualTop || item.collaredShirt)
  );
}

export function isTie(item: Item): boolean {
  return Boolean(item.tie) && hasUniformRole(item, "formal");
}

export function isUniformLayer(item: Item): boolean {
  return isLayerEligible(item) && isUniformSafe(item);
}

export function isFormalLayer(item: Item): boolean {
  return isUniformLayer(item) && hasUniformRole(item, "formal");
}

export function isSmartLayer(item: Item): boolean {
  return isUniformLayer(item) && hasUniformRole(item, "smart");
}

export function isPlainTie(item: Item): boolean {
  return Boolean(item.tie) && (item.pattern === "plain" || item.pattern === "texture");
}

export function isSmartCasualTop(item: Item): boolean {
  return item.category === "top" && Boolean(item.smartCasual) && SMART_TOP_SUBCATEGORIES.has(item.subcategory);
}

export function isSmartCasualBottom(item: Item): boolean {
  return (
    item.category === "bottom" &&
    Boolean(item.smartCasual) &&
    (item.subcategory === "trousers" || item.subcategory === "jeans")
  );
}

export function isSmartCasualLayer(item: Item): boolean {
  return isLayerEligible(item) && Boolean(item.smartCasual) && !HOODIE_TRACK_SUBCATEGORIES.has(item.subcategory);
}

export type DressMode = "formal" | "smart" | "smartCasual" | "relaxed";

/** Which dress-code rule set applies to a day, given the active packs. */
export function dressModeFor(dayType: DayType, rules: RuleSet = DEFAULT_RULES): DressMode {
  if (rules.dressPack === "uniform") {
    if (dayType === "formal" && rules.formalDayRules) return "formal";
    if (rules.smartDayRules) return "smart";
    return "relaxed";
  }
  if (rules.dressPack === "smart") {
    if (rules.smartCasualRules) return "smartCasual";
    return "relaxed";
  }
  return "relaxed";
}

function isHomeTop(item: Item): boolean {
  return item.category === "top" && inContext(item, "home");
}

function isHomeBottom(item: Item): boolean {
  return item.category === "bottom" && inContext(item, "home");
}

function isHomeLayer(item: Item): boolean {
  return isLayerEligible(item) && inContext(item, "home");
}

function isOutTop(item: Item): boolean {
  return item.category === "top" && inContext(item, "out");
}

function isOutBottom(item: Item): boolean {
  return item.category === "bottom" && inContext(item, "out");
}

function isOutLayer(item: Item): boolean {
  return isLayerEligible(item) && inContext(item, "out");
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Curated pairings, not random: each score is a deliberate colour decision.
const COLOR_PAIRS: Record<string, number> = {
  "beige+black": 24,
  "beige+blue": 23,
  "beige+brown": 24,
  "beige+burgundy": 23,
  "beige+grey": 23,
  "beige+multi": 22,
  "beige+navy": 24,
  "beige+orange": 22,
  "beige+red": 21,
  "beige+rust": 24,
  "beige+sage": 23,
  "beige+teal": 23,
  "beige+white": 24,
  "black+blue": 23,
  "black+brown": 24,
  "black+burgundy": 24,
  "black+grey": 24,
  "black+multi": 22,
  "black+navy": 20,
  "black+orange": 22,
  "black+red": 24,
  "black+rust": 24,
  "black+sage": 23,
  "black+teal": 24,
  "black+white": 25,
  "blue+brown": 23,
  "blue+burgundy": 22,
  "blue+grey": 24,
  "blue+multi": 20,
  "blue+navy": 23,
  "blue+orange": 17,
  "blue+red": 18,
  "blue+rust": 20,
  "blue+sage": 22,
  "blue+teal": 20,
  "blue+white": 24,
  "brown+burgundy": 22,
  "brown+grey": 23,
  "brown+multi": 21,
  "brown+navy": 24,
  "brown+orange": 22,
  "brown+red": 21,
  "brown+rust": 24,
  "brown+sage": 24,
  "brown+teal": 24,
  "brown+white": 24,
  "burgundy+grey": 23,
  "burgundy+multi": 20,
  "burgundy+navy": 23,
  "burgundy+orange": 14,
  "burgundy+red": 13,
  "burgundy+rust": 19,
  "burgundy+sage": 21,
  "burgundy+teal": 22,
  "burgundy+white": 24,
  "grey+multi": 21,
  "grey+navy": 24,
  "grey+orange": 21,
  "grey+red": 23,
  "grey+rust": 23,
  "grey+sage": 23,
  "grey+teal": 23,
  "grey+white": 24,
  "multi+navy": 22,
  "multi+orange": 18,
  "multi+red": 18,
  "multi+rust": 20,
  "multi+sage": 20,
  "multi+teal": 20,
  "multi+white": 23,
  "navy+orange": 21,
  "navy+red": 22,
  "navy+rust": 25,
  "navy+sage": 23,
  "navy+teal": 22,
  "navy+white": 25,
  "orange+red": 12,
  "orange+rust": 14,
  "orange+sage": 18,
  "orange+teal": 18,
  "orange+white": 22,
  "red+rust": 12,
  "red+sage": 19,
  "red+teal": 18,
  "red+white": 23,
  "rust+sage": 21,
  "rust+teal": 22,
  "rust+white": 25,
  "sage+teal": 21,
  "sage+white": 24,
  "teal+white": 24,
};

const COLOR_PAIR_TABLE: Partial<Record<ColorFamily, Partial<Record<ColorFamily, number>>>> = {};
for (const [key, score] of Object.entries(COLOR_PAIRS)) {
  const [a, b] = key.split("+") as [ColorFamily, ColorFamily];
  if (!COLOR_PAIR_TABLE[a]) COLOR_PAIR_TABLE[a] = {};
  if (!COLOR_PAIR_TABLE[b]) COLOR_PAIR_TABLE[b] = {};
  COLOR_PAIR_TABLE[a][b] = score;
  COLOR_PAIR_TABLE[b][a] = score;
}

export function colorPairScore(a: Item, b: Item): number {
  if (a.color === b.color) {
    if (a.color === "black") return 20;
    if (a.color === "navy") return 19;
    if (NEUTRALS.has(a.color)) return 18;
    return 17;
  }
  const direct = COLOR_PAIR_TABLE[a.color]?.[b.color];
  if (direct !== undefined) return direct;
  if (a.color === "multi" || b.color === "multi") {
    const other = a.color === "multi" ? b.color : a.color;
    return NEUTRALS.has(other) ? 23 : 18;
  }
  return 16;
}

export type Hsl = { h: number; s: number; l: number };

const HSL_CACHE = new Map<string, Hsl>();

export function hexToHsl(hex: string): Hsl {
  const cached = HSL_CACHE.get(hex);
  if (cached) return cached;
  let clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    clean = clean
      .split("")
      .map((c) => c + c)
      .join("");
  }
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    const fallback = { h: 0, s: 0, l: 50 };
    HSL_CACHE.set(hex, fallback);
    return fallback;
  }
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const result = { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  HSL_CACHE.set(hex, result);
  return result;
}

function isDenimBottom(bottom: Item): boolean {
  return bottom.subcategory === "jeans";
}

function saturationMatchScore(top: Item, bottom: Item): number {
  const topNeutral = NEUTRALS.has(top.color);
  const bottomNeutral = NEUTRALS.has(bottom.color) || isDenimBottom(bottom);
  if (topNeutral && bottomNeutral) return 2.5;
  if (topNeutral || bottomNeutral) {
    const accent = topNeutral ? bottom : top;
    return hexToHsl(accent.colorHex).s <= 65 ? 2.5 : 2;
  }
  const a = hexToHsl(top.colorHex);
  const b = hexToHsl(bottom.colorHex);
  const satDiff = Math.abs(a.s - b.s);
  const lightDiff = Math.abs(a.l - b.l);
  if (satDiff <= 35) return lightDiff <= 40 ? 3 : 2;
  if (satDiff <= 45) return lightDiff <= 45 ? 2 : 1.5;
  if (satDiff <= 55) return 1;
  return 0.5;
}

function anchorTonesScore(top: Item, bottom: Item, layers: Item[], accessory: Item | undefined): number {
  const colors = new Set<ColorFamily>();
  if (!NEUTRALS.has(top.color)) colors.add(top.color);
  if (!NEUTRALS.has(bottom.color) && !isDenimBottom(bottom)) colors.add(bottom.color);
  for (const layer of layers) {
    if (!NEUTRALS.has(layer.color)) colors.add(layer.color);
  }
  if (accessory && !NEUTRALS.has(accessory.color)) colors.add(accessory.color);
  const count = colors.size;
  if (count <= 1) return 3;
  if (count === 2) return 4;
  if (count === 3) return 1;
  return 0;
}

function colorBalanceScore(top: Item, bottom: Item, layers: Item[], accessory: Item | undefined): number {
  const topNeutral = NEUTRALS.has(top.color);
  const bottomNeutral = NEUTRALS.has(bottom.color) || isDenimBottom(bottom);
  const competingMains = !topNeutral && !bottomNeutral && top.color !== bottom.color;

  let s = 2;
  if (bottomNeutral && topNeutral) {
    s += 1.5;
    if (top.color === bottom.color) s += 0.5;
  } else if (bottomNeutral && !topNeutral) {
    s += 2;
  } else if (!bottomNeutral && topNeutral) {
    s += 1.5;
  } else if (top.color === bottom.color) {
    s += 1;
  } else {
    s -= 1.5;
  }

  let layerBonus = 0;
  let layerPenalty = 0;
  for (const layer of layers) {
    const layerNeutral = NEUTRALS.has(layer.color);
    const echoesMain = layer.color === top.color || layer.color === bottom.color;
    if (layerNeutral || echoesMain) layerBonus += 0.25;
    else if (competingMains) layerPenalty += 0.5;
  }
  s += Math.min(0.5, layerBonus) - Math.min(0.5, layerPenalty);

  if (accessory) {
    const accentNeutral = NEUTRALS.has(accessory.color);
    const echoesMain = accessory.color === top.color || accessory.color === bottom.color;
    if (accentNeutral || echoesMain) s += 0.5;
    else if (competingMains) s -= 0.5;
  }

  return Math.max(0, Math.min(5, s));
}

function denimScore(top: Item, bottom: Item, layers: Item[]): number {
  if (!isDenimBottom(bottom)) return 0;
  const louder = !NEUTRALS.has(top.color) || layers.some((layer) => !NEUTRALS.has(layer.color));
  return louder ? 1 : 0.5;
}

function accentPiece(layers: Item[], accessory: Item | undefined): Item | undefined {
  if (accessory) return accessory;
  for (let i = layers.length - 1; i >= 0; i--) {
    if (!NEUTRALS.has(layers[i].color)) return layers[i];
  }
  return layers.length > 0 ? layers[layers.length - 1] : undefined;
}

function accentScore(top: Item, bottom: Item, layers: Item[], accessory: Item | undefined): number {
  const accent = accentPiece(layers, accessory);
  if (!accent) return 0.5;
  const accentNeutral = NEUTRALS.has(accent.color);
  const echoesMain = accent.color === top.color || accent.color === bottom.color;
  if (accentNeutral || echoesMain) return 1;
  const nonNeutral = new Set<ColorFamily>();
  if (!NEUTRALS.has(top.color)) nonNeutral.add(top.color);
  if (!NEUTRALS.has(bottom.color) && !isDenimBottom(bottom)) nonNeutral.add(bottom.color);
  for (const layer of layers) {
    if (!NEUTRALS.has(layer.color)) nonNeutral.add(layer.color);
  }
  if (accessory && !NEUTRALS.has(accessory.color)) nonNeutral.add(accessory.color);
  return nonNeutral.size <= 2 ? 1 : 0;
}

export type ColorTheoryBreakdown = {
  anchorTones: number;
  balance: number;
  saturation: number;
  denim: number;
  accent: number;
  total: number;
};

export function colorTheoryBreakdown(
  top: Item,
  bottom: Item,
  layers: Item[] = [],
  accessory?: Item,
): ColorTheoryBreakdown {
  const anchorTones = anchorTonesScore(top, bottom, layers, accessory);
  const balance = colorBalanceScore(top, bottom, layers, accessory);
  const saturation = saturationMatchScore(top, bottom);
  const denim = denimScore(top, bottom, layers);
  const accent = accentScore(top, bottom, layers, accessory);
  const total = Math.max(0, Math.min(14, anchorTones + balance + saturation + denim + accent));
  return { anchorTones, balance, saturation, denim, accent, total };
}

export function colorTheoryScore(
  top: Item,
  bottom: Item,
  layers: Item[] = [],
  accessory?: Item,
): number {
  return colorTheoryBreakdown(top, bottom, layers, accessory).total;
}

function patternScore(top: Item, bottom: Item): number {
  const topPatterned = PATTERNED.has(top.pattern);
  const bottomPatterned = PATTERNED.has(bottom.pattern);
  if (topPatterned && bottomPatterned) return 2;
  if (topPatterned || bottomPatterned) return 8;
  return 6;
}

function itemFreshness(item: Item, worn: Record<string, WearRecord>, todayIso: string, floor = 0): number {
  const rec = worn[item.id];
  if (!rec || rec.count === 0) return 20;
  const days = daysSince(rec.lastWorn, todayIso);
  let score = days >= 21 ? 19 : days >= 14 ? 18 : days >= 7 ? 15 : days >= 4 ? 11 : days >= 2 ? 6 : 1;
  score -= Math.min(5, rec.count * 0.4);
  return Math.max(floor, score);
}

function weatherScore(top: Item, bottom: Item, layers: Item[], weather: WeatherMode, inner?: InnerLayer): number {
  if (weather === "cold") {
    let s = top.warmth >= 4 ? 16 : top.warmth === 3 ? 13 : top.warmth === 2 ? 8 : 4;
    if (bottom.subcategory === "shorts") s -= 8;
    if (layers.length > 0) {
      let layerWarmth = 0;
      for (const layer of layers) layerWarmth += layer.warmth >= 4 ? 9 : layer.warmth === 3 ? 6 : 2;
      s += Math.min(15, layerWarmth);
    } else if (!inner) {
      s -= 7;
    }
    if (inner) {
      // A thermal base layer is warmer than a vest; both let the outfit stay
      // visible with fewer outer layers.
      s += inner === "thermal" ? 6 : 4;
      if (layers.length <= 1) s += inner === "thermal" ? 3 : 2;
    }
    return Math.max(0, Math.min(31, s));
  }
  if (weather === "mild") {
    let s = top.warmth >= 2 && top.warmth <= 4 ? 14 : top.warmth === 5 ? 10 : 9;
    if (layers.length > 0) s += 2 + Math.min(1, layers.length - 1);
    if (inner) s += inner === "thermal" ? 2 : 1;
    return s;
  }
  let s = top.warmth <= 2 ? 15 : top.warmth === 3 ? 10 : top.warmth === 4 ? 4 : 0;
  if (bottom.subcategory === "shorts") s += 4;
  if (bottom.subcategory === "joggers") s -= 2;
  if (layers.length > 0) s -= 18 + (layers.length - 1) * 6;
  if (inner) s -= inner === "thermal" ? 12 : 8;
  return inner ? Math.max(-12, s) : Math.max(0, s);
}

function layersAreOrdered(layers: Item[]): boolean {
  for (let i = 1; i < layers.length; i++) {
    const prev = layers[i - 1];
    const cur = layers[i];
    const kp = layerKindRank(prev);
    const kc = layerKindRank(cur);
    if (kp > kc) return false;
    if (kp === kc) {
      if (kp === 1) return false;
      if (prev.warmth > cur.warmth) return false;
      if (prev.warmth === cur.warmth && compareIds(prev.id, cur.id) > 0) return false;
    }
  }
  return true;
}

function isCompatible(
  top: Item,
  bottom: Item,
  layers: Item[],
  accessory: Item | undefined,
  slot: OutfitSlot,
  dayType: DayType,
  weather: WeatherMode,
  rules: RuleSet,
): boolean {
  return isCompatibleCore(top, bottom, layers, accessory, slot, dayType, weather, rules);
}

function dressSlotCompatible(
  top: Item,
  bottom: Item,
  layers: Item[],
  accessory: Item | undefined,
  dayType: DayType,
  rules: RuleSet,
): boolean {
  const pack = rules.dressPack;
  if (!pack) return false;
  const uniform = pack === "uniform";
  if (uniform && rules.uniformSafeOnly) {
    if (!isUniformSafe(top) || !isUniformSafe(bottom)) return false;
    if (accessory && !isUniformSafe(accessory)) return false;
    for (const layer of layers) {
      if (!isUniformSafe(layer)) return false;
    }
  }
  if (uniform && rules.uniformLayerRules) {
    for (const layer of layers) {
      if (!isUniformLayer(layer)) return false;
      if (isMidlayer(layer) && top.subcategory !== "shirt") return false;
    }
  }
  if (accessory) {
    if (accessory.category !== "accessory" || accessory.subcategory !== "tie") return false;
    if (rules.tieRules && PATTERNED.has(top.pattern)) return false;
  }

  const mode = dressModeFor(dayType, rules);
  if (mode === "formal") {
    if (!isFormalShirt(top) || !isFormalTrouser(bottom)) return false;
    if (top.subcategory !== "shirt") return false;
    for (const layer of layers) {
      if (!isFormalLayer(layer)) return false;
    }
    if (rules.tiesOnFormalDays && !accessory) return false;
    return true;
  }
  if (mode === "smart") {
    if (!isSmartTop(top) || !isSmartTrouser(bottom)) return false;
    if (!SMART_TOP_SUBCATEGORIES.has(top.subcategory)) return false;
    for (const layer of layers) {
      if (!isSmartLayer(layer)) return false;
    }
    if (accessory && rules.tieRules) {
      const plainShirt = top.pattern === "plain" && Boolean(top.collaredShirt) && isFormalShirt(top);
      if (!isPlainTie(accessory) || !plainShirt || !isFormalTrouser(bottom) || layers.length > 0) return false;
    }
    return true;
  }
  if (mode === "smartCasual") {
    if (!isSmartCasualTop(top) || !isSmartCasualBottom(bottom)) return false;
    for (const layer of layers) {
      if (!isSmartCasualLayer(layer)) return false;
    }
    if (accessory) return false;
    return true;
  }
  return true;
}

function isCompatibleCore(
  top: Item,
  bottom: Item,
  layers: Item[],
  accessory: Item | undefined,
  slot: OutfitSlot,
  dayType: DayType,
  weather: WeatherMode,
  rules: RuleSet,
): boolean {
  if (top.id === bottom.id) return false;
  for (let i = 0; i < layers.length; i++) {
    const id = layers[i].id;
    if (id === top.id || id === bottom.id) return false;
    for (let j = i + 1; j < layers.length; j++) {
      if (layers[j].id === id) return false;
    }
  }
  if (accessory) {
    if (accessory.id === top.id || accessory.id === bottom.id) return false;
    for (const layer of layers) {
      if (layer.id === accessory.id) return false;
    }
  }

  if (!layersAreOrdered(layers)) return false;
  if (layerSanityError(top, layers, rules) !== null) return false;

  const t = top.subcategory;
  const b = bottom.subcategory;
  const hasLayer = layers.length > 0;
  let hasHoodieOrTrack = false;
  for (const layer of layers) {
    if (HOODIE_TRACK_SUBCATEGORIES.has(layer.subcategory)) hasHoodieOrTrack = true;
  }

  // Rule-driven hard rules (each can be toggled off in the Rules panel).
  if (rules.shirtShorts && t === "shirt" && b === "shorts") return false;
  if (rules.layersOverShorts && hasLayer && b === "shorts") return false;
  if (rules.joggersSmartTops && b === "joggers" && SMART_TOP_SUBCATEGORIES.has(t)) return false;
  if (
    rules.hoodieTrousers &&
    hasHoodieOrTrack &&
    (b === "trousers" || SMART_TOP_SUBCATEGORIES.has(t) || Boolean(top.collaredShirt))
  ) {
    return false;
  }
  if (rules.coldNoShorts && weather === "cold" && b === "shorts") return false;
  if (accessory && rules.tieRules && PATTERNED.has(top.pattern)) return false;

  if (slot === "home") {
    if (!inContext(top, "home") || !inContext(bottom, "home")) return false;
    for (const layer of layers) {
      if (!inContext(layer, "home")) return false;
    }
    if (accessory) {
      if (rules.noTieCasual) return false;
      if (accessory.category !== "accessory" || accessory.subcategory !== "tie") return false;
    }
    return true;
  }

  if (slot === "out") {
    if (!inContext(top, "out") || !inContext(bottom, "out")) return false;
    for (const layer of layers) {
      if (!inContext(layer, "out")) return false;
    }
    if (accessory) {
      if (rules.noTieCasual) return false;
      if (accessory.category !== "accessory" || accessory.subcategory !== "tie") return false;
    }
    return true;
  }

  if (slot === "dress") {
    return dressSlotCompatible(top, bottom, layers, accessory, dayType, rules);
  }

  return false;
}

function layerStyleBonus(layer: Item): number {
  const l = layer.subcategory;
  if (l === "jacket") return 10;
  if (l === "puffer") return 9;
  if (l === "hoodie") return 10;
  if (l === "trackjacket") return 9;
  if (l === "sweatshirt") return 8;
  if (l === "jumper") return 9;
  return 0;
}

function styleAffinity(top: Item, bottom: Item, layers: Item[], slot: OutfitSlot): number {
  const t = top.subcategory;
  const b = bottom.subcategory;
  let s = 0;

  if (t === "shirt" && b === "trousers") s += 12;
  else if (t === "polo" && b === "trousers") s += 12;
  else if (t === "jumper" && b === "trousers") s += 12;
  else if (t === "shirt" && b === "jeans") s += 9;
  else if (t === "polo" && b === "jeans") s += 10;
  else if (t === "polo" && b === "shorts") s += 9;
  else if (t === "jumper" && b === "jeans") s += 10;
  else if (t === "jumper" && b === "shorts") s += 5;
  else if (t === "sweatshirt" && JEANS_JOGGERS.has(b)) s += 11;
  else if (t === "sweatshirt" && b === "shorts") s += 6;
  else if (t === "tshirt" && JEANS_JOGGERS.has(b)) s += 10;
  else if (t === "tshirt" && b === "shorts") s += 11;
  else if (t === "longsleeve" && JEANS_JOGGERS.has(b)) s += 10;
  else if (t === "longsleeve" && b === "shorts") s += 8;
  else s += 4;

  // Silhouette: relaxed tops with wide/relaxed bottoms; tailored tops with straight/wide trousers.
  if (RELAXED_TOPS.has(top.fit) && WIDE_FITS.has(bottom.fit)) s += 2;
  if (top.fit === "tailored" && STRAIGHT_WIDE_FITS.has(bottom.fit)) s += 2;
  if (top.fit === "regular" && STRAIGHT_REGULAR_FITS.has(bottom.fit)) s += 1;

  // Fabric: knit with twill, fleece/terry with denim/fleece, jersey with denim/fleece/chino, poplin/oxford with twill.
  if (KNIT_FABRICS.has(top.fabric) && bottom.fabric === "twill") s += 2;
  if (FLEECE_TERRY_FABRICS.has(top.fabric) && DENIM_FLEECE_TERRY_FABRICS.has(bottom.fabric)) s += 2;
  if (top.fabric === "jersey" && DENIM_FLEECE_TERRY_CHINO_FABRICS.has(bottom.fabric)) s += 1;
  if (POPLIN_OXFORD_FABRICS.has(top.fabric) && bottom.fabric === "twill") s += 2;

  for (const layer of layers) s += layerStyleBonus(layer);

  if (slot === "dress" && t === "shirt" && b === "trousers") s += 2;
  return Math.min(18, s);
}

function layerSlotBonus(layer: Item, slot: OutfitSlot): number {
  if (slot === "home") {
    if (layer.subcategory === "hoodie") return 2;
    if (layer.subcategory === "trackjacket") return 1;
    if (layer.subcategory === "sweatshirt") return 1;
    return 0;
  }
  if (slot === "out") {
    if (layer.subcategory === "hoodie") return 2;
    if (layer.subcategory === "trackjacket") return 1;
    if (layer.subcategory === "puffer") return 1;
    if (layer.subcategory === "jacket") return 1;
    return 0;
  }
  return 0;
}

function slotBonus(top: Item, bottom: Item, layers: Item[], slot: OutfitSlot): number {
  let s = 0;
  if (slot === "home") {
    if (bottom.subcategory === "joggers") s += 6;
    else if (bottom.subcategory === "shorts") s += 4;
    else if (bottom.subcategory === "jeans") s += 1;
    if (top.subcategory === "sweatshirt") s += 2;
    else if (top.subcategory === "tshirt") s += 1;
    else if (top.subcategory === "longsleeve") s += 1;
  } else if (slot === "out") {
    if (bottom.subcategory === "jeans") s += 6;
    else if (bottom.subcategory === "shorts") s += bottom.fabric === "chino" ? 5 : 2;
    else if (bottom.subcategory === "joggers") s += 1;
    if (top.subcategory === "tshirt") s += 2;
    else if (top.subcategory === "sweatshirt") s += 2;
    else if (top.subcategory === "longsleeve") s += 1;
    else if (SMART_TOP_SUBCATEGORIES.has(top.subcategory)) s += 1;
  }
  for (const layer of layers) s += layerSlotBonus(layer, slot);
  return Math.min(10, s);
}

function layerScore(layers: Item[], top: Item, bottom: Item, weather: WeatherMode): number {
  if (layers.length === 0) return 0;
  let harmonySum = 0;
  let harmonyCount = 0;
  let patternedLayer = false;
  for (const layer of layers) {
    harmonySum += (colorPairScore(layer, top) + colorPairScore(layer, bottom)) / 2;
    harmonyCount++;
    if (PATTERNED.has(layer.pattern)) patternedLayer = true;
  }
  for (let i = 0; i < layers.length - 1; i++) {
    harmonySum += colorPairScore(layers[i], layers[i + 1]);
    harmonyCount++;
  }
  const harmony = harmonySum / harmonyCount;
  let s = (harmony / 25) * 8;
  if (weather === "cold") s += 6 + (layers.length - 1) * 2;
  else if (weather === "mild") s += 1 + (layers.length - 1) * 1;
  else s -= 10 + (layers.length - 1) * 4;
  if (patternedLayer && PATTERNED.has(top.pattern)) s -= 3;
  if (layers.length > 1 && PATTERNED.has(layers[0].pattern) && PATTERNED.has(layers[1].pattern)) s -= 3;
  const max = layers.length === 1 ? 14 : layers.length === 2 ? 16 : 18;
  return Math.max(0, Math.min(max, s));
}

function accessoryScore(accessory: Item | undefined, top: Item, bottom: Item, weather: WeatherMode): number {
  if (!accessory) return 0;
  let s = (colorPairScore(accessory, top) / 25) * 6 + 4;
  if (accessory.pattern === "texture" || accessory.pattern === "plain") {
    s += PATTERNED.has(top.pattern) ? 2 : 1;
  } else if (accessory.pattern === "stripe") {
    if (top.pattern === "plain") s += 2;
    else if (top.pattern === "check" || top.pattern === "stripe") s -= 2;
  }
  s += (colorPairScore(accessory, bottom) / 25) * 2;
  // Darker ties suit cold weather; lighter ties suit mild and warm days.
  const hsl = hexToHsl(accessory.colorHex);
  if (weather === "cold" && hsl.l < 40) s += 1.5;
  else if (weather !== "cold" && hsl.l >= 40) s += 1.5;
  return Math.max(0, Math.min(12, s));
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function jitter(key: string, seed: number): number {
  return (hashString(`${key}|${seed}`) % 1000) / 1000;
}

const ROTATION_PENALTY = { top: 18, bottom: 5, layer: 6, accessory: 2 } as const;
const VERSATILITY_MAX = 5;
const VERSATILITY_WEIGHT: Record<LayerRole, number> = {
  top: 0.35,
  bottom: 0.35,
  layer: 0.2,
  accessory: 0.1,
};

function sameIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (const id of a) {
    if (!b.includes(id)) return false;
  }
  return true;
}

function bottomRewearBonus(
  bottom: Item,
  top: Item,
  layerIds: string[],
  rotation: Record<string, number>,
  rotationPartners?: Record<string, RotationPartners>,
): number {
  if ((rotation[bottom.id] ?? 0) === 0) return 0;
  const history = rotationPartners?.[bottom.id];
  if (history) {
    const differentTop = !history.tops.includes(top.id);
    const differentLayer =
      layerIds.length > 0 ? !sameIdSet(layerIds, history.layers) : history.layers.length > 0;
    if (differentTop && differentLayer) return 4;
    if (differentTop || differentLayer) return 2;
    return 0;
  }
  const topWears = rotation[top.id] ?? 0;
  let layerWears = 0;
  for (const id of layerIds) layerWears += rotation[id] ?? 0;
  if (topWears === 0 && layerIds.length > 0 && layerWears === 0) return 3;
  if (topWears === 0) return 2;
  if (layerIds.length > 0 && layerWears === 0) return 1;
  return 0;
}

function freshnessMap(items: Item[], worn: Record<string, WearRecord>, todayIso: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of items) map.set(item.id, itemFreshness(item, worn, todayIso));
  return map;
}

function rawOutfitScore(
  top: Item,
  bottom: Item,
  layers: Item[],
  accessory: Item | undefined,
  opts: GenerateOptions,
  precomputedStyle?: number,
  freshness?: Map<string, number>,
  precomputedLayerIds?: string[],
  inner?: InnerLayer,
): number {
  const { slot, dayType, weather, worn, todayIso, seed = 0, rotation = {}, rotationPartners, learning } = opts;
  const rules = opts.rules ?? DEFAULT_RULES;
  const optionalTie = slot === "dress" && dayType === "formal" && !rules.tiesOnFormalDays;
  const color = colorPairScore(top, bottom);
  const colorTheory = colorTheoryScore(top, bottom, layers, optionalTie ? undefined : accessory);
  const pattern = patternScore(top, bottom);
  const style = precomputedStyle ?? styleAffinity(top, bottom, layers, slot);
  const topFresh = freshness ? (freshness.get(top.id) ?? 20) : itemFreshness(top, worn, todayIso);
  const bottomFresh = freshness ? (freshness.get(bottom.id) ?? 20) : itemFreshness(bottom, worn, todayIso, 8);
  const freshnessScore = topFresh * 0.7 + Math.max(8, bottomFresh) * 0.3;
  const weatherFit = weatherScore(top, bottom, layers, weather, inner);
  const layerFit = layerScore(layers, top, bottom, weather);
  const accessoryFit = accessoryScore(accessory, top, bottom, weather);
  const occasion = slot === "dress" ? 8 : 6;
  const bonus = slotBonus(top, bottom, layers, slot);
  const layerIds = precomputedLayerIds ?? layers.map((layer) => layer.id);
  const rewear = bottomRewearBonus(bottom, top, layerIds, rotation, rotationPartners);

  let rotationPenalty =
    (rotation[top.id] ?? 0) * ROTATION_PENALTY.top + (rotation[bottom.id] ?? 0) * ROTATION_PENALTY.bottom;
  for (const id of layerIds) rotationPenalty += (rotation[id] ?? 0) * ROTATION_PENALTY.layer;
  if (accessory) rotationPenalty += (rotation[accessory.id] ?? 0) * ROTATION_PENALTY.accessory;

  const key = `${slot}-${dayType}-${top.id}-${bottom.id}-${layerIds.join("+")}-${accessory?.id ?? ""}`;
  const noise = jitter(key, seed) * 7;
  const learned =
    learning && !isEmptyLearningProfile(learning)
      ? learningBonus(
          learning,
          {
            topId: top.id,
            bottomId: bottom.id,
            layerId: layerIds[layerIds.length - 1],
            layerIds: layerIds.length > 0 ? layerIds : undefined,
            accessoryId: accessory?.id,
          },
          opts.items,
        )
      : 0;
  return (
    color +
    colorTheory +
    pattern +
    style +
    freshnessScore +
    weatherFit +
    layerFit +
    (optionalTie ? (accessory ? -4 : 0) : accessoryFit) +
    occasion +
    bonus +
    rewear -
    rotationPenalty +
    noise +
    learned
  );
}

function candidateSets(
  items: Item[],
  laundry: string[],
  slot: OutfitSlot,
  dayType: DayType,
  weather: WeatherMode,
  rules: RuleSet,
) {
  const available = items.filter((item) => isClean(item, laundry));
  const tops = available.filter((item) => item.category === "top");
  const bottoms = available.filter((item) => item.category === "bottom");
  const layers = available.filter(isLayerEligible);
  const accessories = available.filter((item) => item.category === "accessory" && Boolean(item.tie));
  const layerPool = weather === "warm" ? [] : layers;

  if (slot === "home") {
    return {
      tops: tops.filter(isHomeTop),
      bottoms: bottoms.filter(isHomeBottom),
      layers: layerPool.filter(isHomeLayer),
      accessories: rules.noTieCasual ? ([] as Item[]) : accessories,
    };
  }

  if (slot === "out") {
    return {
      tops: tops.filter(isOutTop),
      bottoms: bottoms.filter(isOutBottom),
      layers: layerPool.filter(isOutLayer),
      accessories: rules.noTieCasual ? ([] as Item[]) : accessories,
    };
  }

  const dressPool = (list: Item[]): Item[] => {
    if (rules.dressPack === "uniform") {
      return rules.uniformSafeOnly ? list.filter(isUniformSafe) : list;
    }
    return list.filter((item) => inContext(item, "dress"));
  };
  const dressTops = dressPool(tops);
  const dressBottoms = dressPool(bottoms);
  const dressLayers = dressPool(layerPool);
  const dressAccessories = dressPool(accessories);
  const mode = dressModeFor(dayType, rules);

  if (rules.dressPack === "uniform" && mode === "formal") {
    return {
      tops: dressTops.filter(isFormalShirt),
      bottoms: dressBottoms.filter(isFormalTrouser),
      layers: dressLayers.filter(isFormalLayer),
      accessories: dressAccessories.filter(isTie),
    };
  }
  if (rules.dressPack === "uniform" && mode === "smart") {
    return {
      tops: dressTops.filter(isSmartTop),
      bottoms: dressBottoms.filter(isSmartTrouser),
      layers: dressLayers.filter(isSmartLayer),
      accessories: dressAccessories.filter(isTie),
    };
  }
  if (mode === "smartCasual") {
    return {
      tops: dressTops.filter(isSmartCasualTop),
      bottoms: dressBottoms.filter(isSmartCasualBottom),
      layers: dressLayers.filter(isSmartCasualLayer),
      accessories: [] as Item[],
    };
  }
  return {
    tops: dressTops,
    bottoms: dressBottoms,
    layers: dressLayers,
    accessories: dressAccessories,
  };
}

function buildLayerOptions(layers: Item[], maxLayers: number, top?: Item, rules: RuleSet = DEFAULT_RULES): Item[][] {
  const cap = Math.max(0, Math.min(MAX_LAYERS_MANUAL, Math.floor(maxLayers)));
  const options: Item[][] = [[]];
  if (cap === 0 || layers.length === 0) return options;
  const ordered = orderLayers(layers);
  for (const layer of ordered) options.push([layer]);
  if (cap >= 2) {
    const mids = ordered.filter(isMidlayer);
    const outers = ordered.filter(isOuterLayer);
    for (const mid of mids) {
      for (const outer of outers) {
        options.push(orderLayers([mid, outer]));
      }
    }
  }
  if (top) {
    return options.filter((option) => layerSanityError(top, option, rules) === null);
  }
  return options;
}

function accessoryOptionsFor(
  sets: ReturnType<typeof candidateSets>,
  slot: OutfitSlot,
  dayType: DayType,
  rules: RuleSet,
): Array<Item | undefined> {
  if (slot === "dress") {
    const mode = dressModeFor(dayType, rules);
    if (mode === "formal") {
      return rules.tiesOnFormalDays ? sets.accessories : [undefined, ...sets.accessories];
    }
    if (mode === "smart") return [undefined, ...sets.accessories];
    if (mode === "smartCasual") return [undefined];
    return [undefined, ...sets.accessories];
  }
  if (slot === "out" && !rules.noTieCasual) return [undefined, ...sets.accessories];
  return [undefined];
}

function formalTieRequired(slot: OutfitSlot, dayType: DayType, rules: RuleSet): boolean {
  return slot === "dress" && dressModeFor(dayType, rules) === "formal" && rules.tiesOnFormalDays;
}

type VersatilityPool = {
  itemCounts: Map<string, number>;
  maxByRole: Partial<Record<LayerRole, number>>;
};

function addToPool(pool: VersatilityPool, item: Item, role: LayerRole): void {
  const count = (pool.itemCounts.get(item.id) ?? 0) + 1;
  pool.itemCounts.set(item.id, count);
  if (count > (pool.maxByRole[role] ?? 0)) pool.maxByRole[role] = count;
}

function versatilityBonusForSelection(
  pool: VersatilityPool,
  top: Item,
  bottom: Item,
  layers: Item[],
  accessory: Item | undefined,
): number {
  let weighted = 0;
  let weightSum = 0;
  const topMax = pool.maxByRole.top ?? 0;
  const topWeight = VERSATILITY_WEIGHT.top;
  weighted += topWeight * (topMax > 0 ? (pool.itemCounts.get(top.id) ?? 0) / topMax : 0);
  weightSum += topWeight;
  const bottomMax = pool.maxByRole.bottom ?? 0;
  const bottomWeight = VERSATILITY_WEIGHT.bottom;
  weighted += bottomWeight * (bottomMax > 0 ? (pool.itemCounts.get(bottom.id) ?? 0) / bottomMax : 0);
  weightSum += bottomWeight;
  const layerMax = pool.maxByRole.layer ?? 0;
  const layerWeight = VERSATILITY_WEIGHT.layer;
  for (const layer of layers) {
    weighted += layerWeight * (layerMax > 0 ? (pool.itemCounts.get(layer.id) ?? 0) / layerMax : 0);
    weightSum += layerWeight;
  }
  if (accessory) {
    const accMax = pool.maxByRole.accessory ?? 0;
    const accWeight = VERSATILITY_WEIGHT.accessory;
    weighted += accWeight * (accMax > 0 ? (pool.itemCounts.get(accessory.id) ?? 0) / accMax : 0);
    weightSum += accWeight;
  }
  return weightSum > 0 ? Math.round((weighted / weightSum) * VERSATILITY_MAX) : 0;
}

function computeVersatilityPool(
  items: Item[],
  laundry: string[],
  slot: OutfitSlot,
  dayType: DayType,
  weather: WeatherMode,
  rules: RuleSet,
  maxLayers = MAX_LAYERS_DEFAULT,
): VersatilityPool {
  const sets = candidateSets(items, laundry, slot, dayType, weather, rules);
  const pool: VersatilityPool = { itemCounts: new Map(), maxByRole: {} };
  if (sets.tops.length === 0 || sets.bottoms.length === 0) return pool;
  if (formalTieRequired(slot, dayType, rules) && sets.accessories.length === 0) return pool;
  const layerOptions = buildLayerOptions(sets.layers, maxLayers, undefined, rules);
  const accessoryOptions = accessoryOptionsFor(sets, slot, dayType, rules);
  for (const top of sets.tops) {
    const topLayerOptions = layerOptions.filter((layers) => layerSanityError(top, layers, rules) === null);
    for (const bottom of sets.bottoms) {
      if (top.id === bottom.id) continue;
      for (const layers of topLayerOptions) {
        let duplicate = false;
        for (const layer of layers) {
          if (layer.id === top.id || layer.id === bottom.id) {
            duplicate = true;
            break;
          }
        }
        if (duplicate) continue;
        for (const accessory of accessoryOptions) {
          if (accessory) {
            if (accessory.id === top.id || accessory.id === bottom.id) continue;
            let accDuplicate = false;
            for (const layer of layers) {
              if (layer.id === accessory.id) {
                accDuplicate = true;
                break;
              }
            }
            if (accDuplicate) continue;
          }
          if (!isCompatibleCore(top, bottom, layers, accessory, slot, dayType, weather, rules)) continue;
          if (styleAffinity(top, bottom, layers, slot) <= 0) continue;
          addToPool(pool, top, "top");
          addToPool(pool, bottom, "bottom");
          for (const layer of layers) addToPool(pool, layer, "layer");
          if (accessory) addToPool(pool, accessory, "accessory");
        }
      }
    }
  }
  return pool;
}

export function generateOutfits(opts: GenerateOptions): Outfit[] {
  const { items, laundry, slot, dayType, weather, limit = 24, maxLayers = MAX_LAYERS_DEFAULT } = opts;
  const rules = opts.rules ?? DEFAULT_RULES;
  const sets = candidateSets(items, laundry, slot, dayType, weather, rules);
  if (sets.tops.length === 0 || sets.bottoms.length === 0) return [];
  if (formalTieRequired(slot, dayType, rules) && sets.accessories.length === 0) return [];

  const layerOptions = buildLayerOptions(sets.layers, maxLayers, undefined, rules).map((layers) => {
    const layerIds = layers.map((layer) => layer.id);
    return { layers, layerIds, layerKey: layerIds.length > 0 ? layerIds.join("+") : "none" };
  });
  const accessoryOptions = accessoryOptionsFor(sets, slot, dayType, rules);
  const fresh = freshnessMap(items, opts.worn, opts.todayIso);

  type Draft = {
    top: Item;
    bottom: Item;
    layers: Item[];
    layerIds: string[];
    layerKey: string;
    accessory: Item | undefined;
    raw: number;
    score: number;
  };
  const drafts: Draft[] = [];
  for (const top of sets.tops) {
    const topLayerOptions = layerOptions.filter((option) => layerSanityError(top, option.layers, rules) === null);
    for (const bottom of sets.bottoms) {
      if (top.id === bottom.id) continue;
      for (const option of topLayerOptions) {
        const { layers, layerIds, layerKey } = option;
        let duplicate = false;
        for (const layer of layers) {
          if (layer.id === top.id || layer.id === bottom.id) {
            duplicate = true;
            break;
          }
        }
        if (duplicate) continue;
        for (const accessory of accessoryOptions) {
          if (accessory) {
            if (accessory.id === top.id || accessory.id === bottom.id) continue;
            let accDuplicate = false;
            for (const layer of layers) {
              if (layer.id === accessory.id) {
                accDuplicate = true;
                break;
              }
            }
            if (accDuplicate) continue;
          }
          if (!isCompatibleCore(top, bottom, layers, accessory, slot, dayType, weather, rules)) continue;
          const style = styleAffinity(top, bottom, layers, slot);
          if (style <= 0) continue;
          const raw = rawOutfitScore(top, bottom, layers, accessory, opts, style, fresh, layerIds);
          drafts.push({ top, bottom, layers, layerIds, layerKey, accessory, raw, score: 0 });
        }
      }
    }
  }

  const pool: VersatilityPool = { itemCounts: new Map(), maxByRole: {} };
  for (const draft of drafts) {
    addToPool(pool, draft.top, "top");
    addToPool(pool, draft.bottom, "bottom");
    for (const layer of draft.layers) addToPool(pool, layer, "layer");
    if (draft.accessory) addToPool(pool, draft.accessory, "accessory");
  }
  for (const draft of drafts) {
    const versatilityBonus = versatilityBonusForSelection(
      pool,
      draft.top,
      draft.bottom,
      draft.layers,
      draft.accessory,
    );
    const base = Math.round(draft.raw * 0.72);
    draft.score = Math.max(0, Math.min(99, base + versatilityBonus));
  }

  drafts.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const topCmp = compareIds(a.top.id, b.top.id);
    if (topCmp !== 0) return topCmp;
    const bottomCmp = compareIds(a.bottom.id, b.bottom.id);
    if (bottomCmp !== 0) return bottomCmp;
    const layerCmp = compareIds(a.layerKey, b.layerKey);
    if (layerCmp !== 0) return layerCmp;
    return compareIds(a.accessory?.id ?? "none", b.accessory?.id ?? "none");
  });

  const result: Outfit[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < drafts.length && result.length < limit; i++) {
    const draft = drafts[i];
    const key = `${draft.top.id}|${draft.bottom.id}|${draft.layerKey}|${draft.accessory?.id ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const palette: string[] = [];
    const addColor = (item: Item | undefined) => {
      if (item && !palette.includes(item.colorHex)) palette.push(item.colorHex);
    };
    addColor(draft.top);
    addColor(draft.bottom);
    for (const layer of draft.layers) addColor(layer);
    addColor(draft.accessory);
    result.push({
      id: `${slot}-${dayType}-${draft.top.id}-${draft.bottom.id}-${draft.layerKey}-${draft.accessory?.id ?? "none"}`,
      slot,
      topId: draft.top.id,
      bottomId: draft.bottom.id,
      layerId: draft.layerIds[draft.layerIds.length - 1],
      layerIds: draft.layerIds.length > 0 ? [...draft.layerIds] : undefined,
      accessoryId: draft.accessory?.id,
      dayType,
      weather,
      score: draft.score,
      reasons: [],
      palette,
    });
  }
  return result;
}

export function outfitItemIds(outfit: Outfit): string[] {
  return [outfit.topId, outfit.bottomId, ...outfitLayerIds(outfit), outfit.accessoryId].filter(
    (x): x is string => Boolean(x),
  );
}

export function outfitItems(outfit: Outfit, items: Item[]): Item[] {
  return [outfit.topId, outfit.bottomId, ...outfitLayerIds(outfit), outfit.accessoryId]
    .map((id) => itemById(items, id))
    .filter((x): x is Item => Boolean(x));
}

export function outfitIsValid(
  outfit: Outfit,
  items: Item[],
  laundry: string[],
  rules: RuleSet = DEFAULT_RULES,
): boolean {
  const top = itemById(items, outfit.topId);
  const bottom = itemById(items, outfit.bottomId);
  if (!top || !bottom) return false;
  const layerIds = outfitLayerIds(outfit);
  const layers = layerIds.map((id) => itemById(items, id));
  if (layers.some((layer) => !layer)) return false;
  const accessory = itemById(items, outfit.accessoryId);
  if (outfit.accessoryId && !accessory) return false;
  const ids = outfitItemIds(outfit);
  if (new Set(ids).size !== ids.length) return false;
  if (!ids.every((id) => !laundry.includes(id))) return false;
  if (outfit.custom) {
    if (top.category !== "top" || bottom.category !== "bottom") return false;
    if (layers.some((layer) => !layer || !isLayerEligible(layer))) return false;
    if (layerSanityError(top, layers as Item[], rules) !== null) return false;
    if (accessory && accessory.category !== "accessory") return false;
    return true;
  }
  return isCompatible(
    top,
    bottom,
    layers as Item[],
    accessory,
    outfit.slot,
    outfit.dayType,
    outfit.weather,
    rules,
  );
}

export function outfitMissingItems(outfit: Outfit, items: Item[], laundry: string[]): string[] {
  return outfitItemIds(outfit).filter((id) => !itemById(items, id) || laundry.includes(id));
}

export function outfitTitle(outfit: Outfit, items: Item[], includeExtras = true): string {
  const top = itemById(items, outfit.topId);
  const bottom = itemById(items, outfit.bottomId);
  const layers = outfitLayerIds(outfit).map((id) => itemById(items, id));
  const accessory = itemById(items, outfit.accessoryId);
  const parts = [top, bottom, ...(includeExtras ? layers : []), includeExtras ? accessory : undefined]
    .filter((x): x is Item => Boolean(x))
    .map((item) => itemLabel(item));
  return parts.join(" + ");
}

export function outfitShortTitle(outfit: Outfit, items: Item[]): string {
  return outfitTitle(outfit, items, false);
}

function describeColorReason(top: Item, bottom: Item, layers: Item[] = [], accessory?: Item): string {
  const topNeutral = NEUTRALS.has(top.color);
  const denimNeutral = isDenimBottom(bottom);
  const bottomNeutral = NEUTRALS.has(bottom.color) || denimNeutral;
  const topLabel = COLOR_META[top.color].label.toLowerCase();
  const bottomLabel = COLOR_META[bottom.color].label.toLowerCase();
  const accent = accentPiece(layers, accessory);
  const accentRole = accessory ? "tie" : "layer";
  const accentLabel = accent ? COLOR_META[accent.color].label.toLowerCase() : "";
  const accentNeutral = accent ? NEUTRALS.has(accent.color) : false;
  const accentEchoes = accent
    ? accent.color === top.color || accent.color === bottom.color || accentNeutral
    : false;
  const accentIsThird =
    Boolean(accent) && !accentNeutral && accent!.color !== top.color && accent!.color !== bottom.color;

  if (denimNeutral && !topNeutral) {
    const base = `Denim acts as the neutral base, so the ${topLabel} top reads as a deliberate accent.`;
    if (accent && accent !== top) {
      if (accentEchoes) {
        return `${base} The ${accentLabel} ${accentRole} echoes it so the look feels intentional.`;
      }
      if (accentIsThird) {
        return `${base} The ${accentLabel} ${accentRole} is the 10% accent.`;
      }
    }
    return base;
  }
  if (denimNeutral && topNeutral) {
    if (accent && accentIsThird) {
      return `Denim acts as the neutral base with the ${topLabel} top, and the ${accentLabel} ${accentRole} is the 10% accent.`;
    }
    return `Denim acts as the neutral base, keeping the ${topLabel} top clean and easy.`;
  }

  if (topNeutral && bottomNeutral) {
    if (top.color === bottom.color) {
      return `Tonal ${topLabel} keeps the base clean; texture and fit carry the interest.`;
    }
    if (accent && accentIsThird) {
      return `${COLOR_META[bottom.color].label} is the anchor; ${topLabel} stays neutral, with the ${accentLabel} ${accentRole} as the 10% accent.`;
    }
    return `The ${topLabel} + ${bottomLabel} pairing is a classic neutral base — clean and deliberate.`;
  }

  if (topNeutral !== bottomNeutral) {
    const neutral = topNeutral ? top : bottom;
    const lead = topNeutral ? bottom : top;
    const neutralLabel = COLOR_META[neutral.color].label.toLowerCase();
    const leadLabel = COLOR_META[lead.color].label.toLowerCase();
    const leadRole = lead === top ? "top" : "bottom";
    let base = `The ${neutralLabel} base lets the ${leadLabel} ${leadRole} lead; it's a controlled accent, not a random clash.`;
    if (accent && accent !== lead) {
      if (accentEchoes) {
        base += ` The ${accentLabel} ${accentRole} echoes it so the outfit feels intentional.`;
      } else if (accentIsThird) {
        base += ` The ${accentLabel} ${accentRole} is the 10% accent.`;
      }
    }
    return base;
  }

  const score = colorPairScore(top, bottom);
  if (top.color === bottom.color) {
    return `Tonal ${topLabel} on ${bottomLabel} keeps the colour story tight; the rest stays plain.`;
  }
  if (score >= 20) {
    let base: string;
    if (saturationMatchScore(top, bottom) >= 2) {
      const topHsl = hexToHsl(top.colorHex);
      const bottomHsl = hexToHsl(bottom.colorHex);
      const muted = topHsl.s <= 60 && bottomHsl.s <= 60;
      base = `${muted ? `The muted ${topLabel} and ${bottomLabel}` : `The ${topLabel} and ${bottomLabel}`} sit in the same saturation family, so the pairing feels calm rather than loud.`;
    } else {
      base = `The ${topLabel} + ${bottomLabel} pairing works because they sit in the same colour family; the rest of the outfit stays plain.`;
    }
    if (accent && accent !== top && accent !== bottom && accentEchoes) {
      base += ` The ${accentLabel} ${accentRole} echoes it so the outfit feels intentional.`;
    }
    return base;
  }
  return `The ${topLabel} + ${bottomLabel} pairing is bold; keep the rest of the outfit plain so it doesn't fight.`;
}

function describeStyleReason(top: Item, bottom: Item, layers: Item[], slot: OutfitSlot): string {
  const t = top.subcategory;
  const b = bottom.subcategory;
  const fabric = FABRIC_LABELS[top.fabric].toLowerCase();
  const fit = FIT_LABELS[bottom.fit].toLowerCase();

  let base: string;
  if (t === "shirt" && b === "trousers") {
    base = `The ${fabric} shirt sits cleanly over the ${fit} trousers; the structure matches.`;
  } else if (t === "shirt" && b === "jeans") {
    base = `The ${fabric} shirt open over ${fit} jeans is an easy smart-casual pairing.`;
  } else if (t === "polo" && b === "trousers") {
    base = `The polo collar keeps it neat without a tie, and the ${fabric} top works with the ${fit} trousers.`;
  } else if (t === "polo" && b === "jeans") {
    base = `The polo with ${fit} jeans is a clean smart-casual pairing.`;
  } else if (t === "polo" && b === "shorts") {
    base = "The polo works with chino shorts for a neat warm-weather look.";
  } else if (t === "jumper" && b === "trousers") {
    base = `The ${fabric} adds texture against the smooth ${fit} trousers; the proportions work.`;
  } else if (t === "jumper" && b === "jeans") {
    base = `The ${fabric} jumper with ${fit} jeans is a relaxed smart-casual pairing.`;
  } else if (t === "jumper" && b === "shorts") {
    base = "The lightweight jumper with shorts is a relaxed warm-weather pairing.";
  } else if (t === "sweatshirt" && ["jeans", "joggers"].includes(b)) {
    base = `The ${fabric} sweatshirt and ${fit} ${b === "jeans" ? "jeans" : "joggers"} share the same relaxed weight — no clash of dressiness.`;
  } else if (t === "sweatshirt" && b === "shorts") {
    base = "The sweatshirt and shorts share the same casual weight.";
  } else if (t === "tshirt" && ["jeans", "joggers"].includes(b)) {
    base = `A clean ${fabric} tee with ${fit} ${b === "jeans" ? "jeans" : "joggers"} is an easy, well-proportioned casual pairing.`;
  } else if (t === "tshirt" && b === "shorts") {
    base = "Tee and shorts are the right casual weight; no formal shirt in sight.";
  } else if (t === "longsleeve" && ["jeans", "joggers"].includes(b)) {
    base = `The ${fabric} long-sleeve sits naturally with the ${fit} ${b === "jeans" ? "jeans" : "joggers"}.`;
  } else if (t === "longsleeve" && b === "shorts") {
    base = "A long-sleeve tee with shorts is a relaxed mild-weather pairing.";
  } else {
    base = `The ${fabric} top and ${fit} bottom are cut for the same kind of day.`;
  }

  if (layers.length === 0) return base;
  if (layers.length > 1) {
    const inner = layers[0];
    const outer = layers[layers.length - 1];
    const stack = layers.map((layer) => layer.shortName.toLowerCase()).join(" over ");
    return `${base} The ${stack} stack works: ${inner.shortName.toLowerCase()} sits under ${outer.shortName.toLowerCase()} without fighting the ${top.shortName.toLowerCase()}.`;
  }
  const layer = layers[0];
  if (layer.subcategory === "jacket") {
    return `${base} The ${layer.shortName.toLowerCase()} is cut to sit over a shirt or knit, so the layers make sense.`;
  }
  if (layer.subcategory === "puffer") {
    return `${base} The plain puffer adds warmth without changing the outfit's style.`;
  }
  if (layer.subcategory === "hoodie") {
    return `${base} The hoodie's casual volume matches the relaxed bottoms.`;
  }
  if (layer.subcategory === "trackjacket") {
    return `${base} The track jacket's sporty line works with casual bottoms.`;
  }
  if (layer.subcategory === "sweatshirt") {
    return `${base} The ${layer.shortName.toLowerCase()} adds a relaxed fleece layer over the top.`;
  }
  if (layer.subcategory === "jumper") {
    return `${base} The ${layer.shortName.toLowerCase()} adds knit texture over the shirt.`;
  }
  return base;
}

export function buildReasons(
  outfit: Outfit,
  items: Item[],
  worn: Record<string, WearRecord>,
  todayIso: string,
  rules: RuleSet = DEFAULT_RULES,
): string[] {
  const top = itemById(items, outfit.topId);
  const bottom = itemById(items, outfit.bottomId);
  const layers = outfitLayerIds(outfit)
    .map((id) => itemById(items, id))
    .filter((x): x is Item => Boolean(x));
  const accessory = itemById(items, outfit.accessoryId);
  if (!top || !bottom) return [];

  const reasons: string[] = [];
  if (outfit.custom) {
    reasons.push("Manually picked look — scored with the same colour, style and weather engine.");
  }
  if (outfit.slot === "home") {
    reasons.push("Home pick: comfort-first pieces from your home pool.");
  } else if (outfit.slot === "out") {
    reasons.push("Out pick: relaxed pieces from your out pool, styled for heading out.");
  } else if (rules.dressPack === "uniform") {
    if (outfit.dayType === "formal" && rules.formalDayRules) {
      reasons.push(
        rules.tiesOnFormalDays
          ? "Matches the formal dress code: formal trousers, a collared shirt and a tie."
          : "Matches the formal dress code: formal trousers and a collared shirt.",
      );
    } else if (accessory) {
      reasons.push("Smart-casual tie look: plain shirt, formal trousers and no layer.");
    } else {
      reasons.push("Fits the smart-casual dress code: smart trousers with a collared shirt or smart jumper.");
    }
  } else if (rules.dressPack === "smart") {
    reasons.push("Smart-casual pick: a collared shirt or jumper with smart trousers or dark denim.");
  } else {
    reasons.push("Dress-code rules are relaxed — any clean pieces can go in this slot.");
  }
  const inner = outfitInner(outfit);
  if (inner === "thermal") {
    reasons.push("Thermal base layer adds warmth without extra visible bulk.");
  } else if (inner === "vest") {
    reasons.push("Vest inner layer adds warmth without extra visible bulk.");
  }

  const neglectedPieces = [top, bottom, ...layers, accessory]
    .filter((x): x is Item => Boolean(x))
    .filter(isNeglected);
  if (neglectedPieces.length > 0) {
    const names = neglectedPieces.map((x) => x.shortName.toLowerCase()).join(" and ");
    reasons.push(
      `${names} ${neglectedPieces.length === 1 ? "is a less-worn piece that earns" : "are less-worn pieces that earn"} a place here on colour, style and weather.`,
    );
  }

  reasons.push(describeColorReason(top, bottom, layers, accessory));
  reasons.push(describeStyleReason(top, bottom, layers, outfit.slot));

  const topPatterned = PATTERNED.has(top.pattern);
  const bottomPatterned = PATTERNED.has(bottom.pattern);
  if (topPatterned && !bottomPatterned) {
    reasons.push(`The patterned ${top.shortName.toLowerCase()} is the statement; plain ${bottom.shortName.toLowerCase()} keeps it grounded.`);
  } else if (bottomPatterned && !topPatterned) {
    reasons.push(`The patterned ${bottom.shortName.toLowerCase()} is balanced by a plain top.`);
  }

  if (layers.length === 1) {
    const layer = layers[0];
    if (outfit.weather === "cold") {
      reasons.push(`The ${layer.shortName.toLowerCase()} adds winter warmth without breaking the outfit's style.`);
    } else if (outfit.weather === "mild") {
      reasons.push(`The ${layer.shortName.toLowerCase()} is an easy layer for a mild day.`);
    }
  } else if (layers.length > 1) {
    const names = layers.map((layer) => layer.shortName.toLowerCase());
    if (outfit.weather === "cold") {
      reasons.push(`Layered for the cold: ${names.join(" over ")} over the ${top.shortName.toLowerCase()} — warm without bulk.`);
    } else if (outfit.weather === "mild") {
      reasons.push(`The ${names.join(" + ")} stack is an easy add for a mild day.`);
    } else {
      reasons.push(`The ${names.join(" + ")} stack is a warm-weather extra — keep it light.`);
    }
  }

  if (accessory) {
    if (accessory.pattern === "texture" || accessory.pattern === "plain") {
      reasons.push(
        outfit.slot === "dress" && outfit.dayType === "smart"
          ? `The plain ${accessory.shortName.toLowerCase()} keeps the semi-casual look sharp — no layer needed.`
          : `The ${accessory.shortName.toLowerCase()} is the versatile choice — quiet texture against the ${top.shortName.toLowerCase()}.`,
      );
    } else if (accessory.pattern === "stripe") {
      reasons.push(`The ${accessory.shortName.toLowerCase()} adds a controlled stripe accent against the plain ${top.shortName.toLowerCase()}.`);
    } else {
      reasons.push(`The ${accessory.shortName.toLowerCase()} finishes the formal look.`);
    }
  }

  const topFresh = itemFreshness(top, worn, todayIso);
  const bottomFresh = itemFreshness(bottom, worn, todayIso);
  if (topFresh >= 18 && bottomFresh >= 18) {
    reasons.push("Both pieces are fresh in your rotation — zero recent wears logged.");
  } else if (topFresh >= 15) {
    reasons.push(`The ${top.shortName.toLowerCase()} hasn't been worn recently, so it freshens the rotation.`);
  } else if (bottomFresh >= 15) {
    reasons.push(`The ${bottom.shortName.toLowerCase()} hasn't been worn recently, so it freshens the rotation.`);
  } else {
    reasons.push("Both pieces are clean and ready to wear.");
  }

  return reasons.slice(0, 6);
}

export function withReasons(
  outfit: Outfit,
  items: Item[],
  worn: Record<string, WearRecord>,
  todayIso: string,
  rules: RuleSet = DEFAULT_RULES,
): Outfit {
  return {
    ...outfit,
    reasons: buildReasons(outfit, items, worn, todayIso, rules),
    checks: outfit.checks ?? outfitChecks(outfit, items, worn, todayIso, {}, undefined, rules),
  };
}

function clampCheck(value: number): number {
  return Math.max(1, Math.min(5, Math.round(value)));
}

/** The inner layer worn under the top: `inner` wins, with legacy `thermal` as fallback. */
export function outfitInner(outfit: Outfit): InnerLayer | undefined {
  return outfit.inner ?? (outfit.thermal ? "thermal" : undefined);
}

/**
 * The five-check scorecard: Colour, Style, Weather, Freshness, Layers — each
 * 1–5, computed from the same scoring terms the engine ranks with. Shown in
 * the look card's "Why this works" panel so the pick is auditable.
 */
export function outfitChecks(
  outfit: Outfit,
  items: Item[],
  worn: Record<string, WearRecord> = {},
  todayIso = "2026-01-01",
  rotation: Record<string, number> = {},
  rotationPartners?: Record<string, RotationPartners>,
  rules: RuleSet = DEFAULT_RULES,
): OutfitCheck[] {
  const top = itemById(items, outfit.topId);
  const bottom = itemById(items, outfit.bottomId);
  if (!top || !bottom) return [];
  const layerIds = outfitLayerIds(outfit);
  const layers = layerIds.map((id) => itemById(items, id)).filter((x): x is Item => Boolean(x));
  const accessory = outfit.accessoryId ? itemById(items, outfit.accessoryId) : undefined;
  const weather = outfit.weather;
  const inner = outfitInner(outfit);

  // Colour: curated pair + colour theory + pattern balance (max 47).
  const colourRaw =
    colorPairScore(top, bottom) + colorTheoryScore(top, bottom, layers, accessory) + patternScore(top, bottom);
  const colour = clampCheck(1 + (colourRaw / 47) * 4);

  // Style: silhouette/fabric affinity + slot fit (max 28).
  const styleRaw = styleAffinity(top, bottom, layers, outfit.slot) + slotBonus(top, bottom, layers, outfit.slot);
  const style = clampCheck(1 + (styleRaw / 28) * 4);

  // Weather: warmth fit + layer fit + accessory fit, normalised by weather mode
  // (only dress-code looks can carry a tie, so the accessory term is dress-only).
  const weatherMax =
    (weather === "cold" ? 31 : weather === "mild" ? 17 : 19) +
    (weather === "warm" ? 0 : 18) +
    (outfit.slot === "dress" ? 12 : 0);
  const weatherRaw =
    weatherScore(top, bottom, layers, weather, inner) +
    layerScore(layers, top, bottom, weather) +
    accessoryScore(accessory, top, bottom, weather);
  const weatherCheck = clampCheck(1 + (Math.max(0, weatherRaw) / weatherMax) * 4);

  // Freshness: how recently worn + re-wear bonus − rotation penalty (max 24).
  const fresh = freshnessMap(items, worn, todayIso);
  const topFresh = fresh.get(top.id) ?? 20;
  const bottomFresh = fresh.get(bottom.id) ?? 20;
  let rotationPenalty =
    (rotation[top.id] ?? 0) * ROTATION_PENALTY.top + (rotation[bottom.id] ?? 0) * ROTATION_PENALTY.bottom;
  for (const id of layerIds) rotationPenalty += (rotation[id] ?? 0) * ROTATION_PENALTY.layer;
  if (accessory) rotationPenalty += (rotation[accessory.id] ?? 0) * ROTATION_PENALTY.accessory;
  const freshnessRaw =
    topFresh * 0.7 +
    Math.max(8, bottomFresh) * 0.3 +
    bottomRewearBonus(bottom, top, layerIds, rotation, rotationPartners) -
    rotationPenalty;
  const freshness = clampCheck(1 + (freshnessRaw / 24) * 4);

  // Layers: harmony + weather fit, or thermal / no-layer suitability.
  let layerCheck: number;
  if (layers.length === 0) {
    layerCheck = inner ? (weather === "warm" ? 3 : 4) : weather === "warm" ? 5 : weather === "mild" ? 4 : 2;
  } else {
    const ls = layerScore(layers, top, bottom, weather);
    if (weather === "warm") {
      layerCheck = 1;
    } else if (weather === "mild") {
      const harmony = Math.min(8, Math.max(0, ls - (1 + (layers.length - 1))));
      layerCheck = clampCheck(3 + (harmony / 8) * 2);
    } else {
      const layerMax = layers.length === 1 ? 14 : layers.length === 2 ? 16 : 18;
      layerCheck = clampCheck(1 + (Math.min(layerMax, ls) / layerMax) * 4);
    }
    if (inner) layerCheck = Math.min(5, layerCheck + 1);
  }

  return [
    { key: "colour", label: "Colour", score: colour },
    { key: "style", label: "Style", score: style },
    { key: "weather", label: "Weather", score: weatherCheck },
    { key: "freshness", label: "Freshness", score: freshness },
    { key: "layers", label: "Layers", score: layerCheck },
  ];
}

export function planWeek(opts: {
  items: Item[];
  laundry: string[];
  weather: WeatherMode;
  weatherForDate?: (isoDate: string) => WeatherMode;
  worn: Record<string, WearRecord>;
  todayIso: string;
  days: DayInfo[];
  seed?: number;
  maxLayers?: number;
  learning?: LearningProfile;
  rules?: RuleSet;
}): { plan: Plan; missing: Array<{ dayKey: DayKey; slot: OutfitSlot }> } {
  const { items, laundry, weather, weatherForDate, worn, todayIso, days, seed = 0, maxLayers, learning } = opts;
  const rules = opts.rules ?? DEFAULT_RULES;
  const plan: Plan = {};
  const rotation: Record<string, number> = {};
  const rotationPartners: Record<string, RotationPartners> = {};
  const usedOutfits = new Set<string>();
  const missing: Array<{ dayKey: DayKey; slot: OutfitSlot }> = [];
  const outfitKey = (outfit: Outfit) =>
    `${outfit.topId}|${outfit.bottomId}|${outfitLayerIds(outfit).join("+")}|${outfit.accessoryId ?? ""}`;

  days.forEach((day, index) => {
    const slots = getSlotsForDay(day.type);
    const dayPlan: DayPlan = {};
    slots.forEach((slot, slotIndex) => {
      const dayType: DayType = slot === "dress" ? day.type : "weekend";
      const candidates = generateOutfits({
        items,
        laundry,
        slot,
        dayType,
        weather: weatherForDate?.(day.isoDate) ?? weather,
        worn,
        todayIso,
        seed: seed + index * 11 + slotIndex * 5,
        rotation,
        rotationPartners,
        limit: 24,
        maxLayers,
        learning,
        rules,
      });
      const pick = candidates.find((candidate) => !usedOutfits.has(outfitKey(candidate))) ?? candidates[0];
      if (!pick) {
        missing.push({ dayKey: day.key, slot });
        return;
      }
      dayPlan[slot] = pick;
      usedOutfits.add(outfitKey(pick));
      for (const id of outfitItemIds(pick)) {
        rotation[id] = (rotation[id] ?? 0) + 1;
      }
      const bottom = itemById(items, pick.bottomId);
      if (bottom) {
        const partners = rotationPartners[bottom.id] ?? { tops: [], layers: [] };
        if (!partners.tops.includes(pick.topId)) partners.tops.push(pick.topId);
        for (const layerId of outfitLayerIds(pick)) {
          if (!partners.layers.includes(layerId)) partners.layers.push(layerId);
        }
        rotationPartners[bottom.id] = partners;
      }
    });
    if (Object.keys(dayPlan).length > 0) plan[day.key] = dayPlan;
  });

  return { plan, missing };
}

export type Bottleneck = {
  id: string;
  title: string;
  detail: string;
  severity: "high" | "medium" | "good";
  itemIds?: string[];
};

export type ActionItem = {
  id: string;
  title: string;
  detail: string;
  ctaLabel?: string;
  ctaAction?: "open-laundry" | "filter-casual" | "filter-dress" | "add-item" | "go-today" | "open-settings";
};

export type NeglectedInsight = {
  item: Item;
  combos: number;
  suggestion: string;
};

export type ReviewInsight = {
  item: Item;
  note: string;
};

export type ConditionCheck = {
  item: Item;
  condition: string;
  note: string;
};

export type Insights = {
  total: number;
  clean: number;
  inLaundry: number;
  uniformSafe: number;
  dressCore: number;
  smartCore: number;
  casualPool: number;
  physicalPieces: number;
  everydayCount: number;
  occasionalCount: number;
  dressPack: "uniform" | "smart" | null;
  activePacks: string[];
  counts: {
    formalTrousers: number;
    smartTrousers: number;
    dressTrousers: number;
    collaredShirts: number;
    ties: number;
    smartTops: number;
    smartLayers: number;
    formalLayers: number;
    smartCasualTops: number;
    smartCasualBottoms: number;
    smartCasualLayers: number;
    homeTops: number;
    homeBottoms: number;
    homeLayers: number;
    outTops: number;
    outBottoms: number;
    outLayers: number;
    casualBottoms: number;
    casualTops: number;
    casualLayers: number;
  };
  cleanCounts: Insights["counts"];
  combos: {
    formalCore: number;
    formalWithLayers: number;
    smartCore: number;
    smartWithLayers: number;
    semiCasual: number;
    dress: number;
    smartCasual: number;
    home: number;
    out: number;
  };
  bottlenecks: Bottleneck[];
  actions: ActionItem[];
  mostVersatile: Array<{ item: Item; combos: number }>;
  colorCounts: Array<{ color: ColorFamily; label: string; hex: string; count: number }>;
  gaps: string[];
  neglected: NeglectedInsight[];
  reviewItems: ReviewInsight[];
  tieRules: string[];
  conditionChecks: ConditionCheck[];
};

function countBy(items: Item[], predicate: (item: Item) => boolean): number {
  return items.filter(predicate).length;
}

export function allValidOutfits(
  items: Item[],
  laundry: string[],
  weather: WeatherMode,
  rules: RuleSet = DEFAULT_RULES,
): Outfit[] {
  const base = { items, laundry, weather, worn: {}, todayIso: "2026-01-01", seed: 0, limit: 50000, rules };
  const out = [
    ...generateOutfits({ ...base, slot: "home", dayType: "weekend" }),
    ...generateOutfits({ ...base, slot: "out", dayType: "weekend" }),
  ];
  if (rules.dressPack === "uniform") {
    out.push(...generateOutfits({ ...base, slot: "dress", dayType: "formal" }));
    out.push(...generateOutfits({ ...base, slot: "dress", dayType: "smart" }));
  } else if (rules.dressPack === "smart") {
    out.push(...generateOutfits({ ...base, slot: "dress", dayType: "smart" }));
  }
  return out;
}

export function comboCountForItem(
  item: Item,
  items: Item[],
  laundry: string[],
  weather: WeatherMode = "mild",
  rules: RuleSet = DEFAULT_RULES,
): number {
  return allValidOutfits(items, laundry, weather, rules).filter((outfit) => outfitItemIds(outfit).includes(item.id)).length;
}

export type ScoreOutfitOptions = {
  items: Item[];
  slot: OutfitSlot;
  dayType: DayType;
  weather: WeatherMode;
  topId: string;
  bottomId: string;
  layerIds?: string[];
  layerId?: string;
  accessoryId?: string;
  laundry?: string[];
  worn?: Record<string, WearRecord>;
  todayIso?: string;
  seed?: number;
  rotation?: Record<string, number>;
  rotationPartners?: Record<string, RotationPartners>;
  learning?: LearningProfile;
  custom?: boolean;
  includeReasons?: boolean;
  maxLayers?: number;
  thermal?: boolean;
  inner?: InnerLayer;
  rules?: RuleSet;
};

/**
 * Scores any top/bottom/layer/accessory selection with the same engine as
 * generateOutfits (including learning). Does not require the selection to pass
 * the hard compatibility rules, so manual picks can be scored and explained.
 */
export function scoreOutfit(opts: ScoreOutfitOptions): Outfit | null {
  const {
    items,
    slot,
    dayType,
    weather,
    topId,
    bottomId,
    accessoryId,
    learning,
    custom = false,
    includeReasons = true,
    thermal = false,
  } = opts;
  const rules = opts.rules ?? DEFAULT_RULES;
  const innerLayer: InnerLayer | undefined = opts.inner ?? (thermal ? "thermal" : undefined);
  const top = itemById(items, topId);
  const bottom = itemById(items, bottomId);
  if (!top || !bottom) return null;
  const rawLayerIds =
    opts.layerIds && opts.layerIds.length > 0 ? opts.layerIds : opts.layerId ? [opts.layerId] : [];
  const layerItems: Item[] = [];
  for (const id of rawLayerIds) {
    const item = itemById(items, id);
    if (!item) return null;
    layerItems.push(item);
  }
  const accessory = accessoryId ? itemById(items, accessoryId) : undefined;
  if (accessoryId && !accessory) return null;

  const layers = orderLayers(layerItems);
  const layerIds = layers.map((layer) => layer.id);
  const worn = opts.worn ?? {};
  const todayIso = opts.todayIso ?? "2026-01-01";
  const laundry = opts.laundry ?? [];
  const pieces = [top, bottom, ...layers, ...(accessory ? [accessory] : [])];
  const palette = Array.from(new Set(pieces.map((item) => item.colorHex)));
  const layerKey = layerIds.length > 0 ? layerIds.join("+") : "none";
  const outfit: Outfit = {
    id: `${custom ? "custom-" : ""}${slot}-${dayType}-${top.id}-${bottom.id}-${layerKey}-${accessory?.id ?? "none"}`,
    slot,
    topId: top.id,
    bottomId: bottom.id,
    layerId: layerIds[layerIds.length - 1],
    layerIds: layerIds.length > 0 ? layerIds : undefined,
    accessoryId: accessory?.id,
    dayType,
    weather,
    score: 0,
    reasons: [],
    palette,
    custom: custom || undefined,
    inner: innerLayer,
    thermal: innerLayer === "thermal" || undefined,
  };

  const raw = rawOutfitScore(
    top,
    bottom,
    layers,
    accessory,
    {
      items,
      laundry,
      slot,
      dayType,
      weather,
      worn,
      todayIso,
      seed: opts.seed ?? 0,
      rotation: opts.rotation ?? {},
      rotationPartners: opts.rotationPartners,
      learning,
      rules,
    },
    undefined,
    freshnessMap(items, worn, todayIso),
    layerIds,
    innerLayer,
  );
  const pool = computeVersatilityPool(
    items,
    laundry,
    slot,
    dayType,
    weather,
    rules,
    opts.maxLayers ?? MAX_LAYERS_DEFAULT,
  );
  const versatilityBonus = versatilityBonusForSelection(pool, top, bottom, layers, accessory);
  const base = Math.round(raw * 0.72);
  outfit.score = Math.max(0, Math.min(99, base + versatilityBonus));
  if (includeReasons) outfit.reasons = buildReasons(outfit, items, worn, todayIso, rules);
  outfit.checks = outfitChecks(outfit, items, worn, todayIso, opts.rotation ?? {}, opts.rotationPartners, rules);
  return outfit;
}

export type BuildCustomOutfitOptions = {
  items: Item[];
  laundry?: string[];
  slot: OutfitSlot;
  dayType: DayType;
  weather: WeatherMode;
  topId?: string;
  bottomId?: string;
  layerIds?: string[];
  layerId?: string;
  accessoryId?: string;
  learning?: LearningProfile;
  todayIso?: string;
  worn?: Record<string, WearRecord>;
  seed?: number;
  rotation?: Record<string, number>;
  rotationPartners?: Record<string, RotationPartners>;
  thermal?: boolean;
  inner?: InnerLayer;
  rules?: RuleSet;
};

export type CustomOutfitResult = {
  outfit: Outfit | null;
  warnings: string[];
  errors: string[];
};

/**
 * Builds and scores a manually picked outfit. Hard errors cover missing or
 * invalid top/bottom, duplicate items, invalid layer/accessory references,
 * laundry items, more than 2 visible layers and layer-sanity violations.
 * Style and dress-code mismatches come back as warnings so the UI can let the
 * user decide.
 */
export function buildCustomOutfit(opts: BuildCustomOutfitOptions): CustomOutfitResult {
  const { items, slot, dayType, weather, topId, bottomId, accessoryId, learning, thermal = false } = opts;
  const rules = opts.rules ?? DEFAULT_RULES;
  const innerLayer: InnerLayer | undefined = opts.inner ?? (thermal ? "thermal" : undefined);
  const laundry = opts.laundry ?? [];
  const worn = opts.worn ?? {};
  const todayIso = opts.todayIso ?? "2026-01-01";
  const errors: string[] = [];
  const warnings: string[] = [];

  const top = topId ? itemById(items, topId) : undefined;
  const bottom = bottomId ? itemById(items, bottomId) : undefined;
  if (!topId) errors.push("Pick a top.");
  else if (!top) errors.push(`Top item ${topId} was not found.`);
  else if (top.category !== "top") errors.push(`${itemLabel(top)} is not a top.`);
  if (!bottomId) errors.push("Pick a bottom.");
  else if (!bottom) errors.push(`Bottom item ${bottomId} was not found.`);
  else if (bottom.category !== "bottom") errors.push(`${itemLabel(bottom)} is not a bottom.`);

  const rawLayerIds =
    opts.layerIds && opts.layerIds.length > 0 ? opts.layerIds : opts.layerId ? [opts.layerId] : [];
  const layerItems: Item[] = [];
  for (const id of rawLayerIds) {
    const item = itemById(items, id);
    if (!item) errors.push(`Layer item ${id} was not found.`);
    else if (!isLayerEligible(item)) errors.push(`${itemLabel(item)} cannot be worn as a layer.`);
    else layerItems.push(item);
  }
  if (rawLayerIds.length > MAX_LAYERS_MANUAL) {
    errors.push(`Use at most ${MAX_LAYERS_MANUAL} layers.`);
  }
  const orderedLayers = orderLayers(layerItems);
  if (top && layerItems.length > 0) {
    for (const issue of layerSelectionIssues(top, orderedLayers, rules)) errors.push(issue);
  }

  const accessory = accessoryId ? itemById(items, accessoryId) : undefined;
  if (accessoryId && !accessory) errors.push(`Accessory item ${accessoryId} was not found.`);
  else if (accessory && accessory.category !== "accessory") {
    errors.push(`${itemLabel(accessory)} is not an accessory.`);
  }

  const selectedIds = [
    ...(topId ? [topId] : []),
    ...(bottomId ? [bottomId] : []),
    ...rawLayerIds,
    ...(accessoryId ? [accessoryId] : []),
  ];
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of selectedIds) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  for (const id of duplicates) {
    const item = itemById(items, id);
    errors.push(`Duplicate item: ${item ? itemLabel(item) : id} can only be used once.`);
  }
  for (const id of selectedIds) {
    if (laundry.includes(id)) {
      const item = itemById(items, id);
      errors.push(`${item ? itemLabel(item) : id} is in laundry — mark it clean first.`);
    }
  }

  if (errors.length > 0 || !top || !bottom) {
    return { outfit: null, warnings: [], errors };
  }

  const layerIds = orderedLayers.map((layer) => layer.id);
  const originalLayerIds = layerItems.map((layer) => layer.id);
  if (layerIds.join("+") !== originalLayerIds.join("+")) {
    warnings.push(`Layers reordered inner-to-outer: ${orderedLayers.map((layer) => itemLabel(layer)).join(" → ")}.`);
  }

  const t = top.subcategory;
  const b = bottom.subcategory;
  const hasLayer = orderedLayers.length > 0;
  const hasHoodieOrTrack = orderedLayers.some(
    (layer) => layer.subcategory === "hoodie" || layer.subcategory === "trackjacket",
  );
  if (rules.shirtShorts && t === "shirt" && b === "shorts") {
    warnings.push("Shirts and shorts don't mix here — swap the bottom or the top.");
  }
  if (rules.layersOverShorts && hasLayer && b === "shorts") {
    warnings.push("Layers over shorts are unusual — pick trousers, jeans or joggers.");
  }
  if (rules.joggersSmartTops && b === "joggers" && SMART_TOP_SUBCATEGORIES.has(t)) {
    warnings.push(`Joggers with a ${t} is a smart/casual clash.`);
  }
  if (
    rules.hoodieTrousers &&
    hasHoodieOrTrack &&
    (b === "trousers" || SMART_TOP_SUBCATEGORIES.has(t) || Boolean(top.collaredShirt))
  ) {
    warnings.push("A hoodie or track jacket is casual — it clashes with trousers or smart tops.");
  }
  if (rules.coldNoShorts && weather === "cold" && b === "shorts") {
    warnings.push("Shorts are blocked in cold weather by the active rule.");
  }
  if (accessory && accessory.subcategory !== "tie") {
    warnings.push("Accessories here are ties only.");
  }
  if (accessory && rules.tieRules && PATTERNED.has(top.pattern)) {
    warnings.push(`Skip the tie with the ${top.shortName} — the pattern fights it.`);
  }

  if (slot === "dress") {
    if (rules.dressPack === "uniform") {
      if (rules.uniformSafeOnly) {
        if (!isUniformSafe(top)) warnings.push(`${itemLabel(top)} isn't uniform-safe.`);
        if (!isUniformSafe(bottom)) warnings.push(`${itemLabel(bottom)} isn't uniform-safe.`);
        for (const layer of orderedLayers) {
          if (!isUniformSafe(layer)) warnings.push(`${itemLabel(layer)} isn't uniform-safe.`);
        }
        if (accessory && !isUniformSafe(accessory)) warnings.push(`${itemLabel(accessory)} isn't uniform-safe.`);
      }
      if (rules.uniformLayerRules) {
        for (const layer of orderedLayers) {
          if (!isUniformLayer(layer)) warnings.push(`${itemLabel(layer)} isn't a uniform layer.`);
          else if (isMidlayer(layer) && top.subcategory !== "shirt") {
            warnings.push(`${itemLabel(layer)} is a midlayer meant to sit over a collared shirt.`);
          }
        }
      }
      const mode = dressModeFor(dayType, rules);
      if (mode === "formal") {
        if (!isFormalShirt(top)) warnings.push("Formal days use a formal collared shirt.");
        if (!isFormalTrouser(bottom)) warnings.push("Formal days use formal trousers.");
        if (rules.tiesOnFormalDays && !accessory) warnings.push("Formal days need a tie.");
        for (const layer of orderedLayers) {
          if (!isFormalLayer(layer)) warnings.push(`${itemLabel(layer)} isn't a formal layer.`);
        }
      } else if (mode === "smart") {
        if (!isSmartTop(top)) warnings.push("Smart-casual days use a collared shirt or smart jumper.");
        if (!isSmartTrouser(bottom)) warnings.push("Smart-casual days use smart trousers.");
        for (const layer of orderedLayers) {
          if (!isSmartLayer(layer)) warnings.push(`${itemLabel(layer)} isn't a smart-casual layer.`);
        }
        if (accessory && rules.tieRules) {
          const plainShirt = top.pattern === "plain" && Boolean(top.collaredShirt) && isFormalShirt(top);
          if (!isPlainTie(accessory) || !plainShirt || !isFormalTrouser(bottom) || hasLayer) {
            warnings.push("Only a plain tie with a plain shirt, formal trousers and no layer works for smart-casual.");
          }
        }
      }
    } else if (rules.dressPack === "smart") {
      if (rules.smartCasualRules) {
        if (!isSmartCasualTop(top)) warnings.push("Smart-casual days use a collared shirt, polo or jumper.");
        if (!isSmartCasualBottom(bottom)) warnings.push("Smart-casual days use smart trousers or dark denim.");
        for (const layer of orderedLayers) {
          if (!isSmartCasualLayer(layer)) warnings.push(`${itemLabel(layer)} isn't a smart-casual layer.`);
        }
        if (accessory) warnings.push("Ties don't belong in the smart-casual slot.");
      }
    } else {
      warnings.push("No dress-code pack is active — enable School uniform or Smart casual in Rules & settings.");
    }
  } else if (slot === "home") {
    if (!inContext(top, "home")) warnings.push(`${itemLabel(top)} isn't a home piece.`);
    if (!inContext(bottom, "home")) warnings.push(`${itemLabel(bottom)} isn't a home piece.`);
    for (const layer of orderedLayers) {
      if (!inContext(layer, "home")) warnings.push(`${itemLabel(layer)} isn't a home layer.`);
    }
    if (accessory) warnings.push("Ties are for the dress-code slot, not home.");
  } else if (slot === "out") {
    if (!inContext(top, "out")) warnings.push(`${itemLabel(top)} isn't an out piece.`);
    if (!inContext(bottom, "out")) warnings.push(`${itemLabel(bottom)} isn't an out piece.`);
    for (const layer of orderedLayers) {
      if (!inContext(layer, "out")) warnings.push(`${itemLabel(layer)} isn't an out layer.`);
    }
    if (accessory && rules.noTieCasual) warnings.push("Ties are for the dress-code slot, not out.");
  }

  if (weather === "warm" && hasLayer) warnings.push("Layers are unusual in warm weather.");
  if (weather === "cold" && b === "shorts") warnings.push("Shorts are a cold-weather stretch.");
  if (innerLayer === "thermal" && weather === "warm") warnings.push("A thermal is too hot for warm weather.");
  if (innerLayer === "vest" && weather === "warm") warnings.push("A vest is too hot for warm weather.");
  if (innerLayer === "thermal" && orderedLayers.length >= 2) warnings.push("Thermal plus two layers may be too warm.");
  if (innerLayer === "vest" && orderedLayers.length >= 2) warnings.push("Vest plus two layers may be too warm.");

  const outfit = scoreOutfit({
    items,
    laundry,
    slot,
    dayType,
    weather,
    topId: top.id,
    bottomId: bottom.id,
    layerIds,
    accessoryId: accessory?.id,
    learning,
    todayIso,
    worn,
    seed: opts.seed,
    rotation: opts.rotation,
    rotationPartners: opts.rotationPartners,
    custom: true,
    inner: innerLayer,
    rules,
  });
  if (!outfit) {
    return { outfit: null, warnings: [], errors: ["Could not score this outfit."] };
  }
  return { outfit, warnings: Array.from(new Set(warnings)), errors: [] };
}

/** Builds a named preset from a scored outfit (keeps layers, tie, styling and inner layer). */
export function presetFromOutfit(name: string, outfit: Outfit, slot?: OutfitSlot): Preset {
  const layerIds = outfitLayerIds(outfit);
  const styling = outfit.styling && Object.keys(outfit.styling).length > 0 ? outfit.styling : undefined;
  return {
    id: `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || "My preset",
    topId: outfit.topId,
    bottomId: outfit.bottomId,
    layerIds: layerIds.length > 0 ? layerIds : undefined,
    accessoryId: outfit.accessoryId,
    styling,
    inner: outfitInner(outfit),
    slot: slot ?? outfit.slot,
    createdAt: new Date().toISOString(),
  };
}

export function slotAllowsItem(item: Item, slot: OutfitSlot, rules: RuleSet): boolean {
  if (slot === "home" || slot === "out") {
    if (item.category === "accessory" && item.subcategory === "tie") return !rules.noTieCasual;
    return inContext(item, slot);
  }
  if (rules.dressPack === "uniform") return rules.uniformSafeOnly ? isUniformSafe(item) : true;
  if (rules.dressPack === "smart") return inContext(item, "dress");
  return false;
}

/** Turns a saved preset back into a scored outfit for a slot/day/weather. */
export function presetToOutfit(
  preset: Preset,
  items: Item[],
  opts: {
    slot: OutfitSlot;
    dayType: DayType;
    weather: WeatherMode;
    laundry?: string[];
    worn?: Record<string, WearRecord>;
    todayIso?: string;
    learning?: LearningProfile;
    rules?: RuleSet;
  },
): CustomOutfitResult {
  const rules = opts.rules ?? DEFAULT_RULES;
  const result = buildCustomOutfit({
    items,
    slot: opts.slot,
    dayType: opts.dayType,
    weather: opts.weather,
    topId: preset.topId,
    bottomId: preset.bottomId,
    layerIds: preset.layerIds,
    accessoryId: preset.accessoryId,
    inner: preset.inner,
    laundry: opts.laundry,
    learning: opts.learning,
    todayIso: opts.todayIso,
    worn: opts.worn,
    rules,
  });
  if (!result.outfit) return result;
  // A preset is a one-tap action, so refuse it outright when one of its pieces
  // doesn't belong in the target slot (the editor only warns for manual picks).
  const pieces = [result.outfit.topId, result.outfit.bottomId, ...outfitLayerIds(result.outfit), result.outfit.accessoryId]
    .map((id) => (id ? itemById(items, id) : undefined))
    .filter((item): item is Item => Boolean(item));
  const misfit = pieces.find((item) => !slotAllowsItem(item, opts.slot, rules));
  if (misfit) {
    const where =
      opts.slot === "home"
        ? "at home"
        : opts.slot === "dress"
          ? rules.dressPack === "smart"
            ? "in the smart-casual slot"
            : "at school"
          : "out";
    const kind =
      opts.slot === "dress"
        ? rules.dressPack === "smart"
          ? "a smart-casual piece"
          : "uniform-safe"
        : opts.slot === "home"
          ? "a home piece"
          : "an out piece";
    return {
      outfit: null,
      warnings: result.warnings,
      errors: [`${itemLabel(misfit)} isn't ${kind} — this preset can't be used ${where}.`],
    };
  }
  const outfit: Outfit = {
    ...result.outfit,
    styling: preset.styling && Object.keys(preset.styling).length > 0 ? preset.styling : result.outfit.styling,
  };
  return { ...result, outfit };
}

export function buildInsights(
  items: Item[],
  laundry: string[],
  worn: Record<string, WearRecord>,
  weather: WeatherMode,
  rules: RuleSet = DEFAULT_RULES,
): Insights {
  const clean = items.filter((x) => isClean(x, laundry));
  const total = items.length;
  const inLaundry = items.filter((x) => laundry.includes(x.id)).length;
  const uniformSafe = countBy(items, isUniformSafe);
  const dressCore = countBy(items, (x) => isFormalShirt(x) || isFormalTrouser(x) || isTie(x));
  const smartCore = countBy(items, (x) => isSmartTop(x) || isSmartTrouser(x));
  const casualPool = countBy(items, (x) => !isUniformSafe(x));
  const physicalPieces = items.reduce((sum, item) => sum + quantityOf(item), 0);
  const everydayCount = countBy(items, (item) => useTypeOf(item) === "everyday");
  const occasionalCount = countBy(items, (item) => useTypeOf(item) === "occasional");

  const makeCounts = (pool: Item[]): Insights["counts"] => ({
    formalTrousers: countBy(pool, isFormalTrouser),
    smartTrousers: countBy(pool, isSmartTrouser),
    dressTrousers: countBy(pool, isDressTrouser),
    collaredShirts: countBy(pool, isFormalShirt),
    ties: countBy(pool, isTie),
    smartTops: countBy(pool, isSmartTop),
    smartLayers: countBy(pool, isSmartLayer),
    formalLayers: countBy(pool, isFormalLayer),
    smartCasualTops: countBy(pool, isSmartCasualTop),
    smartCasualBottoms: countBy(pool, isSmartCasualBottom),
    smartCasualLayers: countBy(pool, isSmartCasualLayer),
    homeTops: countBy(pool, isHomeTop),
    homeBottoms: countBy(pool, isHomeBottom),
    homeLayers: countBy(pool, isHomeLayer),
    outTops: countBy(pool, isOutTop),
    outBottoms: countBy(pool, isOutBottom),
    outLayers: countBy(pool, isOutLayer),
    casualBottoms: countBy(pool, (x) => x.category === "bottom" && !isUniformSafe(x)),
    casualTops: countBy(pool, (x) => x.category === "top" && !isUniformSafe(x)),
    casualLayers: countBy(pool, (x) => isLayerEligible(x) && !isUniformSafe(x)),
  });

  const counts = makeCounts(items);
  const cleanCounts = makeCounts(clean);

  const valid = allValidOutfits(items, laundry, weather, rules);
  const dressFormal = valid.filter((o) => o.slot === "dress" && o.dayType === "formal").length;
  const dressSmart = valid.filter((o) => o.slot === "dress" && o.dayType === "smart").length;
  const homeCombos = valid.filter((o) => o.slot === "home").length;
  const outCombos = valid.filter((o) => o.slot === "out").length;
  const semiCasual = valid.filter(
    (o) => o.slot === "dress" && o.dayType === "smart" && Boolean(o.accessoryId) && outfitLayerIds(o).length === 0,
  ).length;
  const smartCasualCombos = rules.dressPack === "smart" ? dressSmart : 0;

  const combos = {
    formalCore: rules.dressPack === "uniform" ? cleanCounts.formalTrousers * cleanCounts.collaredShirts * cleanCounts.ties : 0,
    formalWithLayers: dressFormal,
    smartCore: rules.dressPack === "uniform" ? cleanCounts.smartTrousers * cleanCounts.smartTops : 0,
    smartWithLayers: rules.dressPack === "uniform" ? dressSmart : 0,
    semiCasual,
    dress: dressFormal + dressSmart,
    smartCasual: smartCasualCombos,
    home: homeCombos,
    out: outCombos,
  };

  const bottlenecks: Bottleneck[] = [];
  const tieItems = items.filter(isTie).map((x) => x.id);
  const trouserItems = items.filter(isDressTrouser).map((x) => x.id);
  const shirtItems = items.filter(isFormalShirt).map((x) => x.id);
  const smartTopItems = items.filter(isSmartTop).map((x) => x.id);
  const smartLayerItems = items.filter(isSmartLayer).map((x) => x.id);
  const smartCasualTopItems = items.filter(isSmartCasualTop).map((x) => x.id);
  const smartCasualBottomItems = items.filter(isSmartCasualBottom).map((x) => x.id);
  const homeTopItems = items.filter(isHomeTop).map((x) => x.id);
  const homeBottomItems = items.filter(isHomeBottom).map((x) => x.id);
  const outTopItems = items.filter(isOutTop).map((x) => x.id);
  const outBottomItems = items.filter(isOutBottom).map((x) => x.id);

  if (rules.dressPack === "uniform") {
    if (cleanCounts.ties === 0) {
      bottlenecks.push({
        id: "ties",
        title: counts.ties === 0 ? "No ties in the wardrobe" : "All ties are in laundry",
        detail:
          counts.ties === 0
            ? "Add a tie or turn off the tie rule to unlock formal days."
            : "Formal days can't be completed until at least one tie is clean.",
        severity: "high",
        itemIds: tieItems,
      });
    } else if (cleanCounts.ties < counts.ties) {
      bottlenecks.push({
        id: "ties",
        title: `${cleanCounts.ties} of ${counts.ties} ties clean`,
        detail: "Wash the rest to bring back the full formal rotation.",
        severity: "medium",
        itemIds: tieItems,
      });
    } else {
      bottlenecks.push({
        id: "ties",
        title: `All ${counts.ties} tie${counts.ties === 1 ? "" : "s"} clean`,
        detail: "Ties are ready for formal days.",
        severity: "good",
        itemIds: tieItems,
      });
    }

    if (cleanCounts.dressTrousers === 0) {
      bottlenecks.push({
        id: "trousers",
        title: "No clean dress trousers",
        detail: "All dress trousers are in laundry. Wash one to unlock dress-code outfits.",
        severity: "high",
        itemIds: trouserItems,
      });
    } else if (cleanCounts.dressTrousers < counts.dressTrousers) {
      bottlenecks.push({
        id: "trousers",
        title: `${cleanCounts.dressTrousers} of ${counts.dressTrousers} dress trousers clean`,
        detail: "One or more pairs are in laundry — still workable, but wash them before the next formal day.",
        severity: "medium",
        itemIds: trouserItems,
      });
    } else {
      bottlenecks.push({
        id: "trousers",
        title: `All ${counts.dressTrousers} dress trouser${counts.dressTrousers === 1 ? "" : "s"} clean`,
        detail: "Formal and smart-casual trousers are available.",
        severity: "good",
        itemIds: trouserItems,
      });
    }

    if (cleanCounts.collaredShirts === 0) {
      bottlenecks.push({
        id: "shirts",
        title: "No clean formal shirt",
        detail: "Formal days are blocked. Wash a formal collared shirt.",
        severity: "high",
        itemIds: shirtItems,
      });
    } else {
      bottlenecks.push({
        id: "shirts",
        title: `${cleanCounts.collaredShirts} formal shirt${cleanCounts.collaredShirts === 1 ? "" : "s"} clean`,
        detail: "Ready for formal days and the smart-casual tie look.",
        severity: "good",
        itemIds: shirtItems,
      });
    }

    if (cleanCounts.smartTops === 0) {
      bottlenecks.push({
        id: "smart-tops",
        title: "No clean smart-casual tops",
        detail: "Wash a collared shirt or smart jumper to keep smart days varied.",
        severity: "high",
        itemIds: smartTopItems,
      });
    } else if (cleanCounts.smartTops < 2) {
      bottlenecks.push({
        id: "smart-tops",
        title: `Only ${cleanCounts.smartTops} smart-casual top clean`,
        detail: "Wash another shirt or jumper to keep smart days varied.",
        severity: "medium",
        itemIds: smartTopItems,
      });
    } else {
      bottlenecks.push({
        id: "smart-tops",
        title: `${cleanCounts.smartTops} smart-casual tops clean`,
        detail: "Shirts and jumpers give you smart-day variety.",
        severity: "good",
        itemIds: smartTopItems,
      });
    }

    if (cleanCounts.smartLayers === 0) {
      bottlenecks.push({
        id: "layers",
        title: "Dress layers are in laundry",
        detail: "Cold-weather dress looks lose their layers until one is clean.",
        severity: "medium",
        itemIds: smartLayerItems,
      });
    } else {
      bottlenecks.push({
        id: "layers",
        title: `${cleanCounts.smartLayers} dress layers clean`,
        detail: "Jackets, the puffer and the jumper are ready for cold and mild layering.",
        severity: "good",
        itemIds: smartLayerItems,
      });
    }
  } else if (rules.dressPack === "smart") {
    if (cleanCounts.smartCasualTops === 0) {
      bottlenecks.push({
        id: "smart-tops",
        title: "No clean smart-casual tops",
        detail: "Wash a collared shirt or jumper to unlock smart-casual days.",
        severity: "high",
        itemIds: smartCasualTopItems,
      });
    } else {
      bottlenecks.push({
        id: "smart-tops",
        title: `${cleanCounts.smartCasualTops} smart-casual tops clean`,
        detail: "Collared shirts and jumpers are ready for smart-casual days.",
        severity: "good",
        itemIds: smartCasualTopItems,
      });
    }
    if (cleanCounts.smartCasualBottoms === 0) {
      bottlenecks.push({
        id: "trousers",
        title: "No clean smart-casual bottoms",
        detail: "Wash smart trousers, chinos or dark denim to unlock smart-casual days.",
        severity: "high",
        itemIds: smartCasualBottomItems,
      });
    } else {
      bottlenecks.push({
        id: "trousers",
        title: `${cleanCounts.smartCasualBottoms} smart-casual bottoms clean`,
        detail: "Smart trousers, chinos and dark denim are ready.",
        severity: "good",
        itemIds: smartCasualBottomItems,
      });
    }
  }

  if (cleanCounts.homeTops === 0 || cleanCounts.homeBottoms === 0) {
    bottlenecks.push({
      id: "home-pool",
      title: "No clean home outfit",
      detail: "Wash a home top and bottom to unlock home looks.",
      severity: "high",
      itemIds: [...homeTopItems, ...homeBottomItems],
    });
  } else if (cleanCounts.homeTops < 2 || cleanCounts.homeBottoms < 2) {
    bottlenecks.push({
      id: "home-pool",
      title: "Home pool is running low",
      detail: `${cleanCounts.homeTops} home tops and ${cleanCounts.homeBottoms} home bottoms clean. Wash a few to keep home looks varied.`,
      severity: "medium",
      itemIds: [...homeTopItems, ...homeBottomItems],
    });
  } else {
    bottlenecks.push({
      id: "home-pool",
      title: "Home pool is ready",
      detail: `${cleanCounts.homeTops} home tops, ${cleanCounts.homeBottoms} home bottoms and ${cleanCounts.homeLayers} home layers clean.`,
      severity: "good",
      itemIds: [...homeTopItems, ...homeBottomItems],
    });
  }

  if (cleanCounts.outTops === 0 || cleanCounts.outBottoms === 0) {
    bottlenecks.push({
      id: "out-pool",
      title: "No clean out outfit",
      detail: "Wash an out top and bottom to unlock out looks.",
      severity: "high",
      itemIds: [...outTopItems, ...outBottomItems],
    });
  } else if (cleanCounts.outTops < 2 || cleanCounts.outBottoms < 2) {
    bottlenecks.push({
      id: "out-pool",
      title: "Out pool is running low",
      detail: `${cleanCounts.outTops} out tops and ${cleanCounts.outBottoms} out bottoms clean. Wash a few to keep out looks varied.`,
      severity: "medium",
      itemIds: [...outTopItems, ...outBottomItems],
    });
  } else {
    bottlenecks.push({
      id: "out-pool",
      title: "Out pool is ready",
      detail: `${cleanCounts.outTops} out tops, ${cleanCounts.outBottoms} out bottoms and ${cleanCounts.outLayers} out layers clean.`,
      severity: "good",
      itemIds: [...outTopItems, ...outBottomItems],
    });
  }

  const actions: ActionItem[] = [];
  const laundryItems = items.filter((x) => laundry.includes(x.id));
  if (laundryItems.length > 0) {
    actions.push({
      id: "wash",
      title: `Bring ${laundryItems.length} piece${laundryItems.length === 1 ? "" : "s"} back into rotation`,
      detail: `${laundryItems.map((x) => x.shortName).join(", ")} ${laundryItems.length === 1 ? "is" : "are"} in laundry right now.`,
      ctaLabel: "Open laundry",
      ctaAction: "open-laundry",
    });
  }
  if (rules.dressPack === "uniform" && cleanCounts.ties === 0) {
    actions.push({
      id: "ties",
      title: "Wash a tie to unlock formal days",
      detail: "Formal days need a clean tie — or turn off the tie rule in Rules & settings.",
      ctaLabel: "Open settings",
      ctaAction: "open-settings",
    });
  }
  if (rules.dressPack !== null && cleanCounts.dressTrousers === 0) {
    actions.push({
      id: "trousers",
      title: "Wash a pair of dress trousers",
      detail: "The dress-code slot has no clean trousers right now.",
      ctaLabel: "Open laundry",
      ctaAction: "open-laundry",
    });
  }
  actions.push({
    id: "rules",
    title: "Tune the constraint packs",
    detail: "Enable or disable School uniform, Smart casual and Casual, toggle individual rules and edit the weekday schedule in Rules & settings.",
    ctaLabel: "Open settings",
    ctaAction: "open-settings",
  });
  actions.push({
    id: "gaps",
    title: "Add the finishing pieces",
    detail: "Shoes, a belt and socks aren't in the demo wardrobe. Add them when you can.",
    ctaLabel: "Add an item",
    ctaAction: "add-item",
  });

  const comboMap = new Map<string, number>();
  for (const outfit of valid) {
    for (const id of outfitItemIds(outfit)) {
      comboMap.set(id, (comboMap.get(id) ?? 0) + 1);
    }
  }
  const mostVersatile = items
    .map((item) => ({ item, combos: comboMap.get(item.id) ?? 0 }))
    .filter((x) => x.combos > 0)
    .sort((a, b) => b.combos - a.combos || a.item.n - b.item.n)
    .slice(0, 6);

  const neglected: NeglectedInsight[] = items
    .filter(isNeglected)
    .map((item) => {
      const itemCombos = comboMap.get(item.id) ?? 0;
      const topOutfits = valid
        .filter((outfit) => outfitItemIds(outfit).includes(item.id))
        .sort((a, b) => b.score - a.score || compareIds(a.id, b.id))
        .slice(0, 2);
      const suggestion =
        topOutfits.length > 0
          ? `Try ${topOutfits
              .map((outfit) => `${outfitTitle(outfit, items)} (${slotShort(outfit.slot, rules.dressPack).toLowerCase()})`)
              .join(" or ")}.`
          : isLayerEligible(item) && weather === "warm"
            ? "Layers are off in warm weather — this piece comes back into rotation when it cools down."
            : "No clean pairing right now — wash a matching piece to bring it back.";
      return { item, combos: itemCombos, suggestion };
    });

  const reviewItems: ReviewInsight[] = items.filter(isReview).map((item) => ({
    item,
    note: "Flagged for review — re-check whether it still earns its place in the wardrobe.",
  }));

  const tieRules: string[] = [];
  if (rules.dressPack === "uniform") {
    tieRules.push(rules.tiesOnFormalDays ? "Formal days require a tie." : "Ties are optional on formal days.");
    if (rules.tieRules) {
      tieRules.push("Never pair a tie with a patterned shirt.");
      tieRules.push("On smart-casual days, only a plain tie with a plain formal shirt, formal trousers and no layer works.");
    } else {
      tieRules.push("Tie rules are off — any tie can be worn on formal and smart days.");
    }
    tieRules.push("Ties only appear in the dress-code slot, never at home or out.");
  } else if (rules.dressPack === "smart") {
    tieRules.push("The Smart casual pack doesn't use ties.");
  } else {
    tieRules.push("No dress-code pack is active — ties stay in the wardrobe until you enable School uniform.");
  }

  const conditionChecks: ConditionCheck[] = items
    .filter((item) => conditionOf(item) === "worn")
    .map((item) => ({
      item,
      condition: conditionOf(item),
      note: "Worn — check for fading, thinning fabric or loose seams before the next wash.",
    }));

  const colorMap = new Map<ColorFamily, number>();
  for (const item of items) {
    colorMap.set(item.color, (colorMap.get(item.color) ?? 0) + 1);
  }
  const colorCounts = Array.from(colorMap.entries())
    .map(([color, count]) => ({ color, label: COLOR_META[color].label, hex: COLOR_META[color].hex, count }))
    .sort((a, b) => b.count - a.count);

  return {
    total,
    clean: clean.length,
    inLaundry,
    uniformSafe,
    dressCore,
    smartCore,
    casualPool,
    physicalPieces,
    everydayCount,
    occasionalCount,
    dressPack: rules.dressPack,
    activePacks: activePackNames(rules),
    counts,
    cleanCounts,
    combos,
    bottlenecks,
    actions,
    mostVersatile,
    colorCounts,
    gaps: ["Shoes", "Belt", "Socks"],
    neglected,
    reviewItems,
    tieRules,
    conditionChecks,
  };
}

export function outfitSummary(outfit: Outfit, items: Item[], rules: RuleSet = DEFAULT_RULES): string {
  const parts = outfitItems(outfit, items).map((x) => itemLabel(x));
  return `${slotLabel(outfit.slot, rules.dressPack)} · ${parts.join(" · ")} — ${dayTypeDescription(outfit.dayType, rules.dressPack)} · ${weatherLabel(outfit.weather)}`;
}
