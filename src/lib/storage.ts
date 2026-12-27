import type { GarmentStyling, InnerLayer, PersistedState, Preset, WeatherMode } from "../types";
import { emptyLearningProfile, normalizeLearningProfile } from "./learning";
import { normalizePacks } from "./packs";
import { pretrainedLearning, starterPresets } from "./priors";

const STORAGE_KEY = "wardrobed-state-v1";

type SavedLocation = { lat: number; lon: number; label: string };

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

export { emptyLearningProfile };
