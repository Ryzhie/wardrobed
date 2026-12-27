import type { ConstraintPack, DayKey, DayType, RuleId, RuleSet } from "../types";

export const DAY_KEYS: DayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export const DEFAULT_SCHEDULE: Record<DayKey, DayType> = {
  mon: "formal",
  tue: "formal",
  wed: "smart",
  thu: "smart",
  fri: "smart",
  sat: "weekend",
  sun: "weekend",
};

export const SMART_WEEK_SCHEDULE: Record<DayKey, DayType> = {
  mon: "smart",
  tue: "smart",
  wed: "smart",
  thu: "smart",
  fri: "smart",
  sat: "weekend",
  sun: "weekend",
};

export const WEEKEND_SCHEDULE: Record<DayKey, DayType> = {
  mon: "weekend",
  tue: "weekend",
  wed: "weekend",
  thu: "weekend",
  fri: "weekend",
  sat: "weekend",
  sun: "weekend",
};

export const RULE_IDS: RuleId[] = [
  "shirtShorts",
  "layersOverShorts",
  "joggersSmartTops",
  "hoodieTrousers",
  "warmthCap",
  "noTieCasual",
  "coldNoShorts",
  "formalDayRules",
  "smartDayRules",
  "tiesOnFormalDays",
  "tieRules",
  "uniformSafeOnly",
  "uniformLayerRules",
  "smartCasualRules",
];

export const RULE_META: Record<RuleId, { label: string; description: string }> = {
  shirtShorts: {
    label: "No shirt with shorts",
    description: "A collared shirt and shorts don't mix.",
  },
  layersOverShorts: {
    label: "No layers over shorts",
    description: "Skip jackets, hoodies and jumpers when wearing shorts.",
  },
  joggersSmartTops: {
    label: "No joggers with smart tops",
    description: "Joggers stay casual — no shirts, polos or jumpers.",
  },
  hoodieTrousers: {
    label: "No hoodies with trousers",
    description: "A hoodie or track jacket clashes with trousers and smart tops.",
  },
  warmthCap: {
    label: "Warmth cap",
    description: "Cap the combined warmth of the top and visible layers.",
  },
  noTieCasual: {
    label: "No ties at home or out",
    description: "Ties only appear in the dress-code slot.",
  },
  coldNoShorts: {
    label: "No shorts in cold weather",
    description: "Block shorts when the weather mode is cold.",
  },
  formalDayRules: {
    label: "Formal day rules",
    description: "Formal days need formal trousers and a collared formal shirt.",
  },
  smartDayRules: {
    label: "Smart-casual day rules",
    description: "Smart days need smart trousers with a collared shirt, polo or jumper.",
  },
  tiesOnFormalDays: {
    label: "Ties on formal days",
    description: "Require a tie on formal days; turn off to make it optional.",
  },
  tieRules: {
    label: "Tie rules",
    description: "No tie with patterned shirts; on smart days only a plain tie with a plain shirt and no layer.",
  },
  uniformSafeOnly: {
    label: "Uniform-safe pieces only",
    description: "The dress-code slot only uses pieces tagged uniform-safe.",
  },
  uniformLayerRules: {
    label: "Uniform layer rules",
    description: "Only uniform-safe layers; midlayers only over a shirt.",
  },
  smartCasualRules: {
    label: "Smart-casual pieces only",
    description: "Smart-casual days use smart tops, smart bottoms and smart layers; no ties.",
  },
};

export const DEFAULT_PACKS: ConstraintPack[] = [
  {
    id: "uniform",
    name: "School uniform",
    description:
      "Formal and smart-casual weekday dress code: uniform-safe pieces, ties on formal days, uniform layer rules and the weekday schedule.",
    enabled: true,
    builtin: true,
    scope: "dress",
    rules: {
      formalDayRules: true,
      smartDayRules: true,
      tiesOnFormalDays: true,
      tieRules: true,
      uniformSafeOnly: true,
      uniformLayerRules: true,
    },
    schedule: { ...DEFAULT_SCHEDULE },
  },
  {
    id: "smart",
    name: "Smart casual",
    description:
      "Smart-casual weekday dress code when School uniform is off: collared shirts, polos or jumpers with smart trousers or dark denim, no ties.",
    enabled: true,
    builtin: true,
    scope: "dress",
    rules: {
      smartCasualRules: true,
    },
  },
  {
    id: "casual",
    name: "Casual",
    description:
      "Everyday rules for home and out looks: no layers over shorts, no shirts with shorts, no joggers with smart tops, no hoodies with trousers and a warmth cap.",
    enabled: true,
    builtin: true,
    scope: "everyday",
    rules: {
      shirtShorts: true,
      layersOverShorts: true,
      joggersSmartTops: true,
      hoodieTrousers: true,
      warmthCap: true,
      noTieCasual: true,
      coldNoShorts: false,
    },
    warmthCap: 10,
  },
];

export function defaultPacks(): ConstraintPack[] {
  return DEFAULT_PACKS.map((pack) => ({
    ...pack,
    rules: { ...pack.rules },
    schedule: pack.schedule ? { ...pack.schedule } : undefined,
  }));
}

function normalizeSchedule(value: unknown, fallback: Record<DayKey, DayType>): Record<DayKey, DayType> {
  const out = { ...fallback };
  if (!value || typeof value !== "object") return out;
  for (const key of DAY_KEYS) {
    const raw = (value as Record<string, unknown>)[key];
    if (raw === "formal" || raw === "smart" || raw === "weekend") out[key] = raw;
  }
  return out;
}

/** Merge stored packs over the built-in defaults, keeping only known ids/rules. */
export function normalizePacks(value: unknown): ConstraintPack[] {
  const defaults = defaultPacks();
  if (!Array.isArray(value)) return defaults;
  const stored = new Map<string, Partial<ConstraintPack>>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const pack = raw as Partial<ConstraintPack>;
    if (typeof pack.id === "string") stored.set(pack.id, pack);
  }
  return defaults.map((pack) => {
    const saved = stored.get(pack.id);
    if (!saved) return pack;
    const rules: Partial<Record<RuleId, boolean>> = { ...pack.rules };
    if (saved.rules && typeof saved.rules === "object") {
      for (const id of RULE_IDS) {
        const flag = (saved.rules as Record<string, unknown>)[id];
        if (typeof flag === "boolean") rules[id] = flag;
      }
    }
    const warmthCap =
      typeof saved.warmthCap === "number" && Number.isFinite(saved.warmthCap)
        ? Math.max(6, Math.min(20, Math.round(saved.warmthCap)))
        : pack.warmthCap;
    return {
      ...pack,
      enabled: typeof saved.enabled === "boolean" ? saved.enabled : pack.enabled,
      rules,
      warmthCap,
      schedule: pack.schedule ? normalizeSchedule(saved.schedule, pack.schedule) : undefined,
    };
  });
}

/** Resolve the active packs into the effective rule set the engine reads. */
export function resolveRules(packs: ConstraintPack[] | undefined): RuleSet {
  const list = normalizePacks(packs);
  const byId = Object.fromEntries(list.map((pack) => [pack.id, pack]));
  const uniform = byId.uniform;
  const smart = byId.smart;
  const casual = byId.casual;
  const rules = {} as Record<RuleId, boolean>;
  for (const id of RULE_IDS) {
    rules[id] = list.some((pack) => pack.enabled && pack.rules[id] === true);
  }
  const dressPack: "uniform" | "smart" | null = uniform?.enabled ? "uniform" : smart?.enabled ? "smart" : null;
  const schedule =
    dressPack === "uniform"
      ? normalizeSchedule(uniform?.schedule, DEFAULT_SCHEDULE)
      : dressPack === "smart"
        ? { ...SMART_WEEK_SCHEDULE }
        : { ...WEEKEND_SCHEDULE };
  const warmthCapValue = Math.max(6, Math.min(20, Math.round(uniform?.warmthCap ?? casual?.warmthCap ?? 11)));
  return { ...rules, warmthCapValue, dressPack, schedule };
}

export function updatePack(
  packs: ConstraintPack[] | undefined,
  id: string,
  patch: Partial<ConstraintPack>,
): ConstraintPack[] {
  return normalizePacks(packs).map((pack) => (pack.id === id ? { ...pack, ...patch } : pack));
}

export function togglePackRule(
  packs: ConstraintPack[] | undefined,
  packId: string,
  ruleId: RuleId,
  enabled: boolean,
): ConstraintPack[] {
  return normalizePacks(packs).map((pack) =>
    pack.id === packId ? { ...pack, rules: { ...pack.rules, [ruleId]: enabled } } : pack,
  );
}

export function setPackSchedule(
  packs: ConstraintPack[] | undefined,
  packId: string,
  day: DayKey,
  dayType: DayType,
): ConstraintPack[] {
  return normalizePacks(packs).map((pack) =>
    pack.id === packId && pack.schedule
      ? { ...pack, schedule: { ...pack.schedule, [day]: dayType } }
      : pack,
  );
}

export function packRules(pack: ConstraintPack): RuleId[] {
  return RULE_IDS.filter((id) => pack.rules[id] !== undefined);
}

export function activePackNames(rules: RuleSet): string[] {
  const names: string[] = [];
  if (rules.dressPack === "uniform") names.push("School uniform");
  if (rules.smartCasualRules) names.push("Smart casual");
  if (rules.shirtShorts || rules.layersOverShorts || rules.joggersSmartTops || rules.hoodieTrousers || rules.warmthCap) {
    names.push("Casual");
  }
  return names;
}
