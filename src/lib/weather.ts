import type { WeatherMode } from "../types";
import { DAY_KEYS, DAY_SHORT, addDaysToIso, isoToUtcDate } from "./date";

export type GeoSource = "geolocation" | "default" | "manual";

export type GeoLocation = {
  lat: number;
  lon: number;
  label: string;
  source: GeoSource;
};

export type WeatherIconKey =
  | "clear"
  | "partly-cloudy"
  | "cloudy"
  | "fog"
  | "drizzle"
  | "rain"
  | "showers"
  | "snow"
  | "thunder";

export type CurrentWeather = {
  tempC: number;
  feelsLikeC: number;
  code: number;
  label: string;
  icon: WeatherIconKey;
  windKph: number;
  precipMm: number;
  isDay: boolean;
  mode: WeatherMode;
};

export type DailyWeather = {
  isoDate: string;
  dayLabel: string;
  code: number;
  label: string;
  icon: WeatherIconKey;
  maxC: number;
  minC: number;
  precipProb: number;
  windKph: number;
  sunrise?: string;
  sunset?: string;
  mode: WeatherMode;
};

export type LiveWeatherSnapshot = {
  fetchedAt: string;
  location: GeoLocation;
  current: CurrentWeather;
  daily: DailyWeather[];
};

export const DEFAULT_LOCATION: GeoLocation = {
  lat: 51.5074,
  lon: -0.1278,
  label: "London",
  source: "default",
};

export const OPEN_METEO_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
export const OPEN_METEO_CURRENT_FIELDS =
  "temperature_2m,apparent_temperature,precipitation,rain,showers,snowfall,weather_code,wind_speed_10m,is_day";
export const OPEN_METEO_DAILY_FIELDS =
  "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,sunrise,sunset";

export const WEATHER_CACHE_KEY = "wardrobed-live-weather-v1";
export const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;
export const LOCATION_STORAGE_KEY = "wardrobed-location-v1";
export const WEATHER_FETCH_TIMEOUT_MS = 10_000;
export const GEOLOCATION_TIMEOUT_MS = 8_000;

/**
 * Thresholds that map raw conditions onto the app's three WeatherModes.
 *
 * Current conditions:
 *  - cold: feels-like <= 9°C, or snow, or (temperature <= 12°C and wind >= 25 km/h)
 *  - warm: feels-like >= 20°C and precipitation chance < 50%
 *  - mild: everything else
 *
 * Daily forecast:
 *  - cold: min <= 5°C, or max <= 10°C, or snow
 *  - warm: max >= 20°C and precipitation chance < 50%
 *  - mild: everything else
 */
export const COLD_FEELS_LIKE_C = 9;
export const COLD_TEMP_C = 12;
export const COLD_WIND_KPH = 25;
export const WARM_FEELS_LIKE_C = 20;
export const WARM_MAX_PRECIP_PROB = 50;
export const DAILY_COLD_MIN_C = 5;
export const DAILY_COLD_MAX_C = 10;
export const DAILY_WARM_MAX_C = 20;
export const DAILY_WARM_MAX_PRECIP_PROB = 50;

export const WEATHER_THRESHOLDS = {
  current: {
    coldFeelsLikeC: COLD_FEELS_LIKE_C,
    coldTempC: COLD_TEMP_C,
    coldWindKph: COLD_WIND_KPH,
    warmFeelsLikeC: WARM_FEELS_LIKE_C,
    warmMaxPrecipProb: WARM_MAX_PRECIP_PROB,
  },
  daily: {
    coldMinC: DAILY_COLD_MIN_C,
    coldMaxC: DAILY_COLD_MAX_C,
    warmMaxC: DAILY_WARM_MAX_C,
    warmMaxPrecipProb: DAILY_WARM_MAX_PRECIP_PROB,
  },
} as const;

type WeatherCodeInfo = {
  label: string;
  icon: WeatherIconKey;
  snowy?: boolean;
  wet?: boolean;
};

const WEATHER_CODES: Record<number, WeatherCodeInfo> = {
  0: { label: "Clear sky", icon: "clear" },
  1: { label: "Mainly clear", icon: "partly-cloudy" },
  2: { label: "Partly cloudy", icon: "partly-cloudy" },
  3: { label: "Overcast", icon: "cloudy" },
  45: { label: "Fog", icon: "fog" },
  48: { label: "Freezing fog", icon: "fog" },
  51: { label: "Light drizzle", icon: "drizzle", wet: true },
  53: { label: "Drizzle", icon: "drizzle", wet: true },
  55: { label: "Dense drizzle", icon: "drizzle", wet: true },
  56: { label: "Freezing drizzle", icon: "drizzle", wet: true },
  57: { label: "Freezing drizzle", icon: "drizzle", wet: true },
  61: { label: "Light rain", icon: "rain", wet: true },
  63: { label: "Rain", icon: "rain", wet: true },
  65: { label: "Heavy rain", icon: "rain", wet: true },
  66: { label: "Freezing rain", icon: "rain", wet: true },
  67: { label: "Freezing rain", icon: "rain", wet: true },
  71: { label: "Light snow", icon: "snow", snowy: true, wet: true },
  73: { label: "Snow", icon: "snow", snowy: true, wet: true },
  75: { label: "Heavy snow", icon: "snow", snowy: true, wet: true },
  77: { label: "Snow grains", icon: "snow", snowy: true, wet: true },
  80: { label: "Light showers", icon: "showers", wet: true },
  81: { label: "Showers", icon: "showers", wet: true },
  82: { label: "Heavy showers", icon: "showers", wet: true },
  85: { label: "Snow showers", icon: "snow", snowy: true, wet: true },
  86: { label: "Heavy snow showers", icon: "snow", snowy: true, wet: true },
  95: { label: "Thunderstorm", icon: "thunder", wet: true },
  96: { label: "Thunderstorm with hail", icon: "thunder", wet: true },
  99: { label: "Thunderstorm with hail", icon: "thunder", wet: true },
};

const FALLBACK_CODE_INFO: WeatherCodeInfo = { label: "Cloudy", icon: "cloudy" };

export function weatherCodeInfo(code: number): WeatherCodeInfo {
  return WEATHER_CODES[code] ?? FALLBACK_CODE_INFO;
}

export function weatherCodeLabel(code: number): string {
  return weatherCodeInfo(code).label;
}

export function weatherIconKey(code: number): WeatherIconKey {
  return weatherCodeInfo(code).icon;
}

export function isSnowCode(code: number): boolean {
  return weatherCodeInfo(code).snowy === true;
}

export function isWetCode(code: number): boolean {
  return weatherCodeInfo(code).wet === true;
}

export type CurrentModeInput = {
  tempC: number;
  feelsLikeC: number;
  code: number;
  windKph: number;
  precipMm?: number;
  precipProb?: number;
};

export function deriveCurrentMode(input: CurrentModeInput): WeatherMode {
  const { tempC, feelsLikeC, code, windKph } = input;
  const precipProb =
    typeof input.precipProb === "number" && Number.isFinite(input.precipProb)
      ? input.precipProb
      : (input.precipMm ?? 0) >= 0.2
        ? 100
        : 0;
  if (feelsLikeC <= COLD_FEELS_LIKE_C) return "cold";
  if (isSnowCode(code)) return "cold";
  if (tempC <= COLD_TEMP_C && windKph >= COLD_WIND_KPH) return "cold";
  if (feelsLikeC >= WARM_FEELS_LIKE_C && precipProb < WARM_MAX_PRECIP_PROB) return "warm";
  return "mild";
}

export type DailyModeInput = {
  maxC: number;
  minC: number;
  code: number;
  precipProb: number;
  windKph?: number;
};

export function deriveDailyMode(input: DailyModeInput): WeatherMode {
  const { maxC, minC, code, precipProb } = input;
  if (minC <= DAILY_COLD_MIN_C || maxC <= DAILY_COLD_MAX_C || isSnowCode(code)) return "cold";
  if (maxC >= DAILY_WARM_MAX_C && precipProb < DAILY_WARM_MAX_PRECIP_PROB) return "warm";
  return "mild";
}

export function weatherModeLabel(mode: WeatherMode): string {
  if (mode === "cold") return "Cold";
  if (mode === "mild") return "Mild";
  return "Warm";
}

export function weatherModeAdvice(mode: WeatherMode, wet = false): string {
  if (mode === "cold") {
    return wet
      ? "Cold and wet — layers are recommended; the outfit engine will add a jacket where the rules allow."
      : "Cold — layers are recommended; the outfit engine will add a jacket where the rules allow.";
  }
  if (mode === "mild") {
    return wet
      ? "Mild with showers — light layers optional; a shower-resistant layer helps."
      : "Mild — light layers optional.";
  }
  return "Warm — layers dropped where possible.";
}

export function localIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatDayLabel(isoDate: string, todayIso: string = localIsoDate()): string {
  if (isoDate === todayIso) return "Today";
  if (isoDate === addDaysToIso(todayIso, 1)) return "Tomorrow";
  const dt = isoToUtcDate(isoDate);
  const key = DAY_KEYS[(dt.getUTCDay() + 6) % 7];
  return `${DAY_SHORT[key]} ${dt.getUTCDate()}`;
}

export function formatTemp(c: number): string {
  return `${Math.round(c)}°C`;
}

export function formatTempValue(c: number): string {
  return `${Math.round(c)}°`;
}

export function formatWind(kph: number): string {
  return `${Math.round(kph)} km/h`;
}

export function formatPrecipProb(prob: number): string {
  return `${Math.round(prob)}%`;
}

export function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(date);
  return `Updated ${time}`;
}

export function coordsLabel(lat: number, lon: number): string {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lon).toFixed(2)}°${ew}`;
}

export function locationLabel(location: GeoLocation | null | undefined): string {
  if (!location) return DEFAULT_LOCATION.label;
  const label = location.label?.trim();
  return label ? label : coordsLabel(location.lat, location.lon);
}

export function sameLocation(
  a: Pick<GeoLocation, "lat" | "lon"> | null | undefined,
  b: Pick<GeoLocation, "lat" | "lon"> | null | undefined,
  tolerance = 0.01,
): boolean {
  if (!a || !b) return false;
  return Math.abs(a.lat - b.lat) <= tolerance && Math.abs(a.lon - b.lon) <= tolerance;
}

export function buildOpenMeteoUrl(
  location: Pick<GeoLocation, "lat" | "lon">,
  forecastDays = 7,
): string {
  const params = new URLSearchParams({
    latitude: location.lat.toFixed(4),
    longitude: location.lon.toFixed(4),
    current: OPEN_METEO_CURRENT_FIELDS,
    daily: OPEN_METEO_DAILY_FIELDS,
    timezone: "auto",
    forecast_days: String(forecastDays),
  });
  return `${OPEN_METEO_ENDPOINT}?${params.toString()}`;
}

function requireNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Weather service response is missing ${field}.`);
  }
  return value;
}

function optionalNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

type OpenMeteoPayload = {
  current?: Record<string, unknown>;
  daily?: Record<string, unknown>;
};

export function parseOpenMeteoResponse(
  payload: unknown,
  location: GeoLocation,
  now: Date = new Date(),
): LiveWeatherSnapshot {
  if (!payload || typeof payload !== "object") {
    throw new Error("Weather service returned an empty response.");
  }
  const data = payload as OpenMeteoPayload;
  const cur = data.current;
  const daily = data.daily;
  if (!cur || typeof cur !== "object") {
    throw new Error("Weather service response is missing current conditions.");
  }
  if (!daily || typeof daily !== "object") {
    throw new Error("Weather service response is missing the daily forecast.");
  }

  const tempC = requireNumber(cur.temperature_2m, "current temperature");
  const feelsLikeC = requireNumber(cur.apparent_temperature, "apparent temperature");
  const code = requireNumber(cur.weather_code, "current weather code");
  const windKph = requireNumber(cur.wind_speed_10m, "current wind speed");
  const precipMm = optionalNumber(cur.precipitation, 0);
  const isDay = cur.is_day === 1 || cur.is_day === true;

  const times = daily.time;
  const codes = daily.weather_code;
  const maxes = daily.temperature_2m_max;
  const mins = daily.temperature_2m_min;
  const probs = daily.precipitation_probability_max;
  const winds = daily.wind_speed_10m_max;
  const sunrises = daily.sunrise;
  const sunsets = daily.sunset;

  if (!Array.isArray(times) || times.length === 0) {
    throw new Error("Weather service response has no forecast days.");
  }
  const length = times.length;
  const series: Array<[string, unknown]> = [
    ["weather_code", codes],
    ["temperature_2m_max", maxes],
    ["temperature_2m_min", mins],
    ["precipitation_probability_max", probs],
    ["wind_speed_10m_max", winds],
  ];
  for (const [name, seriesValue] of series) {
    if (!Array.isArray(seriesValue) || seriesValue.length !== length) {
      throw new Error(`Weather service response has an invalid daily ${name} series.`);
    }
  }

  const todayIso = typeof times[0] === "string" ? times[0] : localIsoDate(now);
  const dailyEntries: DailyWeather[] = times.map((rawIso, index) => {
    const isoDate = String(rawIso);
    const dayCode = requireNumber((codes as unknown[])[index], "daily weather code");
    const maxC = requireNumber((maxes as unknown[])[index], "daily maximum temperature");
    const minC = requireNumber((mins as unknown[])[index], "daily minimum temperature");
    const precipProb = optionalNumber((probs as unknown[])[index], 0);
    const dayWind = optionalNumber((winds as unknown[])[index], 0);
    const info = weatherCodeInfo(dayCode);
    return {
      isoDate,
      dayLabel: formatDayLabel(isoDate, todayIso),
      code: dayCode,
      label: info.label,
      icon: info.icon,
      maxC,
      minC,
      precipProb,
      windKph: dayWind,
      sunrise: Array.isArray(sunrises) && typeof sunrises[index] === "string" ? sunrises[index] : undefined,
      sunset: Array.isArray(sunsets) && typeof sunsets[index] === "string" ? sunsets[index] : undefined,
      mode: deriveDailyMode({ maxC, minC, code: dayCode, precipProb, windKph: dayWind }),
    };
  });

  const today = dailyEntries[0];
  const currentInfo = weatherCodeInfo(code);
  const current: CurrentWeather = {
    tempC,
    feelsLikeC,
    code,
    label: currentInfo.label,
    icon: currentInfo.icon,
    windKph,
    precipMm,
    isDay,
    mode: deriveCurrentMode({
      tempC,
      feelsLikeC,
      code,
      windKph,
      precipMm,
      precipProb: today?.precipProb,
    }),
  };

  return {
    fetchedAt: now.toISOString(),
    location: { ...location },
    current,
    daily: dailyEntries,
  };
}

export function isLiveWeatherSnapshot(value: unknown): value is LiveWeatherSnapshot {
  if (!value || typeof value !== "object") return false;
  const snap = value as Partial<LiveWeatherSnapshot>;
  if (typeof snap.fetchedAt !== "string" || Number.isNaN(Date.parse(snap.fetchedAt))) return false;
  const loc = snap.location;
  if (
    !loc ||
    typeof loc !== "object" ||
    typeof loc.lat !== "number" ||
    !Number.isFinite(loc.lat) ||
    typeof loc.lon !== "number" ||
    !Number.isFinite(loc.lon) ||
    typeof loc.label !== "string"
  ) {
    return false;
  }
  const cur = snap.current;
  if (
    !cur ||
    typeof cur !== "object" ||
    typeof cur.tempC !== "number" ||
    typeof cur.feelsLikeC !== "number" ||
    typeof cur.code !== "number" ||
    typeof cur.windKph !== "number" ||
    (cur.mode !== "cold" && cur.mode !== "mild" && cur.mode !== "warm")
  ) {
    return false;
  }
  if (!Array.isArray(snap.daily)) return false;
  return snap.daily.every(
    (day) =>
      day &&
      typeof day === "object" &&
      typeof day.isoDate === "string" &&
      typeof day.maxC === "number" &&
      typeof day.minC === "number" &&
      (day.mode === "cold" || day.mode === "mild" || day.mode === "warm"),
  );
}

export function isSnapshotFresh(
  snapshot: LiveWeatherSnapshot | null | undefined,
  nowMs: number = Date.now(),
  ttlMs: number = WEATHER_CACHE_TTL_MS,
): boolean {
  if (!snapshot) return false;
  const fetchedMs = Date.parse(snapshot.fetchedAt);
  if (!Number.isFinite(fetchedMs)) return false;
  const age = nowMs - fetchedMs;
  return age >= -60_000 && age < ttlMs;
}

export function todayIsoForSnapshot(
  snapshot: LiveWeatherSnapshot | null | undefined,
  now: Date = new Date(),
): string {
  if (snapshot && isSnapshotFresh(snapshot, now.getTime()) && snapshot.daily[0]?.isoDate) {
    return snapshot.daily[0].isoDate;
  }
  return localIsoDate(now);
}

export function weatherModeForDate(
  snapshot: LiveWeatherSnapshot | null | undefined,
  isoDate: string | null | undefined,
  fallback: WeatherMode = "mild",
): WeatherMode {
  if (!snapshot || !isoDate) return fallback;
  const todayIso = snapshot.daily[0]?.isoDate ?? localIsoDate(new Date(snapshot.fetchedAt));
  if (isoDate === todayIso) return snapshot.current.mode;
  const day = snapshot.daily.find((entry) => entry.isoDate === isoDate);
  return day ? day.mode : fallback;
}

function getStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readCachedWeather(): LiveWeatherSnapshot | null {
  const store = getStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isLiveWeatherSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCachedWeather(snapshot: LiveWeatherSnapshot): void {
  const store = getStorage();
  if (!store) return;
  try {
    store.setItem(WEATHER_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Storage can be unavailable or full; live weather still works in memory.
  }
}

export function clearCachedWeather(): void {
  const store = getStorage();
  if (!store) return;
  try {
    store.removeItem(WEATHER_CACHE_KEY);
  } catch {
    // ignore
  }
}

export function readSavedLocation(): GeoLocation | null {
  const store = getStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(LOCATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GeoLocation>;
    if (
      typeof parsed.lat !== "number" ||
      !Number.isFinite(parsed.lat) ||
      parsed.lat < -90 ||
      parsed.lat > 90 ||
      typeof parsed.lon !== "number" ||
      !Number.isFinite(parsed.lon) ||
      parsed.lon < -180 ||
      parsed.lon > 180
    ) {
      return null;
    }
    const source: GeoSource =
      parsed.source === "geolocation" || parsed.source === "default" || parsed.source === "manual"
        ? parsed.source
        : "manual";
    const label = typeof parsed.label === "string" && parsed.label.trim() ? parsed.label.trim() : coordsLabel(parsed.lat, parsed.lon);
    return { lat: parsed.lat, lon: parsed.lon, label, source };
  } catch {
    return null;
  }
}

export function saveLocation(location: GeoLocation): void {
  const store = getStorage();
  if (!store) return;
  try {
    store.setItem(LOCATION_STORAGE_KEY, JSON.stringify(location));
  } catch {
    // ignore
  }
}

export function clearSavedLocation(): void {
  const store = getStorage();
  if (!store) return;
  try {
    store.removeItem(LOCATION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function geolocationPermissionState(): Promise<PermissionState | "unsupported"> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return "unsupported";
  try {
    if (!navigator.permissions?.query) return "prompt";
    const status = await navigator.permissions.query({ name: "geolocation" as PermissionName });
    return status.state;
  } catch {
    return "prompt";
  }
}

export function requestGeolocation(timeoutMs: number = GEOLOCATION_TIMEOUT_MS): Promise<GeoLocation> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Location isn't available in this browser. Showing London instead."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Math.round(position.coords.latitude * 10_000) / 10_000;
        const lon = Math.round(position.coords.longitude * 10_000) / 10_000;
        resolve({ lat, lon, label: "Your location", source: "geolocation" });
      },
      (error) => {
        if (error.code === 1) {
          reject(new Error("Location permission was denied. Showing London instead."));
        } else if (error.code === 3) {
          reject(new Error("Location request timed out. Showing London instead."));
        } else {
          reject(new Error("Couldn't determine your location. Showing London instead."));
        }
      },
      {
        enableHighAccuracy: false,
        timeout: timeoutMs,
        maximumAge: 10 * 60 * 1000,
      },
    );
  });
}

export type FetchWeatherOptions = {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: Date;
  forecastDays?: number;
};

function abortError(): Error {
  const error = new Error("Weather request was cancelled.");
  error.name = "AbortError";
  return error;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export async function fetchLiveWeather(
  location: GeoLocation,
  options: FetchWeatherOptions = {},
): Promise<LiveWeatherSnapshot> {
  const {
    signal,
    timeoutMs = WEATHER_FETCH_TIMEOUT_MS,
    fetchImpl = fetch,
    now = new Date(),
    forecastDays = 7,
  } = options;

  if (signal?.aborted) throw abortError();

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const url = buildOpenMeteoUrl(location, forecastDays);
    let response: Response;
    try {
      response = await fetchImpl(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
    } catch (error) {
      if (signal?.aborted) throw abortError();
      if (timedOut) {
        throw new Error("The weather service took too long to respond. Check your connection and try again.");
      }
      throw new Error("Couldn't reach the weather service. Check your connection and try again.");
    }
    if (!response.ok) {
      throw new Error(`The weather service returned an error (${response.status}). Try again in a moment.`);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new Error("The weather service returned an unreadable response.");
    }
    return parseOpenMeteoResponse(payload, location, now);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}
