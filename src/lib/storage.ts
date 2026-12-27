import type {
  Category,
  ColorFamily,
  GarmentStyling,
  InnerLayer,
  ItemContext,
  PersistedState,
  Preset,
  Subcategory,
  UniformRole,
  WeatherMode,
  WishlistItem,
} from "../types";
import { emptyLearningProfile, normalizeLearningProfile } from "./learning";
import { normalizePacks } from "./packs";
import { normalizeTrips } from "./packing";
import { pretrainedLearning, starterPresets } from "./priors";

const STORAGE_KEY = "wardrobed-state-v1";

type SavedLocation = { lat: number; lon: number; label: string };

const WISHLIST_CATEGORIES: Category[] = ["top", "bottom", "layer", "accessory"];
const WISHLIST_SUBCATEGORIES: Record<Category, Subcategory[]> = {
  top: ["shirt", "polo", "jumper", "sweatshirt", "tshirt", "longsleeve"],
  bottom: ["trousers", "jeans", "joggers", "shorts"],
  layer: ["jacket", "puffer", "hoodie", "trackjacket"],
  accessory: ["tie"],
};
const WISHLIST_COLORS: ColorFamily[] = [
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
const WISHLIST_CONTEXTS: ItemContext[] = ["home", "out", "dress"];
const WISHLIST_UNIFORM_ROLES: UniformRole[] = ["formal", "smart"];

export function normalizeWishlist(value: unknown): WishlistItem[] {
  if (!Array.isArray(value)) return [];
  const wishlist: WishlistItem[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const w = raw as Partial<WishlistItem>;
    if (typeof w.id !== "string" || !w.id.trim() || seen.has(w.id)) continue;
    if (typeof w.name !== "string" || !w.name.trim()) continue;
    if (!WISHLIST_CATEGORIES.includes(w.category as Category)) continue;
    const category = w.category as Category;
    if (!WISHLIST_SUBCATEGORIES[category].includes(w.subcategory as Subcategory)) continue;
    if (!WISHLIST_COLORS.includes(w.color as ColorFamily)) continue;
    const warmth = Number(w.warmth);
    if (!Number.isInteger(warmth) || warmth < 1 || warmth > 5) continue;
    const contexts = Array.isArray(w.contexts)
      ? Array.from(new Set(w.contexts.filter((c): c is ItemContext => WISHLIST_CONTEXTS.includes(c as ItemContext))))
      : [];
    const uniform = Array.isArray(w.uniform)
      ? WISHLIST_UNIFORM_ROLES.filter((role) => (w.uniform as unknown[]).includes(role))
      : undefined;
    const smartCasual = typeof w.smartCasual === "boolean" ? w.smartCasual : undefined;
    seen.add(w.id);
    wishlist.push({
      id: w.id.trim(),
      name: w.name.trim().slice(0, 80),
      category,
      subcategory: w.subcategory as Subcategory,
      color: w.color as ColorFamily,
      warmth: warmth as 1 | 2 | 3 | 4 | 5,
      contexts: contexts.length > 0 ? contexts : ["home", "out"],
      ...(uniform !== undefined ? { uniform } : {}),
      ...(smartCasual !== undefined ? { smartCasual } : {}),
      createdAt: typeof w.createdAt === "string" ? w.createdAt : "",
    });
  }
  return wishlist;
}

function normalizePresets(value: unknown): Preset[] {
  if (!Array.isArray(value)) return [];
  const presets: Preset[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const p = raw as Partial<Preset>;
    if (typeof p.id !== "string" || typeof p.name !== "string" || typeof p.topId !== "string" || typeof p.bottomId !== "string") {
      continue;
    }
    const layerIds = Array.isArray(p.layerIds) ? p.layerIds.filter((x): x is string => typeof x === "string") : undefined;
    const inner: InnerLayer | undefined = p.inner === "thermal" || p.inner === "vest" ? p.inner : undefined;
    const slot = p.slot === "home" || p.slot === "dress" || p.slot === "out" ? p.slot : undefined;
    const styling: Record<string, GarmentStyling> | undefined =
      p.styling && typeof p.styling === "object" ? (p.styling as Record<string, GarmentStyling>) : undefined;
    presets.push({
      id: p.id,
      name: p.name.trim() || "Preset",
      topId: p.topId,
      bottomId: p.bottomId,
      layerIds: layerIds && layerIds.length > 0 ? layerIds : undefined,
      accessoryId: typeof p.accessoryId === "string" ? p.accessoryId : undefined,
      styling: styling && Object.keys(styling).length > 0 ? styling : undefined,
      inner,
      slot,
      createdAt: typeof p.createdAt === "string" ? p.createdAt : new Date().toISOString(),
    });
  }
  return presets;
}

function normalizeLocation(value: unknown): SavedLocation | null {
  if (!value || typeof value !== "object") return null;
  const loc = value as Partial<SavedLocation>;
  if (
    typeof loc.lat !== "number" ||
    !Number.isFinite(loc.lat) ||
    loc.lat < -90 ||
    loc.lat > 90 ||
    typeof loc.lon !== "number" ||
    !Number.isFinite(loc.lon) ||
    loc.lon < -180 ||
    loc.lon > 180 ||
    typeof loc.label !== "string" ||
    !loc.label.trim()
  ) {
    return null;
  }
  return { lat: loc.lat, lon: loc.lon, label: loc.label.trim() };
}

export function defaultState(weather: WeatherMode = "cold"): PersistedState {
  return {
    laundry: [],
    worn: {},
    plan: {},
    weather,
    favorites: [],
    addedItems: [],
    history: [],
    weatherSource: "live",
    location: null,
    learning: pretrainedLearning(),
    presets: starterPresets(),
    packs: normalizePacks(undefined),
    wishlist: [],
    trips: undefined,
  };
}

export function loadState(fallbackWeather: WeatherMode = "cold"): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState(fallbackWeather);
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const learning = normalizeLearningProfile(parsed.learning);
    const hasLearning =
      learning.events > 0 ||
      Object.keys(learning.itemAffinity).length > 0 ||
      Object.keys(learning.pairAffinity).length > 0;
    return {
      laundry: Array.isArray(parsed.laundry) ? parsed.laundry.filter((x): x is string => typeof x === "string") : [],
      worn: parsed.worn && typeof parsed.worn === "object" ? parsed.worn : {},
      plan: parsed.plan && typeof parsed.plan === "object" ? parsed.plan : {},
      weather:
        parsed.weather === "cold" || parsed.weather === "mild" || parsed.weather === "warm"
          ? parsed.weather
          : fallbackWeather,
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((x): x is string => typeof x === "string") : [],
      addedItems: Array.isArray(parsed.addedItems) ? parsed.addedItems : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      weatherSource: parsed.weatherSource === "manual" ? "manual" : "live",
      location: normalizeLocation(parsed.location),
      learning: hasLearning ? learning : pretrainedLearning(),
      presets: Array.isArray(parsed.presets) ? normalizePresets(parsed.presets) : starterPresets(),
      packs: normalizePacks(parsed.packs),
      wishlist: normalizeWishlist(parsed.wishlist),
      trips: normalizeTrips(parsed.trips),
    };
  } catch {
    return defaultState(fallbackWeather);
  }
}

export function saveState(state: PersistedState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be unavailable in private mode or when full; the app still works in memory.
  }
}

export function clearStoredState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export { emptyLearningProfile, normalizeTrips };
