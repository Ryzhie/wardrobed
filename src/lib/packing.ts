import type {
  Category,
  DayType,
  Item,
  ItemContext,
  LearningProfile,
  LuggageSize,
  Outfit,
  OutfitSlot,
  RuleSet,
  Subcategory,
  TripOccasion,
  TripSettings,
  TripsState,
  WearRecord,
  WeatherMode,
} from "../types";
import { addDaysToIso, formatDateLabel } from "./date";
import {
  DEFAULT_RULES,
  dressModeFor,
  generateOutfits,
  isFormalShirt,
  isFormalTrouser,
  isSmartCasualBottom,
  isSmartCasualTop,
  isSmartTop,
  isSmartTrouser,
  isTie,
  isUniformSafe,
  outfitItemIds,
  outfitLayerIds,
  withReasons,
} from "./outfits";

export type { LuggageSize, TripOccasion, TripSettings, TripsState } from "../types";

export const MIN_TRIP_DAYS = 1;
export const MAX_TRIP_DAYS = 14;

export const CATEGORY_ORDER: Category[] = ["top", "bottom", "layer", "accessory"];

export const CATEGORY_PLURALS: Record<Category, string> = {
  top: "Tops",
  bottom: "Bottoms",
  layer: "Layers",
  accessory: "Accessories",
};

export type LuggageSpec = {
  label: string;
  capacity: number;
  targets: Record<Category, number> | null;
};

/** Piece caps and per-category targets for each luggage size. */
export const LUGGAGE_SPECS: Record<LuggageSize, LuggageSpec> = {
  personal: {
    label: "Personal item",
    capacity: 8,
    targets: { top: 3, bottom: 2, layer: 2, accessory: 1 },
  },
  "carry-on": {
    label: "Carry-on",
    capacity: 14,
    targets: { top: 5, bottom: 3, layer: 3, accessory: 2 },
  },
  checked: {
    label: "Checked bag",
    capacity: 22,
    targets: { top: 8, bottom: 5, layer: 4, accessory: 3 },
  },
  unlimited: {
    label: "Unlimited",
    capacity: 99,
    targets: null,
  },
};

export const LUGGAGE_LABELS: Record<LuggageSize, string> = {
  personal: LUGGAGE_SPECS.personal.label,
  "carry-on": LUGGAGE_SPECS["carry-on"].label,
  checked: LUGGAGE_SPECS.checked.label,
  unlimited: LUGGAGE_SPECS.unlimited.label,
};

export const TRIP_OCCASION_LABELS: Record<TripOccasion, string> = {
  casual: "Casual",
  smart: "Smart",
  mixed: "Mixed",
  formal: "Formal",
};

export const TRIP_OCCASION_DESCRIPTIONS: Record<TripOccasion, string> = {
  casual: "One casual day look a day: tees, jeans, shorts and easy layers.",
  smart: "One smart-casual look a day: collared shirts, jumpers and smart trousers.",
  mixed: "A casual day look plus a smart evening look, every day.",
  formal: "A casual day look plus a formal evening look with a tie, every day.",
};

/** Pack-aware occasion copy: follows the active dress-code pack (uniform, smart casual or none). */
export function tripOccasionDescription(occasion: TripOccasion, rules: RuleSet = DEFAULT_RULES): string {
  if (occasion === "casual") return TRIP_OCCASION_DESCRIPTIONS.casual;
  const dressPack = rules.dressPack;
  if (dressPack === null) {
    return occasion === "smart"
      ? "One dress-code look a day — needs a dress-code pack (School uniform or Smart casual)."
      : "A casual day look plus an evening look — needs a dress-code pack (School uniform or Smart casual).";
  }
  if (dressPack === "smart") {
    return occasion === "smart"
      ? "One smart-casual look a day: collared shirts, jumpers and smart trousers or dark denim."
      : "A casual day look plus a smart-casual evening look, every day.";
  }
  if (occasion === "smart" && !rules.smartDayRules) {
    return "One relaxed dress-code look a day, every day.";
  }
  if (occasion === "formal") {
    if (!rules.formalDayRules) {
      return rules.smartDayRules
        ? "A casual day look plus a smart evening look, every day."
        : "A casual day look plus an evening look, every day.";
    }
    return rules.tiesOnFormalDays
      ? TRIP_OCCASION_DESCRIPTIONS.formal
      : "A casual day look plus a formal evening look, every day.";
  }
  return TRIP_OCCASION_DESCRIPTIONS[occasion];
}

/** Short label for the dress-code pack that governs the planner's dress-slot looks. */
export function tripDressPackLabel(rules: RuleSet = DEFAULT_RULES): string {
  if (rules.dressPack === "uniform") return "School uniform pack";
  if (rules.dressPack === "smart") return "Smart casual pack";
  return "No dress-code pack";
}

/** Soft wear limits before the planner prefers a fresh piece (or warns). */
export const WEAR_LIMITS: Record<Category, number> = {
  top: 2,
  bottom: 3,
  layer: 99,
  accessory: 99,
};

export const DEFAULT_TRIP_SETTINGS: TripSettings = {
  name: "",
  days: 5,
  weather: "mild",
  occasions: "mixed",
  luggage: "carry-on",
  rewear: true,
};

export function defaultTripSettings(): TripSettings {
  return { ...DEFAULT_TRIP_SETTINGS };
}

const WEATHERS: WeatherMode[] = ["cold", "mild", "warm"];
const OCCASIONS: TripOccasion[] = ["casual", "smart", "mixed", "formal"];
const LUGGAGES: LuggageSize[] = ["personal", "carry-on", "checked", "unlimited"];

export function clampTripDays(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_TRIP_SETTINGS.days;
  return Math.max(MIN_TRIP_DAYS, Math.min(MAX_TRIP_DAYS, Math.round(n)));
}

export function normalizeTripSettings(value: unknown): TripSettings {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Partial<TripSettings>) : {};
  return {
    name: typeof raw.name === "string" ? raw.name.trim().slice(0, 48).trim() : "",
    days: clampTripDays(raw.days ?? DEFAULT_TRIP_SETTINGS.days),
    weather: WEATHERS.includes(raw.weather as WeatherMode)
      ? (raw.weather as WeatherMode)
      : DEFAULT_TRIP_SETTINGS.weather,
    occasions: OCCASIONS.includes(raw.occasions as TripOccasion)
      ? (raw.occasions as TripOccasion)
      : DEFAULT_TRIP_SETTINGS.occasions,
    luggage: LUGGAGES.includes(raw.luggage as LuggageSize)
      ? (raw.luggage as LuggageSize)
      : DEFAULT_TRIP_SETTINGS.luggage,
    rewear: typeof raw.rewear === "boolean" ? raw.rewear : DEFAULT_TRIP_SETTINGS.rewear,
  };
}

/** Sanitises the persisted travel planner state; returns undefined when absent or corrupt. */
export function normalizeTrips(value: unknown): TripsState | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Partial<TripsState>;
  if (!raw.lastTrip || typeof raw.lastTrip !== "object" || Array.isArray(raw.lastTrip)) return undefined;
  const checklist: Record<string, boolean> = {};
  if (raw.checklist && typeof raw.checklist === "object" && !Array.isArray(raw.checklist)) {
    for (const [key, val] of Object.entries(raw.checklist)) {
      if (key.trim() && val === true) checklist[key] = true;
    }
  }
  return { lastTrip: normalizeTripSettings(raw.lastTrip), checklist };
}

export type TripInput = {
  name?: string;
  days: number;
  weather: WeatherMode | WeatherMode[];
  occasions: TripOccasion;
  luggage: LuggageSize;
  rewear: boolean;
};

export type NormalizedTrip = {
  name: string;
  days: number;
  weather: WeatherMode[];
  occasions: TripOccasion;
  luggage: LuggageSize;
  rewear: boolean;
};

export function normalizeTripInput(trip: TripInput): NormalizedTrip {
  const settings = normalizeTripSettings(trip);
  const rawWeather = (trip as { weather?: unknown }).weather;
  let weather: WeatherMode[];
  if (Array.isArray(rawWeather)) {
    const valid = rawWeather.filter((w): w is WeatherMode => WEATHERS.includes(w as WeatherMode));
    const source = valid.length > 0 ? valid : [settings.weather];
    weather = Array.from({ length: settings.days }, (_, i) => source[i % source.length]);
  } else {
    weather = Array.from({ length: settings.days }, () => settings.weather);
  }
  return {
    name: settings.name,
    days: settings.days,
    weather,
    occasions: settings.occasions,
    luggage: settings.luggage,
    rewear: settings.rewear,
  };
}

export type TripLookKind = "day" | "evening";
export type TripLookOccasion = "casual" | "smart" | "formal";

export type TripLook = {
  id: string;
  day: number;
  kind: TripLookKind;
  label: string;
  occasion: TripLookOccasion;
  weather: WeatherMode;
  outfit: Outfit | null;
  missingReason?: string;
};

export type TripDay = {
  day: number;
  label: string;
  dateIso: string;
  dateLabel: string;
  weather: WeatherMode;
  looks: TripLook[];
};

export type PackingItem = {
  itemId: string;
  name: string;
  shortName: string;
  category: Category;
  subcategory: Subcategory;
  quantity: number;
  wears: number;
  days: number[];
  lookIds: string[];
  why: string;
};

export type RewearEntry = {
  itemId: string;
  name: string;
  shortName: string;
  category: Category;
  wears: number;
  days: number[];
  lookIds: string[];
  repeated: boolean;
  note: string;
};

export type LuggageVerdict = "fits" | "tight" | "over";

export type SuitcaseSummary = {
  luggage: LuggageSize;
  label: string;
  capacity: number;
  totalPieces: number;
  uniqueItems: number;
  byCategory: Record<Category, number>;
  targets: Record<Category, number> | null;
  remaining: number;
  overBy: number;
  verdict: LuggageVerdict;
  verdictLabel: string;
};

export type WeatherSummary = {
  modes: WeatherMode[];
  counts: Record<WeatherMode, number>;
  coldDays: number;
  mildDays: number;
  warmDays: number;
  layers: number;
  warmLayers: number;
  shorts: number;
  lightTops: number;
  shortLabel: string;
  summary: string;
};

export type TripWarning = {
  code: string;
  message: string;
};

export type TripStats = {
  totalLooks: number;
  plannedLooks: number;
  missingLooks: number;
  uniqueItems: number;
  totalPieces: number;
  repeatedItems: number;
  totalWears: number;
};

export type TripPlan = {
  trip: NormalizedTrip;
  days: TripDay[];
  looks: TripLook[];
  packingList: PackingItem[];
  rewearPlan: RewearEntry[];
  suitcase: SuitcaseSummary;
  weatherSummary: WeatherSummary;
  weatherNotes: string[];
  warnings: TripWarning[];
  stats: TripStats;
};

export type PlanTripOptions = {
  items: Item[];
  laundry?: string[];
  worn?: Record<string, WearRecord>;
  todayIso?: string;
  learning?: LearningProfile;
  /** Active constraint-pack rules. Defaults to all built-in packs enabled. */
  rules?: RuleSet;
  trip: TripInput;
};

type LookSpec = {
  day: number;
  kind: TripLookKind;
  occasion: TripLookOccasion;
  slot: OutfitSlot;
  dayType: DayType;
  weather: WeatherMode;
  label: string;
};

type CandidateRole = { id: string; role: Category };

type Candidate = {
  outfit: Outfit;
  topId: string;
  bottomId: string;
  layerIds: string[];
  accessoryId?: string;
  roles: CandidateRole[];
  ids: string[];
  key: string;
  score: number;
};

type RoleCounts = Record<Category, number>;

function emptyRoleCounts(): RoleCounts {
  return { top: 0, bottom: 0, layer: 0, accessory: 0 };
}

const REUSE_WEIGHT: Record<LuggageSize, number> = {
  personal: 11,
  "carry-on": 10,
  checked: 8,
  unlimited: 6,
};
const BUDGET_PENALTY = 120;
const REWEAR_OFF_REUSE_PENALTY = 1000;
const WEAR_OVER_PENALTY = 14;
const WEAR_OVER_STEP = 10;
const REPEAT_OUTFIT_PENALTY = 4;
const REPEAT_CONSECUTIVE_PENALTY = 4;
const SAME_DAY_PENALTY = 50;
const SAME_BASE_SAME_DAY_PENALTY = 20;
const SAME_BASE_CONSECUTIVE_PENALTY = 4;
const COLD_WARM_LAYER_BONUS = 3;

function contextsOf(item: Item): ItemContext[] {
  if (item.contexts && item.contexts.length > 0) return item.contexts;
  return isUniformSafe(item) ? ["dress"] : ["home", "out"];
}

function quantityFor(item: Item, roleCounts: RoleCounts): number {
  const owned = Math.max(1, Math.floor(item.quantity ?? 1));
  if (owned <= 1) return 1;
  const role = item.category;
  const wears = roleCounts[role] ?? 0;
  const limit = WEAR_LIMITS[role];
  if (wears <= limit) return 1;
  return Math.min(owned, Math.ceil(wears / limit));
}

function formatDayList(days: number[]): string {
  if (days.length === 0) return "no days";
  if (days.length === 1) return `day ${days[0]}`;
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  if (contiguous && days.length > 4) return `days ${days[0]}–${days[days.length - 1]}`;
  const head = days.slice(0, -1).join(", ");
  return `days ${head} and ${days[days.length - 1]}`;
}

function missingLookReason(spec: LookSpec, items: Item[], laundry: string[], rules: RuleSet): string {
  const clean = (pred: (item: Item) => boolean) =>
    items.some((item) => !laundry.includes(item.id) && pred(item));
  if (spec.slot === "dress") {
    if (rules.dressPack === null) {
      return "No dress-code pack is active. Enable School uniform or Smart casual in Rules & settings, or choose Casual.";
    }
    const mode = dressModeFor(spec.dayType, rules);
    if (rules.dressPack === "uniform" && mode === "formal") {
      const needs: string[] = [];
      if (!clean((i) => i.category === "top" && isFormalShirt(i))) needs.push("a formal collared shirt");
      if (!clean((i) => i.category === "bottom" && isFormalTrouser(i))) needs.push("formal trousers");
      if (rules.tiesOnFormalDays && !clean((i) => i.category === "accessory" && isTie(i))) needs.push("a tie");
      return needs.length > 0
        ? `No clean formal look: needs ${needs.join(", ")}.`
        : "No clean formal look available for this day.";
    }
    if (rules.dressPack === "uniform" && mode === "smart") {
      const needs: string[] = [];
      if (!clean((i) => i.category === "top" && isSmartTop(i))) needs.push("a clean smart top");
      if (!clean((i) => i.category === "bottom" && isSmartTrouser(i))) needs.push("clean smart trousers");
      return needs.length > 0
        ? `No clean smart look: needs ${needs.join(" and ")}.`
        : "No clean smart look available for this day.";
    }
    if (rules.dressPack === "smart" && mode === "smartCasual") {
      const needs: string[] = [];
      if (!clean((i) => i.category === "top" && isSmartCasualTop(i))) needs.push("a clean smart-casual top");
      if (!clean((i) => i.category === "bottom" && isSmartCasualBottom(i))) needs.push("clean smart-casual bottoms");
      return needs.length > 0
        ? `No clean smart-casual look: needs ${needs.join(" and ")}.`
        : "No clean smart-casual look available for this day.";
    }
    const inDressPool = (i: Item) => {
      if (rules.dressPack === "uniform") return rules.uniformSafeOnly ? isUniformSafe(i) : true;
      return contextsOf(i).includes("dress");
    };
    const hasTop = clean((i) => i.category === "top" && inDressPool(i));
    const hasBottom = clean((i) => i.category === "bottom" && inDressPool(i));
    const needs: string[] = [];
    if (!hasTop) needs.push("a clean dress-code top");
    if (!hasBottom) needs.push("clean dress-code bottoms");
    return needs.length > 0
      ? `No clean dress-code look: needs ${needs.join(" and ")}.`
      : "No clean dress-code look available for this day.";
  }
  const hasTop = clean((i) => i.category === "top" && contextsOf(i).includes("out"));
  const hasBottom = clean((i) => i.category === "bottom" && contextsOf(i).includes("out"));
  const needs: string[] = [];
  if (!hasTop) needs.push("a clean out top");
  if (!hasBottom) needs.push("clean out bottoms");
  return needs.length > 0
    ? `No clean day look: needs ${needs.join(" and ")}.`
    : "No clean day look available for this day.";
}

function whyFor(
  item: Item,
  entry: { wears: number; days: number[]; lookIds: string[]; quantity: number },
  ctx: { looks: TripLook[]; packedTops: Set<string>; packedBottoms: Set<string>; coldDays: number },
): string {
  const dayText = formatDayList(entry.days);
  const looksCount = entry.lookIds.length;
  const lookWord = looksCount === 1 ? "look" : "looks";
  const owned = Math.max(1, Math.floor(item.quantity ?? 1));
  let why: string;
  if (item.category === "accessory") {
    why = `Tie finish for ${dayText}: ${looksCount} ${lookWord} with a tie.`;
  } else if (item.category === "layer") {
    const warm = item.warmth >= 4;
    const coldNote = ctx.coldDays > 0 ? (warm ? "; built for cold days" : "; light layer for mild days") : "";
    why = `${warm ? "Warm layer" : "Light layer"} worn on ${dayText}: ${looksCount} ${lookWord}${coldNote}.`;
  } else if (item.category === "bottom") {
    const tops = new Set<string>();
    for (const look of ctx.looks) {
      if (look.outfit && outfitItemIds(look.outfit).includes(item.id)) tops.add(look.outfit.topId);
    }
    const pairText =
      ctx.packedTops.size > 1 && tops.size >= ctx.packedTops.size
        ? "every packed top"
        : `${tops.size} packed top${tops.size === 1 ? "" : "s"}`;
    why = `${entry.wears > 1 ? `Re-worn on ${dayText}` : `Worn on ${dayText}`}: anchors ${looksCount} ${lookWord}; pairs with ${pairText}.`;
  } else {
    const bottoms = new Set<string>();
    for (const look of ctx.looks) {
      if (look.outfit && outfitItemIds(look.outfit).includes(item.id)) bottoms.add(look.outfit.bottomId);
    }
    const pairText =
      ctx.packedBottoms.size > 1 && bottoms.size >= ctx.packedBottoms.size
        ? "every packed bottom"
        : `${bottoms.size} packed bottom${bottoms.size === 1 ? "" : "s"}`;
    why = `${entry.wears > 1 ? `Re-worn on ${dayText}` : `Worn on ${dayText}`}: ${looksCount} ${lookWord}; pairs with ${pairText}.`;
  }
  if (entry.quantity > 1) why += ` Pack ${entry.quantity} copies (you own ${owned}).`;
  return why;
}

export function planTrip(opts: PlanTripOptions): TripPlan {
  const items = opts.items ?? [];
  const laundry = opts.laundry ?? [];
  const worn = opts.worn ?? {};
  const todayIso = opts.todayIso ?? "2026-01-01";
  const learning = opts.learning;
  const rules = opts.rules ?? DEFAULT_RULES;
  const trip = normalizeTripInput(opts.trip);
  const itemMap = new Map(items.map((item) => [item.id, item] as const));
  const luggageSpec = LUGGAGE_SPECS[trip.luggage];
  const capacity = luggageSpec.capacity;

  const lookSpecs: LookSpec[] = [];
  for (let day = 1; day <= trip.days; day++) {
    const weather = trip.weather[day - 1];
    if (trip.occasions === "casual") {
      lookSpecs.push({ day, kind: "day", occasion: "casual", slot: "out", dayType: "weekend", weather, label: "Day look" });
    } else if (trip.occasions === "smart") {
      lookSpecs.push({ day, kind: "day", occasion: "smart", slot: "dress", dayType: "smart", weather, label: "Smart look" });
    } else if (trip.occasions === "mixed") {
      lookSpecs.push({ day, kind: "day", occasion: "casual", slot: "out", dayType: "weekend", weather, label: "Day look" });
      lookSpecs.push({ day, kind: "evening", occasion: "smart", slot: "dress", dayType: "smart", weather, label: "Evening look" });
    } else {
      lookSpecs.push({ day, kind: "day", occasion: "casual", slot: "out", dayType: "weekend", weather, label: "Day look" });
      lookSpecs.push({ day, kind: "evening", occasion: "formal", slot: "dress", dayType: "formal", weather, label: "Evening look" });
    }
  }

  const poolCache = new Map<string, Candidate[]>();
  function candidatesFor(spec: LookSpec): Candidate[] {
    const key = `${spec.slot}|${spec.dayType}|${spec.weather}`;
    const cached = poolCache.get(key);
    if (cached) return cached;
    const outfits = generateOutfits({
      items,
      laundry,
      slot: spec.slot,
      dayType: spec.dayType,
      weather: spec.weather,
      worn,
      todayIso,
      seed: 0,
      limit: 5000,
      learning,
      rules,
    });
    const list: Candidate[] = outfits.map((outfit) => {
      const layerIds = outfitLayerIds(outfit);
      const roles: CandidateRole[] = [
        { id: outfit.topId, role: "top" },
        { id: outfit.bottomId, role: "bottom" },
        ...layerIds.map((id) => ({ id, role: "layer" as Category })),
        ...(outfit.accessoryId ? [{ id: outfit.accessoryId, role: "accessory" as Category }] : []),
      ];
      return {
        outfit,
        topId: outfit.topId,
        bottomId: outfit.bottomId,
        layerIds,
        accessoryId: outfit.accessoryId,
        roles,
        ids: outfitItemIds(outfit),
        key: `${outfit.topId}|${outfit.bottomId}|${layerIds.join("+")}|${outfit.accessoryId ?? ""}`,
        score: outfit.score,
      };
    });
    poolCache.set(key, list);
    return list;
  }

  const itemWearTotals = new Map<string, number>();
  const roleCounts = new Map<string, RoleCounts>();
  const usedOutfitKeys = new Set<string>();
  const lastLookByDay = new Map<number, { key: string; baseKey: string }>();
  const prevDayByKind = new Map<TripLookKind, { key: string; baseKey: string }>();
  const looks: TripLook[] = [];
  let currentPieces = 0;
  const reuseWeight = REUSE_WEIGHT[trip.luggage];

  for (const spec of lookSpecs) {
    const pool = candidatesFor(spec);
    const lastSameDay = lastLookByDay.get(spec.day);
    const prevDay = prevDayByKind.get(spec.kind);
    let best: Candidate | null = null;
    let bestValue = -Infinity;

    for (const candidate of pool) {
      let value = candidate.score;
      let reuseCount = 0;
      let deltaPieces = 0;
      for (const { id, role } of candidate.roles) {
        const item = itemMap.get(id);
        if (!item) continue;
        const counts = roleCounts.get(id) ?? emptyRoleCounts();
        const beforeRole = counts[role];
        const afterRole = beforeRole + 1;
        const projectedCounts: RoleCounts = { ...counts, [role]: afterRole };
        const isNew = (itemWearTotals.get(id) ?? 0) === 0;
        deltaPieces += (isNew ? 1 : 0) + quantityFor(item, projectedCounts) - quantityFor(item, counts);
        if (!isNew) {
          reuseCount++;
          if (role === "top" || role === "bottom") {
            if (!trip.rewear) {
              value -= REWEAR_OFF_REUSE_PENALTY;
            } else {
              const limit = WEAR_LIMITS[role];
              if (afterRole > limit) value -= WEAR_OVER_PENALTY + (afterRole - limit - 1) * WEAR_OVER_STEP;
            }
          }
        }
      }
      value += reuseCount * reuseWeight;
      if (spec.weather === "cold") {
        for (const layerId of candidate.layerIds) {
          const layer = itemMap.get(layerId);
          if (layer && layer.warmth >= 4) value += COLD_WARM_LAYER_BONUS;
        }
      }
      const projected = currentPieces + deltaPieces;
      if (projected > capacity) value -= (projected - capacity) * BUDGET_PENALTY;
      if (usedOutfitKeys.has(candidate.key)) value -= REPEAT_OUTFIT_PENALTY;
      if (prevDay?.key === candidate.key) value -= REPEAT_CONSECUTIVE_PENALTY;
      if (lastSameDay?.key === candidate.key) value -= SAME_DAY_PENALTY;
      const baseKey = `${candidate.topId}|${candidate.bottomId}`;
      if (lastSameDay?.baseKey === baseKey) value -= SAME_BASE_SAME_DAY_PENALTY;
      if (prevDay?.baseKey === baseKey) value -= SAME_BASE_CONSECUTIVE_PENALTY;
      if (value > bestValue) {
        bestValue = value;
        best = candidate;
      }
    }

    const lookId = `day-${spec.day}-${spec.kind}`;
    if (!best) {
      looks.push({
        id: lookId,
        day: spec.day,
        kind: spec.kind,
        label: spec.label,
        occasion: spec.occasion,
        weather: spec.weather,
        outfit: null,
        missingReason: missingLookReason(spec, items, laundry, rules),
      });
      continue;
    }

    const scored = withReasons(best.outfit, items, worn, todayIso, rules);
    looks.push({
      id: lookId,
      day: spec.day,
      kind: spec.kind,
      label: spec.label,
      occasion: spec.occasion,
      weather: spec.weather,
      outfit: scored,
    });
    for (const { id, role } of best.roles) {
      const item = itemMap.get(id);
      if (!item) continue;
      const counts = roleCounts.get(id) ?? emptyRoleCounts();
      const projectedCounts: RoleCounts = { ...counts, [role]: counts[role] + 1 };
      const isNew = (itemWearTotals.get(id) ?? 0) === 0;
      currentPieces += (isNew ? 1 : 0) + quantityFor(item, projectedCounts) - quantityFor(item, counts);
      roleCounts.set(id, projectedCounts);
      itemWearTotals.set(id, (itemWearTotals.get(id) ?? 0) + 1);
    }
    usedOutfitKeys.add(best.key);
    const baseKey = `${best.topId}|${best.bottomId}`;
    lastLookByDay.set(spec.day, { key: best.key, baseKey });
    prevDayByKind.set(spec.kind, { key: best.key, baseKey });
  }

  const days: TripDay[] = [];
  for (let day = 1; day <= trip.days; day++) {
    const dateIso = addDaysToIso(todayIso, day - 1);
    days.push({
      day,
      label: `Day ${day}`,
      dateIso,
      dateLabel: formatDateLabel(dateIso),
      weather: trip.weather[day - 1],
      looks: looks.filter((look) => look.day === day),
    });
  }

  const counts: Record<WeatherMode, number> = { cold: 0, mild: 0, warm: 0 };
  for (const w of trip.weather) counts[w]++;
  const coldDays = counts.cold;
  const mildDays = counts.mild;
  const warmDays = counts.warm;

  const usage = new Map<string, { wears: number; days: number[]; lookIds: string[]; roles: RoleCounts }>();
  for (const look of looks) {
    if (!look.outfit) continue;
    const outfit = look.outfit;
    const layerIds = outfitLayerIds(outfit);
    const roles: CandidateRole[] = [
      { id: outfit.topId, role: "top" },
      { id: outfit.bottomId, role: "bottom" },
      ...layerIds.map((id) => ({ id, role: "layer" as Category })),
      ...(outfit.accessoryId ? [{ id: outfit.accessoryId, role: "accessory" as Category }] : []),
    ];
    for (const { id, role } of roles) {
      let entry = usage.get(id);
      if (!entry) {
        entry = { wears: 0, days: [], lookIds: [], roles: emptyRoleCounts() };
        usage.set(id, entry);
      }
      entry.wears++;
      entry.roles[role]++;
      if (!entry.days.includes(look.day)) entry.days.push(look.day);
      entry.lookIds.push(look.id);
    }
  }

  const packedTops = new Set<string>();
  const packedBottoms = new Set<string>();
  for (const id of usage.keys()) {
    const item = itemMap.get(id);
    if (item?.category === "top") packedTops.add(id);
    if (item?.category === "bottom") packedBottoms.add(id);
  }

  const packingList: PackingItem[] = [];
  for (const [itemId, entry] of usage) {
    const item = itemMap.get(itemId);
    if (!item) continue;
    const quantity = quantityFor(item, entry.roles);
    const daysSorted = [...entry.days].sort((a, b) => a - b);
    packingList.push({
      itemId,
      name: item.name,
      shortName: item.shortName,
      category: item.category,
      subcategory: item.subcategory,
      quantity,
      wears: entry.wears,
      days: daysSorted,
      lookIds: [...entry.lookIds],
      why: whyFor(
        item,
        { wears: entry.wears, days: daysSorted, lookIds: entry.lookIds, quantity },
        { looks, packedTops, packedBottoms, coldDays },
      ),
    });
  }
  packingList.sort((a, b) => {
    const cat = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
    if (cat !== 0) return cat;
    if (b.wears !== a.wears) return b.wears - a.wears;
    return a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0;
  });

  const rewearPlan: RewearEntry[] = packingList
    .map((p) => ({
      itemId: p.itemId,
      name: p.name,
      shortName: p.shortName,
      category: p.category,
      wears: p.wears,
      days: p.days,
      lookIds: p.lookIds,
      repeated: p.wears > 1,
      note:
        p.wears > 1
          ? `Re-worn on ${formatDayList(p.days)} (${p.wears} wears)`
          : `Worn once on ${formatDayList(p.days)}`,
    }))
    .sort((a, b) => {
      if (a.repeated !== b.repeated) return a.repeated ? -1 : 1;
      if (b.wears !== a.wears) return b.wears - a.wears;
      const cat = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
      if (cat !== 0) return cat;
      return a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0;
    });

  const byCategory: Record<Category, number> = { top: 0, bottom: 0, layer: 0, accessory: 0 };
  for (const p of packingList) byCategory[p.category] += p.quantity;
  const totalPieces = CATEGORY_ORDER.reduce((sum, cat) => sum + byCategory[cat], 0);
  const remaining = capacity - totalPieces;
  const overBy = Math.max(0, totalPieces - capacity);
  const verdict: LuggageVerdict = overBy > 0 ? "over" : remaining === 0 ? "tight" : "fits";
  const luggageLower = luggageSpec.label.toLowerCase();
  const verdictLabel =
    verdict === "over"
      ? `Over the ${luggageLower} limit by ${overBy} piece${overBy === 1 ? "" : "s"}`
      : verdict === "tight"
        ? `Right at the ${luggageLower} limit, no spare room`
        : trip.luggage === "unlimited"
          ? "No luggage limit, pack freely"
          : `Fits the ${luggageLower}, ${remaining} piece${remaining === 1 ? "" : "s"} to spare`;

  const suitcase: SuitcaseSummary = {
    luggage: trip.luggage,
    label: luggageSpec.label,
    capacity,
    totalPieces,
    uniqueItems: packingList.length,
    byCategory,
    targets: luggageSpec.targets ? { ...luggageSpec.targets } : null,
    remaining,
    overBy,
    verdict,
    verdictLabel,
  };

  const layerEntries = packingList.filter((p) => p.category === "layer");
  const warmLayers = layerEntries.filter((p) => (itemMap.get(p.itemId)?.warmth ?? 0) >= 4);
  const shorts = packingList.filter((p) => p.subcategory === "shorts").length;
  const lightTops = packingList.filter(
    (p) => p.category === "top" && (itemMap.get(p.itemId)?.warmth ?? 0) <= 2,
  ).length;
  const shortLabel =
    coldDays === trip.days
      ? "Cold"
      : warmDays === trip.days
        ? "Warm"
        : mildDays === trip.days
          ? "Mild"
          : "Mixed";
  const summaryParts: string[] = [];
  if (coldDays > 0) summaryParts.push(`${coldDays} cold`);
  if (mildDays > 0) summaryParts.push(`${mildDays} mild`);
  if (warmDays > 0) summaryParts.push(`${warmDays} warm`);
  const summary =
    shortLabel === "Mixed"
      ? `Mixed: ${summaryParts.join(", ")} ${trip.days === 1 ? "day" : "days"}`
      : `${shortLabel} throughout`;
  const weatherSummary: WeatherSummary = {
    modes: [...trip.weather],
    counts,
    coldDays,
    mildDays,
    warmDays,
    layers: layerEntries.length,
    warmLayers: warmLayers.length,
    shorts,
    lightTops,
    shortLabel,
    summary,
  };

  const weatherNotes: string[] = [];
  if (coldDays > 0) {
    const names = warmLayers.map((p) => p.shortName);
    weatherNotes.push(
      warmLayers.length > 0
        ? `Cold days (${coldDays}): ${warmLayers.length} warm layer${warmLayers.length === 1 ? "" : "s"} packed (${names.join(", ")}). Layer up.`
        : `Cold days (${coldDays}): no warm layer packed. Add a puffer or hoodie.`,
    );
  }
  if (mildDays > 0) {
    weatherNotes.push(
      layerEntries.length > 0
        ? `Mild days (${mildDays}): ${layerEntries.length} layer${layerEntries.length === 1 ? "" : "s"} packed. Light layering covers cool evenings.`
        : `Mild days (${mildDays}): no layer packed. Fine for daytime; add a light jacket if evenings run cool.`,
    );
  }
  if (warmDays > 0) {
    const shortsText = shorts > 0 ? ` and ${shorts} pair${shorts === 1 ? "" : "s"} of shorts` : "";
    weatherNotes.push(
      `Warm days (${warmDays}): ${lightTops} light top${lightTops === 1 ? "" : "s"}${shortsText} packed; no layers needed.`,
    );
  }

  const warnings: TripWarning[] = [];
  const missingLooks = looks.filter((l) => !l.outfit);
  if (missingLooks.length > 0) {
    const first = missingLooks[0];
    warnings.push({
      code: "missing-look",
      message:
        missingLooks.length === 1
          ? `${first.label} on day ${first.day}: ${first.missingReason}`
          : `${missingLooks.length} looks couldn't be planned. ${first.label} on day ${first.day}: ${first.missingReason}`,
    });
  }
  if (trip.occasions !== "casual" && rules.dressPack === null) {
    const what = trip.occasions === "smart" ? "the smart looks" : "the evening looks";
    warnings.push({
      code: "no-dress-pack",
      message: `No dress-code pack is active, so ${what} can't be planned. Enable School uniform or Smart casual in Rules & settings, or switch the trip to Casual.`,
    });
  }
  const tiesRequired =
    trip.occasions === "formal" && dressModeFor("formal", rules) === "formal" && rules.tiesOnFormalDays;
  if (tiesRequired && !packingList.some((p) => p.category === "accessory")) {
    const cleanTies = items.filter(
      (i) => i.category === "accessory" && isTie(i) && !laundry.includes(i.id),
    ).length;
    warnings.push({
      code: "formal-needs-tie",
      message:
        cleanTies === 0
          ? "Formal occasion needs a tie: every tie is in laundry. Wash one or add a tie."
          : "Formal occasion needs a tie: no formal evening look could be planned with a tie.",
    });
  }
  if (coldDays > 0 && warmLayers.length === 0) {
    warnings.push({
      code: "cold-no-warm-layer",
      message: "Not enough warm layers for cold weather. Pack a puffer, hoodie or warm jacket.",
    });
  }
  const casualDayLooks = looks.filter((l) => l.kind === "day" && l.occasion === "casual").length;
  const bottomEntries = packingList.filter((p) => p.category === "bottom");
  const topEntries = packingList.filter((p) => p.category === "top");
  const bottomRoleWears = (p: PackingItem) => usage.get(p.itemId)?.roles.bottom ?? 0;
  const topRoleWears = (p: PackingItem) => usage.get(p.itemId)?.roles.top ?? 0;
  const repeatedBottoms = bottomEntries.filter(
    (p) => bottomRoleWears(p) > (trip.rewear ? WEAR_LIMITS.bottom : 1),
  );
  const repeatedTops = topEntries.filter((p) => topRoleWears(p) > (trip.rewear ? WEAR_LIMITS.top : 1));
  if (repeatedBottoms.length > 0) {
    const names = repeatedBottoms.map((p) => `${p.shortName} (${bottomRoleWears(p)} wears)`).join(", ");
    warnings.push({
      code: "not-enough-bottoms",
      message: trip.rewear
        ? `Not enough clean bottoms for the trip length: ${names}. Plan a mid-trip wash or add a clean pair.`
        : `Not enough clean bottoms for the trip length: ${names}. Turn on re-wear or wash more.`,
    });
  } else if (casualDayLooks > 0 && bottomEntries.length === 0) {
    warnings.push({
      code: "not-enough-bottoms",
      message:
        "Not enough clean bottoms for the trip length: no clean bottoms are available for day looks. Wash a pair or add one.",
    });
  }
  if (repeatedTops.length > 0) {
    const names = repeatedTops.map((p) => `${p.shortName} (${topRoleWears(p)} wears)`).join(", ");
    warnings.push({
      code: "not-enough-tops",
      message: trip.rewear
        ? `Not enough clean tops for the trip length: ${names}. Plan a mid-trip wash or add a clean top.`
        : `Not enough clean tops for the trip length: ${names}. Turn on re-wear or wash more.`,
    });
  } else if (casualDayLooks > 0 && topEntries.length === 0) {
    warnings.push({
      code: "not-enough-tops",
      message:
        "Not enough clean tops for the trip length: no clean tops are available for day looks. Wash one or add one.",
    });
  }
  if (verdict === "over") {
    warnings.push({
      code: "luggage-over",
      message: `Over the ${luggageLower} limit by ${overBy} piece${overBy === 1 ? "" : "s"}. ${
        trip.rewear ? "Switch to a bigger bag or drop a piece." : "Turn on re-wear, switch to a bigger bag or drop a piece."
      }`,
    });
  }

  const plannedLooks = looks.filter((l) => l.outfit).length;
  const repeatedItems = rewearPlan.filter((r) => r.repeated).length;
  const totalWears = rewearPlan.reduce((sum, r) => sum + r.wears, 0);
  const stats: TripStats = {
    totalLooks: looks.length,
    plannedLooks,
    missingLooks: looks.length - plannedLooks,
    uniqueItems: packingList.length,
    totalPieces,
    repeatedItems,
    totalWears,
  };

  return {
    trip,
    days,
    looks,
    packingList,
    rewearPlan,
    suitcase,
    weatherSummary,
    weatherNotes,
    warnings,
    stats,
  };
}

/** Plain-text checklist for the clipboard: packing list with ticks, re-wear plan and warnings. */
export function tripChecklistText(plan: TripPlan, options: { checklist?: Record<string, boolean> } = {}): string {
  const checklist = options.checklist ?? {};
  const title = plan.trip.name || "Trip";
  const lines: string[] = [];
  lines.push(`Wardrobed travel capsule: ${title}`);
  lines.push(
    `${plan.trip.days} day${plan.trip.days === 1 ? "" : "s"} · ${plan.weatherSummary.shortLabel} · ${
      TRIP_OCCASION_LABELS[plan.trip.occasions]
    } · ${plan.suitcase.label}`,
  );
  lines.push("");
  lines.push(
    `Packing list (${plan.suitcase.totalPieces} piece${plan.suitcase.totalPieces === 1 ? "" : "s"}, ${plan.suitcase.verdictLabel.toLowerCase()})`,
  );
  for (const cat of CATEGORY_ORDER) {
    const rows = plan.packingList.filter((p) => p.category === cat);
    if (rows.length === 0) continue;
    lines.push(CATEGORY_PLURALS[cat]);
    for (const row of rows) {
      const tick = checklist[row.itemId] ? "x" : " ";
      lines.push(`- [${tick}] ${row.name}${row.quantity > 1 ? ` ×${row.quantity}` : ""}: ${row.why}`);
    }
  }
  const repeated = plan.rewearPlan.filter((r) => r.repeated);
  if (repeated.length > 0) {
    lines.push("");
    lines.push("Re-wear plan");
    for (const entry of repeated) lines.push(`- ${entry.shortName}: ${entry.note}`);
  }
  if (plan.warnings.length > 0) {
    lines.push("");
    lines.push("Warnings");
    for (const w of plan.warnings) lines.push(`- ${w.message}`);
  }
  return lines.join("\n");
}
