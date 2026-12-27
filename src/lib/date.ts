import type { DayInfo, DayKey, DayType, OutfitSlot, WeatherMode } from "../types";

export const DAY_KEYS: DayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export const DAY_SHORT: Record<DayKey, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

export const DAY_LONG: Record<DayKey, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

/** Default weekday schedule (also the School uniform pack's default). */
export const DAY_TYPE: Record<DayKey, DayType> = {
  mon: "formal",
  tue: "formal",
  wed: "smart",
  thu: "smart",
  fri: "smart",
  sat: "weekend",
  sun: "weekend",
};

export const DAY_TYPE_LABEL: Record<DayType, string> = {
  formal: "Formal business attire",
  smart: "Smart casual",
  weekend: "Weekend mode",
};

export const DAY_TYPE_SHORT: Record<DayType, string> = {
  formal: "Formal",
  smart: "Smart casual",
  weekend: "Weekend",
};

export function dayTypeDescription(dayType: DayType, dressPack: "uniform" | "smart" | null = "uniform"): string {
  if (dayType === "formal") {
    return dressPack === "uniform"
      ? "School formal · formal trousers, a collared shirt and a tie."
      : "Formal day · formal trousers, a collared shirt and a tie.";
  }
  if (dayType === "smart") {
    return dressPack === "smart"
      ? "Smart casual · smart trousers or dark denim with a collared shirt, polo or jumper."
      : "School smart casual · smart trousers with a collared shirt, polo or smart plain jumper.";
  }
  return "No dress code. Relaxed pieces from the rest of your wardrobe.";
}

export function slotLabel(slot: OutfitSlot, dressPack: "uniform" | "smart" | null = "uniform"): string {
  if (slot === "home") return "At home";
  if (slot === "out") return "Out & about";
  return dressPack === "smart" ? "Smart casual" : "At school";
}

export function slotShort(slot: OutfitSlot, dressPack: "uniform" | "smart" | null = "uniform"): string {
  if (slot === "home") return "Home";
  if (slot === "out") return "Out";
  return dressPack === "smart" ? "Smart" : "School";
}

export function slotDescription(slot: OutfitSlot, dressPack: "uniform" | "smart" | null = "uniform"): string {
  if (slot === "home") return "Comfort-first clothes from your home pool.";
  if (slot === "out") return "Relaxed clothes from your out pool, styled for heading out.";
  return dressPack === "smart"
    ? "A smart-casual outfit from your smart pieces."
    : "A dress-code outfit from your uniform-safe pieces.";
}

export function getSlotsForDay(dayType: DayType): OutfitSlot[] {
  return dayType === "weekend" ? ["home", "out"] : ["home", "dress"];
}

const WEEKDAY_INDEX: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

export type LondonDate = {
  year: number;
  month: number;
  day: number;
  weekdayIndex: number;
  dayKey: DayKey;
  isoDate: string;
};

export function getLondonToday(now: Date = new Date()): LondonDate {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday = get("weekday");
  const weekdayIndex = WEEKDAY_INDEX[weekday] ?? 0;
  const day = Number(get("day"));
  const month = Number(get("month"));
  const year = Number(get("year"));
  return {
    year,
    month,
    day,
    weekdayIndex,
    dayKey: DAY_KEYS[weekdayIndex],
    isoDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

export function addDaysToIso(isoDate: string, offset: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function isoToUtcDate(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDateLabel(isoDate: string): string {
  const dt = isoToUtcDate(isoDate);
  const weekday = DAY_SHORT[DAY_KEYS[(dt.getUTCDay() + 6) % 7]];
  const month = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(dt);
  return `${weekday} ${dt.getUTCDate()} ${month}`;
}

export function formatLongDate(isoDate: string): string {
  const dt = isoToUtcDate(isoDate);
  const weekday = DAY_LONG[DAY_KEYS[(dt.getUTCDay() + 6) % 7]];
  const month = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(dt);
  return `${weekday} ${dt.getUTCDate()} ${month}`;
}

export function dayKeyForIso(isoDate: string): DayKey {
  const dt = isoToUtcDate(isoDate);
  return DAY_KEYS[(dt.getUTCDay() + 6) % 7];
}

export function getUpcomingDays(
  count = 7,
  today: LondonDate = getLondonToday(),
  schedule: Record<DayKey, DayType> = DAY_TYPE,
): DayInfo[] {
  const days: DayInfo[] = [];
  for (let i = 0; i < count; i++) {
    const iso = addDaysToIso(today.isoDate, i);
    const key = dayKeyForIso(iso);
    days.push({
      key,
      short: DAY_SHORT[key],
      long: DAY_LONG[key],
      type: schedule[key] ?? "weekend",
      dateLabel: formatDateLabel(iso),
      isoDate: iso,
      isToday: i === 0,
    });
  }
  return days;
}

export function getNextDressDay(
  today: LondonDate = getLondonToday(),
  schedule: Record<DayKey, DayType> = DAY_TYPE,
): DayInfo {
  const days = getUpcomingDays(8, today, schedule);
  return days.find((d) => d.type !== "weekend") ?? days[0];
}

export function getTodayInfo(
  today: LondonDate = getLondonToday(),
  schedule: Record<DayKey, DayType> = DAY_TYPE,
): DayInfo {
  return getUpcomingDays(1, today, schedule)[0];
}

export function getSeasonLabel(month: number): string {
  if (month === 12 || month <= 2) return "Winter";
  if (month >= 3 && month <= 5) return "Spring";
  if (month >= 6 && month <= 8) return "Summer";
  return "Autumn";
}

export function defaultWeatherForMonth(month: number): WeatherMode {
  if (month === 12 || month <= 2) return "cold";
  if (month >= 6 && month <= 8) return "warm";
  return "mild";
}

export function weatherLabel(weather: WeatherMode): string {
  if (weather === "cold") return "Cold";
  if (weather === "mild") return "Mild";
  return "Warm";
}

export function weatherDescription(weather: WeatherMode): string {
  if (weather === "cold") return "Layer up — winter commute";
  if (weather === "mild") return "Light layer optional";
  return "Keep it light — no heavy layers";
}

export function daysSince(isoDate: string | null | undefined, todayIso: string): number {
  if (!isoDate) return 999;
  const a = isoToUtcDate(isoDate).getTime();
  const b = isoToUtcDate(todayIso).getTime();
  return Math.max(0, Math.round((b - a) / 86_400_000));
}
