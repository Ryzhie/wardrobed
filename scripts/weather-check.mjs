#!/usr/bin/env node
// Validates src/lib/weather.ts: unit checks for mode mapping + helpers, then live Open-Meteo fetches.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(root, "src/lib/weather.ts");

const bundle = await build({
  entryPoints: [entry],
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  write: false,
  logLevel: "silent",
});
const code = bundle.outputFiles[0].text;
const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

const failures = [];
let checks = 0;

function check(name, condition, detail = "") {
  checks += 1;
  if (condition) {
    console.log(`PASS ${name}${detail ? ` :: ${detail}` : ""}`);
  } else {
    failures.push(`${name}${detail ? ` :: ${detail}` : ""}`);
    console.log(`FAIL ${name}${detail ? ` :: ${detail}` : ""}`);
  }
}

function eq(name, actual, expected) {
  check(name, Object.is(actual, expected), `got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
}

function throws(fn) {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

// ---------- thresholds + mode mapping ----------

eq("threshold cold feels-like", mod.WEATHER_THRESHOLDS.current.coldFeelsLikeC, 9);
eq("threshold cold temp", mod.WEATHER_THRESHOLDS.current.coldTempC, 12);
eq("threshold cold wind", mod.WEATHER_THRESHOLDS.current.coldWindKph, 25);
eq("threshold warm feels-like", mod.WEATHER_THRESHOLDS.current.warmFeelsLikeC, 20);
eq("threshold warm precip", mod.WEATHER_THRESHOLDS.current.warmMaxPrecipProb, 50);
eq("threshold daily cold min", mod.WEATHER_THRESHOLDS.daily.coldMinC, 5);
eq("threshold daily cold max", mod.WEATHER_THRESHOLDS.daily.coldMaxC, 10);
eq("threshold daily warm max", mod.WEATHER_THRESHOLDS.daily.warmMaxC, 20);
eq("threshold daily warm precip", mod.WEATHER_THRESHOLDS.daily.warmMaxPrecipProb, 50);

eq(
  "current: feels-like 9 is cold",
  mod.deriveCurrentMode({ tempC: 10, feelsLikeC: 9, code: 0, windKph: 5 }),
  "cold",
);
eq(
  "current: feels-like 9.1, calm, 15C is mild",
  mod.deriveCurrentMode({ tempC: 15, feelsLikeC: 9.1, code: 0, windKph: 5 }),
  "mild",
);
eq(
  "current: 12C with 25 km/h wind is cold",
  mod.deriveCurrentMode({ tempC: 12, feelsLikeC: 15, code: 2, windKph: 25 }),
  "cold",
);
eq(
  "current: 12.1C with 25 km/h wind is mild",
  mod.deriveCurrentMode({ tempC: 12.1, feelsLikeC: 15, code: 2, windKph: 25 }),
  "mild",
);
eq(
  "current: snow is cold even when mild",
  mod.deriveCurrentMode({ tempC: 15, feelsLikeC: 15, code: 71, windKph: 5 }),
  "cold",
);
eq(
  "current: feels-like 20 with 49% rain is warm",
  mod.deriveCurrentMode({ tempC: 22, feelsLikeC: 20, code: 1, windKph: 8, precipProb: 49 }),
  "warm",
);
eq(
  "current: feels-like 20 with 50% rain is mild",
  mod.deriveCurrentMode({ tempC: 22, feelsLikeC: 20, code: 1, windKph: 8, precipProb: 50 }),
  "mild",
);
eq(
  "current: feels-like 19.9 is mild",
  mod.deriveCurrentMode({ tempC: 22, feelsLikeC: 19.9, code: 0, windKph: 8, precipProb: 0 }),
  "mild",
);
eq(
  "current: wet precipMm blocks warm when no precipProb",
  mod.deriveCurrentMode({ tempC: 24, feelsLikeC: 24, code: 61, windKph: 8, precipMm: 0.6 }),
  "mild",
);
eq(
  "current: dry precipMm allows warm when no precipProb",
  mod.deriveCurrentMode({ tempC: 24, feelsLikeC: 24, code: 0, windKph: 8, precipMm: 0 }),
  "warm",
);

eq("daily: min 5 is cold", mod.deriveDailyMode({ maxC: 11, minC: 5, code: 3, precipProb: 10 }), "cold");
eq("daily: min 5.1 max 11 is mild", mod.deriveDailyMode({ maxC: 11, minC: 5.1, code: 3, precipProb: 10 }), "mild");
eq("daily: max 10 is cold", mod.deriveDailyMode({ maxC: 10, minC: 7, code: 3, precipProb: 10 }), "cold");
eq("daily: max 20 with 49% rain is warm", mod.deriveDailyMode({ maxC: 20, minC: 12, code: 1, precipProb: 49 }), "warm");
eq("daily: max 20 with 50% rain is mild", mod.deriveDailyMode({ maxC: 20, minC: 12, code: 1, precipProb: 50 }), "mild");
eq("daily: max 19.9 is mild", mod.deriveDailyMode({ maxC: 19.9, minC: 12, code: 0, precipProb: 0 }), "mild");
eq("daily: snow is cold", mod.deriveDailyMode({ maxC: 15, minC: 8, code: 73, precipProb: 20 }), "cold");

// ---------- WMO code mapping ----------

const codeCases = [
  [0, "clear"],
  [1, "partly-cloudy"],
  [2, "partly-cloudy"],
  [3, "cloudy"],
  [45, "fog"],
  [48, "fog"],
  [51, "drizzle"],
  [55, "drizzle"],
  [61, "rain"],
  [65, "rain"],
  [71, "snow"],
  [77, "snow"],
  [80, "showers"],
  [82, "showers"],
  [85, "snow"],
  [95, "thunder"],
  [99, "thunder"],
  [123, "cloudy"],
];
for (const [codeValue, icon] of codeCases) {
  eq(`code ${codeValue} icon`, mod.weatherIconKey(codeValue), icon);
  check(`code ${codeValue} label`, typeof mod.weatherCodeLabel(codeValue) === "string" && mod.weatherCodeLabel(codeValue).length > 0, mod.weatherCodeLabel(codeValue));
}
eq("mode label cold", mod.weatherModeLabel("cold"), "Cold");
eq("mode label mild", mod.weatherModeLabel("mild"), "Mild");
eq("mode label warm", mod.weatherModeLabel("warm"), "Warm");
check("advice cold mentions layers", /layers are recommended/i.test(mod.weatherModeAdvice("cold")));
check("advice cold wet mentions jacket", /jacket/i.test(mod.weatherModeAdvice("cold", true)));
check("advice mild mentions light layers", /light layers optional/i.test(mod.weatherModeAdvice("mild")));
check("advice warm mentions layers dropped", /layers dropped/i.test(mod.weatherModeAdvice("warm")));

// ---------- helpers + fake snapshot ----------

const fakeSnapshot = {
  fetchedAt: "2026-12-27T09:00:00.000Z",
  location: { lat: 51.5074, lon: -0.1278, label: "London", source: "default" },
  current: {
    tempC: 6,
    feelsLikeC: 3,
    code: 63,
    label: "Rain",
    icon: "rain",
    windKph: 18,
    precipMm: 1.2,
    isDay: true,
    mode: "cold",
  },
  daily: [
    { isoDate: "2026-12-27", dayLabel: "Today", code: 63, label: "Rain", icon: "rain", maxC: 11, minC: 5.5, precipProb: 80, windKph: 20, mode: "mild" },
    { isoDate: "2026-12-28", dayLabel: "Tomorrow", code: 0, label: "Clear sky", icon: "clear", maxC: 22, minC: 12, precipProb: 10, windKph: 8, mode: "warm" },
    { isoDate: "2026-12-29", dayLabel: "Tue 29", code: 3, label: "Overcast", icon: "cloudy", maxC: 8, minC: 2, precipProb: 30, windKph: 12, mode: "cold" },
  ],
};

eq("weatherModeForDate today uses current mode", mod.weatherModeForDate(fakeSnapshot, "2026-12-27", "mild"), "cold");
eq("weatherModeForDate tomorrow uses daily mode", mod.weatherModeForDate(fakeSnapshot, "2026-12-28", "mild"), "warm");
eq("weatherModeForDate cold day", mod.weatherModeForDate(fakeSnapshot, "2026-12-29", "mild"), "cold");
eq("weatherModeForDate unknown date falls back", mod.weatherModeForDate(fakeSnapshot, "2027-01-05", "mild"), "mild");
eq("weatherModeForDate null snapshot falls back", mod.weatherModeForDate(null, "2026-12-27", "warm"), "warm");
eq("weatherModeForDate empty date falls back", mod.weatherModeForDate(fakeSnapshot, "", "warm"), "warm");

eq("formatDayLabel today", mod.formatDayLabel("2026-12-27", "2026-12-27"), "Today");
eq("formatDayLabel tomorrow", mod.formatDayLabel("2026-12-28", "2026-12-27"), "Tomorrow");
eq("formatDayLabel later", mod.formatDayLabel("2026-12-29", "2026-12-27"), "Tue 29");
eq("formatTemp rounds", mod.formatTemp(5.6), "6°C");
eq("formatTempValue rounds", mod.formatTempValue(-0.4), "0°");
eq("formatWind", mod.formatWind(19.4), "19 km/h");
eq("formatPrecipProb", mod.formatPrecipProb(76.2), "76%");
eq("locationLabel uses label", mod.locationLabel({ lat: 51.5, lon: -0.1, label: "London", source: "default" }), "London");
eq(
  "locationLabel falls back to coords",
  mod.locationLabel({ lat: 51.5, lon: -0.1, label: "  ", source: "manual" }),
  "51.50°N, 0.10°W",
);
eq("sameLocation within tolerance", mod.sameLocation({ lat: 51.5074, lon: -0.1278 }, { lat: 51.5075, lon: -0.1279 }), true);
eq("sameLocation outside tolerance", mod.sameLocation({ lat: 51.5074, lon: -0.1278 }, { lat: 51.52, lon: -0.1278 }), false);

const url = mod.buildOpenMeteoUrl(mod.DEFAULT_LOCATION);
check("url endpoint", url.startsWith("https://api.open-meteo.com/v1/forecast?"));
check("url latitude", url.includes("latitude=51.5074"));
check("url longitude", url.includes("longitude=-0.1278"));
check("url current fields", url.includes("apparent_temperature") && url.includes("is_day"));
check("url daily fields", url.includes("precipitation_probability_max") && url.includes("sunrise") && url.includes("sunset"));
check("url timezone auto", url.includes("timezone=auto"));
check("url forecast days", url.includes("forecast_days=7"));

// ---------- response parsing ----------

const fakePayload = {
  current: {
    temperature_2m: 5.8,
    apparent_temperature: 2.6,
    precipitation: 0,
    weather_code: 0,
    wind_speed_10m: 11.9,
    is_day: 0,
  },
  daily: {
    time: ["2026-12-27", "2026-12-28"],
    weather_code: [3, 63],
    temperature_2m_max: [11, 10.6],
    temperature_2m_min: [5.5, 6.4],
    precipitation_probability_max: [4, 76],
    wind_speed_10m_max: [19.1, 18.7],
    sunrise: ["2026-12-27T08:05", "2026-12-28T08:06"],
    sunset: ["2026-12-27T15:57", "2026-12-28T15:58"],
  },
};
const parsed = mod.parseOpenMeteoResponse(fakePayload, mod.DEFAULT_LOCATION, new Date("2026-12-27T03:15:00Z"));
eq("parse current temp", parsed.current.tempC, 5.8);
eq("parse current feels-like", parsed.current.feelsLikeC, 2.6);
eq("parse current isDay false", parsed.current.isDay, false);
eq("parse current mode cold", parsed.current.mode, "cold");
eq("parse current icon clear", parsed.current.icon, "clear");
eq("parse daily length", parsed.daily.length, 2);
eq("parse daily first label Today", parsed.daily[0].dayLabel, "Today");
eq("parse daily first mode mild", parsed.daily[0].mode, "mild");
eq("parse daily second mode mild", parsed.daily[1].mode, "mild");
eq("parse daily sunrise", parsed.daily[0].sunrise, "2026-12-27T08:05");
eq("parse fetchedAt", parsed.fetchedAt, "2026-12-27T03:15:00.000Z");
check("parse rejects missing current", throws(() => mod.parseOpenMeteoResponse({ daily: fakePayload.daily }, mod.DEFAULT_LOCATION)));
check("parse rejects missing daily", throws(() => mod.parseOpenMeteoResponse({ current: fakePayload.current }, mod.DEFAULT_LOCATION)));
check(
  "parse rejects mismatched series",
  throws(() =>
    mod.parseOpenMeteoResponse(
      { current: fakePayload.current, daily: { ...fakePayload.daily, time: ["2026-12-27"] } },
      mod.DEFAULT_LOCATION,
    ),
  ),
);
check(
  "parse rejects non-numeric temperature",
  throws(() =>
    mod.parseOpenMeteoResponse(
      { current: { ...fakePayload.current, temperature_2m: "warm" }, daily: fakePayload.daily },
      mod.DEFAULT_LOCATION,
    ),
  ),
);
check("isLiveWeatherSnapshot accepts parsed", mod.isLiveWeatherSnapshot(parsed));
check("isLiveWeatherSnapshot rejects junk", !mod.isLiveWeatherSnapshot({ hello: "world" }));

// ---------- cache + saved location (fake localStorage) ----------

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => {
    store.set(key, String(value));
  },
  removeItem: (key) => {
    store.delete(key);
  },
  clear: () => store.clear(),
  key: (index) => Array.from(store.keys())[index] ?? null,
  get length() {
    return store.size;
  },
};
mod.writeCachedWeather(parsed);
const cached = mod.readCachedWeather();
check("cache round-trip", cached !== null && cached.current.tempC === 5.8 && cached.daily.length === 2);
check("cache fresh within TTL", mod.isSnapshotFresh(parsed, Date.parse(parsed.fetchedAt) + 10 * 60 * 1000));
check("cache stale after TTL", !mod.isSnapshotFresh(parsed, Date.parse(parsed.fetchedAt) + 31 * 60 * 1000));
mod.saveLocation({ lat: 40.7128, lon: -74.006, label: "New York", source: "manual" });
eq("saved location round-trip", mod.readSavedLocation()?.label, "New York");
mod.clearSavedLocation();
eq("saved location cleared", mod.readSavedLocation(), null);
mod.clearCachedWeather();
eq("cache cleared", mod.readCachedWeather(), null);
delete globalThis.localStorage;

// ---------- fetch error handling ----------

let httpError = false;
try {
  await mod.fetchLiveWeather(mod.DEFAULT_LOCATION, {
    fetchImpl: async () => new Response("nope", { status: 500 }),
  });
} catch (error) {
  httpError = error instanceof Error && /500/.test(error.message);
}
check("fetch surfaces HTTP errors", httpError);

let timedOut = false;
try {
  await mod.fetchLiveWeather(mod.DEFAULT_LOCATION, {
    timeoutMs: 60,
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
  });
} catch (error) {
  timedOut = error instanceof Error && /too long/.test(error.message);
}
check("fetch times out with readable error", timedOut);

// ---------- live Open-Meteo fetches ----------

const targets = [
  { name: "London", location: { lat: 51.5074, lon: -0.1278, label: "London", source: "default" } },
  { name: "New York", location: { lat: 40.7128, lon: -74.006, label: "New York", source: "manual" } },
  { name: "Sydney", location: { lat: -33.8688, lon: 151.2093, label: "Sydney", source: "manual" } },
];
const VALID_ICONS = new Set(["clear", "partly-cloudy", "cloudy", "fog", "drizzle", "rain", "showers", "snow", "thunder"]);
const VALID_MODES = new Set(["cold", "mild", "warm"]);

async function fetchWithRetry(location) {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await mod.fetchLiveWeather(location, { timeoutMs: 15_000 });
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw lastError;
}

for (const target of targets) {
  try {
    const snap = await fetchWithRetry(target.location);
    const label = target.name;
    check(`${label}: fetchedAt is ISO`, typeof snap.fetchedAt === "string" && !Number.isNaN(Date.parse(snap.fetchedAt)));
    check(
      `${label}: location echoed`,
      snap.location.label === target.location.label && snap.location.lat === target.location.lat && snap.location.lon === target.location.lon,
    );
    check(
      `${label}: current numbers finite`,
      [snap.current.tempC, snap.current.feelsLikeC, snap.current.windKph, snap.current.precipMm].every(Number.isFinite),
    );
    check(`${label}: current mode valid`, VALID_MODES.has(snap.current.mode), snap.current.mode);
    check(`${label}: current icon valid`, VALID_ICONS.has(snap.current.icon), snap.current.icon);
    check(`${label}: current label non-empty`, typeof snap.current.label === "string" && snap.current.label.length > 0, snap.current.label);
    check(`${label}: 7 daily entries`, snap.daily.length === 7, `got ${snap.daily.length}`);
    check(
      `${label}: daily dates ascending`,
      snap.daily.every((day, index) => index === 0 || day.isoDate > snap.daily[index - 1].isoDate),
    );
    check(`${label}: daily max >= min`, snap.daily.every((day) => day.maxC >= day.minC));
    check(`${label}: daily precip 0..100`, snap.daily.every((day) => day.precipProb >= 0 && day.precipProb <= 100));
    check(`${label}: daily modes valid`, snap.daily.every((day) => VALID_MODES.has(day.mode)));
    check(`${label}: daily icons valid`, snap.daily.every((day) => VALID_ICONS.has(day.icon)));
    check(
      `${label}: daily labels non-empty`,
      snap.daily.every((day) => typeof day.dayLabel === "string" && day.dayLabel.length > 0),
    );
    check(
      `${label}: weatherModeForDate matches snapshot`,
      snap.daily.every(
        (day) =>
          mod.weatherModeForDate(snap, day.isoDate, "mild") ===
          (day.isoDate === snap.daily[0].isoDate ? snap.current.mode : day.mode),
      ),
    );
    console.log(
      `\n${label} — ${snap.current.tempC}°C (feels ${snap.current.feelsLikeC}°C), ${snap.current.label}, wind ${snap.current.windKph} km/h, mode ${snap.current.mode}`,
    );
    for (const day of snap.daily.slice(0, 4)) {
      console.log(
        `  ${day.isoDate} ${day.dayLabel.padEnd(8)} ${day.label.padEnd(16)} ${Math.round(day.minC)}–${Math.round(day.maxC)}°C  rain ${day.precipProb}%  ${day.mode}`,
      );
    }
  } catch (error) {
    check(`${target.name}: live fetch`, false, error instanceof Error ? error.message : String(error));
  }
}

console.log(`\n${checks - failures.length}/${checks} checks passed`);
if (failures.length) {
  console.error("FAIL");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log("OK");
