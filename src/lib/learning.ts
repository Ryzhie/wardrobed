import type { Item, LearningEvent, LearningProfile, Outfit, PersistedState } from "../types";
import { ITEM_BY_ID } from "../data/items";

export type { LearningEvent, LearningProfile } from "../types";

export type LearningSummary = {
  events: number;
  updatedAt: string;
  hasSignal: boolean;
  /** True when the pretrained priors are still guiding picks (no user events yet). */
  hasPriors: boolean;
  topItems: Array<{ id: string; score: number }>;
  topPairs: Array<{ key: string; score: number }>;
  topColorPairs: Array<{ key: string; score: number }>;
  topLayers: Array<{ id: string; score: number }>;
  topCategories: Array<{ category: string; score: number }>;
  avoidedItems: Array<{ id: string; score: number }>;
};

const DECAY = 0.995;
const CLAMP_MIN = -10;
const CLAMP_MAX = 10;
const ITEM_STEP = 1;
const PAIR_STEP = 1;
const COLOR_STEP = 0.5;
const LAYER_STEP = 0.5;
const REPLACED_STEP = 0.5;
const BONUS_CAP = 8;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function clamp(value: number, min = CLAMP_MIN, max = CLAMP_MAX): number {
  return Math.max(min, Math.min(max, value));
}

function bump(map: Record<string, number>, key: string, delta: number): void {
  const next = clamp(round4((map[key] ?? 0) + delta));
  if (next === 0) delete map[key];
  else map[key] = next;
}

function decayMap(map: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(map)) {
    const next = clamp(round4(value * DECAY));
    if (next !== 0) out[key] = next;
  }
  return out;
}

function normalizeMap(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
    const next = clamp(round4(raw));
    if (next !== 0) out[key] = next;
  }
  return out;
}

export function emptyLearningProfile(): LearningProfile {
  return {
    itemAffinity: {},
    pairAffinity: {},
    colorPairAffinity: {},
    layerAffinity: {},
    categoryAffinity: {},
    updatedAt: "",
    events: 0,
  };
}

export function normalizeLearningProfile(value: unknown): LearningProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) return emptyLearningProfile();
  const raw = value as Partial<LearningProfile>;
  const events =
    typeof raw.events === "number" && Number.isFinite(raw.events) && raw.events > 0 ? Math.floor(raw.events) : 0;
  return {
    itemAffinity: normalizeMap(raw.itemAffinity),
    pairAffinity: normalizeMap(raw.pairAffinity),
    colorPairAffinity: normalizeMap(raw.colorPairAffinity),
    layerAffinity: normalizeMap(raw.layerAffinity),
    categoryAffinity: normalizeMap(raw.categoryAffinity),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
    events,
  };
}

export function isEmptyLearningProfile(profile: LearningProfile | undefined | null): boolean {
  if (!profile) return true;
  return (
    profile.events === 0 &&
    Object.keys(profile.itemAffinity).length === 0 &&
    Object.keys(profile.pairAffinity).length === 0 &&
    Object.keys(profile.colorPairAffinity).length === 0 &&
    Object.keys(profile.layerAffinity).length === 0 &&
    Object.keys(profile.categoryAffinity ?? {}).length === 0
  );
}

function layerIdsOf(outfit: Pick<Outfit, "layerId" | "layerIds">): string[] {
  if (outfit.layerIds && outfit.layerIds.length > 0) return outfit.layerIds.filter((id): id is string => Boolean(id));
  return outfit.layerId ? [outfit.layerId] : [];
}

export function pairKeysForSelection(selection: {
  topId?: string;
  bottomId?: string;
  layerIds?: string[];
  accessoryId?: string;
}): string[] {
  const { topId, bottomId, accessoryId } = selection;
  if (!topId || !bottomId) return [];
  const layers = (selection.layerIds ?? []).filter(Boolean);
  const keys = [`${topId}|${bottomId}`];
  if (layers.length > 0) keys.push(`${topId}|${bottomId}|${layers.join("+")}`);
  if (accessoryId) keys.push(`${topId}|${bottomId}|${layers.join("+")}|${accessoryId}`);
  return keys;
}

function pairKeyHasItem(key: string, itemId: string): boolean {
  return key.split(/[|+]/).includes(itemId);
}

function findItem(id: string | undefined, items?: Item[]): Item | undefined {
  if (!id) return undefined;
  const base = ITEM_BY_ID[id];
  if (base) return base;
  return items?.find((item) => item.id === id);
}

function colorPairKeyFor(topId: string | undefined, bottomId: string | undefined, items?: Item[]): string | undefined {
  const top = findItem(topId, items);
  const bottom = findItem(bottomId, items);
  if (!top || !bottom) return undefined;
  return [top.color, bottom.color].sort().join("+");
}

function categoryKeyOf(item: Item): string {
  if (item.subcategory === "tie") return "tie";
  return item.category;
}

export function recordLearning(
  profile: LearningProfile | undefined | null,
  event: LearningEvent,
  items?: Item[],
): LearningProfile {
  const base = normalizeLearningProfile(profile ?? emptyLearningProfile());
  const next: LearningProfile = {
    itemAffinity: decayMap(base.itemAffinity),
    pairAffinity: decayMap(base.pairAffinity),
    colorPairAffinity: decayMap(base.colorPairAffinity),
    layerAffinity: decayMap(base.layerAffinity),
    categoryAffinity: decayMap(base.categoryAffinity ?? {}),
    updatedAt: event.at ?? new Date().toISOString(),
    events: base.events + 1,
  };

  const layerIds = (event.layerIds ?? []).filter(Boolean);
  const chosenIds = [event.topId, event.bottomId, ...layerIds, event.accessoryId].filter(
    (id): id is string => Boolean(id),
  );

  if (event.kind !== "shuffle") {
    for (const id of chosenIds) bump(next.itemAffinity, id, ITEM_STEP);
    for (const key of pairKeysForSelection({
      topId: event.topId,
      bottomId: event.bottomId,
      layerIds,
      accessoryId: event.accessoryId,
    })) {
      bump(next.pairAffinity, key, PAIR_STEP);
    }
    const colorKey = colorPairKeyFor(event.topId, event.bottomId, items);
    if (colorKey) bump(next.colorPairAffinity, colorKey, COLOR_STEP);
    for (const id of layerIds) bump(next.layerAffinity, id, LAYER_STEP);
    if (event.kind === "favorite") {
      if (event.itemId) {
        bump(next.itemAffinity, event.itemId, ITEM_STEP);
        const item = findItem(event.itemId, items);
        if (item) bump(next.categoryAffinity, categoryKeyOf(item), ITEM_STEP);
      } else {
        for (const id of chosenIds) {
          const item = findItem(id, items);
          if (item) bump(next.categoryAffinity, categoryKeyOf(item), ITEM_STEP);
        }
      }
    }
  }

  const replaced = (event.replacedIds ?? []).filter(Boolean);
  const rejected = event.kind === "shuffle" && replaced.length === 0 ? chosenIds : replaced;
  for (const id of rejected) {
    bump(next.itemAffinity, id, -REPLACED_STEP);
    for (const key of Object.keys(next.pairAffinity)) {
      if (pairKeyHasItem(key, id)) bump(next.pairAffinity, key, -REPLACED_STEP);
    }
  }

  return next;
}

export function learningBonus(
  profile: LearningProfile | undefined | null,
  outfit: Pick<Outfit, "topId" | "bottomId" | "layerId" | "layerIds" | "accessoryId">,
  items?: Item[],
): number {
  if (isEmptyLearningProfile(profile) || !profile) return 0;
  const layers = layerIdsOf(outfit);
  const layerKey = layers.join("+");
  const topItem = findItem(outfit.topId, items);
  const bottomItem = findItem(outfit.bottomId, items);
  let raw = 0;
  raw += (profile.itemAffinity[outfit.topId] ?? 0) * 0.6;
  raw += (profile.itemAffinity[outfit.bottomId] ?? 0) * 0.6;
  for (const id of layers) raw += (profile.itemAffinity[id] ?? 0) * 0.4;
  if (outfit.accessoryId) raw += (profile.itemAffinity[outfit.accessoryId] ?? 0) * 0.3;
  raw += (profile.pairAffinity[`${outfit.topId}|${outfit.bottomId}`] ?? 0) * 0.8;
  if (layers.length > 0) {
    raw += (profile.pairAffinity[`${outfit.topId}|${outfit.bottomId}|${layerKey}`] ?? 0) * 0.8;
  }
  if (outfit.accessoryId) {
    raw += (profile.pairAffinity[`${outfit.topId}|${outfit.bottomId}|${layerKey}|${outfit.accessoryId}`] ?? 0) * 0.8;
  }
  if (topItem && bottomItem) {
    const colorKey = [topItem.color, bottomItem.color].sort().join("+");
    raw += (profile.colorPairAffinity[colorKey] ?? 0) * 0.8;
  }
  for (const id of layers) raw += (profile.layerAffinity[id] ?? 0) * 0.4;
  const categoryAffinity = profile.categoryAffinity ?? {};
  if (topItem) raw += (categoryAffinity[categoryKeyOf(topItem)] ?? 0) * 0.3;
  if (bottomItem) raw += (categoryAffinity[categoryKeyOf(bottomItem)] ?? 0) * 0.3;
  for (const id of layers) {
    const layerItem = findItem(id, items);
    if (layerItem) raw += (categoryAffinity[categoryKeyOf(layerItem)] ?? 0) * 0.2;
  }
  if (outfit.accessoryId) {
    const accItem = findItem(outfit.accessoryId, items);
    if (accItem) raw += (categoryAffinity[categoryKeyOf(accItem)] ?? 0) * 0.2;
  }
  if (raw === 0) return 0;
  return clamp(round4(raw), -BONUS_CAP, BONUS_CAP);
}

export function summarizeLearning(profile: LearningProfile | undefined | null): LearningSummary {
  const p = normalizeLearningProfile(profile ?? emptyLearningProfile());
  const entries = (map: Record<string, number>) =>
    Object.entries(map)
      .map(([key, score]) => ({ key, score }))
      .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  const items = entries(p.itemAffinity);
  const pairs = entries(p.pairAffinity);
  const colors = entries(p.colorPairAffinity);
  const layers = entries(p.layerAffinity);
  const categories = entries(p.categoryAffinity ?? {});
  const hasAffinity =
    items.length > 0 || pairs.length > 0 || colors.length > 0 || layers.length > 0 || categories.length > 0;
  return {
    events: p.events,
    updatedAt: p.updatedAt,
    hasSignal: p.events > 0 && hasAffinity,
    hasPriors: p.events === 0 && hasAffinity,
    topItems: items
      .filter((entry) => entry.score > 0)
      .slice(0, 5)
      .map(({ key, score }) => ({ id: key, score })),
    topPairs: pairs
      .filter((entry) => entry.score > 0)
      .slice(0, 5)
      .map(({ key, score }) => ({ key, score })),
    topColorPairs: colors
      .filter((entry) => entry.score > 0)
      .slice(0, 5)
      .map(({ key, score }) => ({ key, score })),
    topLayers: layers
      .filter((entry) => entry.score > 0)
      .slice(0, 5)
      .map(({ key, score }) => ({ id: key, score })),
    topCategories: categories
      .filter((entry) => entry.score > 0)
      .slice(0, 5)
      .map(({ key, score }) => ({ category: key, score })),
    avoidedItems: items
      .filter((entry) => entry.score < 0)
      .sort((a, b) => a.score - b.score || a.key.localeCompare(b.key))
      .slice(0, 5)
      .map(({ key, score }) => ({ id: key, score })),
  };
}

export function learningEventFromOutfit(
  kind: LearningEvent["kind"],
  outfit: Pick<Outfit, "slot" | "dayType" | "topId" | "bottomId" | "layerId" | "layerIds" | "accessoryId">,
  extra: Partial<Pick<LearningEvent, "at" | "replacedIds" | "itemId">> = {},
): LearningEvent {
  const layerIds = layerIdsOf(outfit);
  return {
    kind,
    at: extra.at,
    slot: outfit.slot,
    dayType: outfit.dayType,
    topId: outfit.topId,
    bottomId: outfit.bottomId,
    layerIds: layerIds.length > 0 ? layerIds : undefined,
    accessoryId: outfit.accessoryId,
    replacedIds: extra.replacedIds,
    itemId: extra.itemId,
  };
}

export function applyLearningEvent(
  state: PersistedState,
  event: LearningEvent,
  items?: Item[],
): PersistedState {
  return {
    ...state,
    learning: recordLearning(state.learning ?? emptyLearningProfile(), event, items),
  };
}
