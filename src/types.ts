export type Category = "top" | "bottom" | "layer" | "accessory";

export type Subcategory =
  | "shirt"
  | "polo"
  | "jumper"
  | "sweatshirt"
  | "tshirt"
  | "longsleeve"
  | "trousers"
  | "jeans"
  | "joggers"
  | "shorts"
  | "jacket"
  | "hoodie"
  | "puffer"
  | "trackjacket"
  | "tie";

export type Formality = "formal" | "smart" | "casual";

export type ColorFamily =
  | "black"
  | "navy"
  | "white"
  | "grey"
  | "brown"
  | "beige"
  | "blue"
  | "teal"
  | "sage"
  | "rust"
  | "burgundy"
  | "red"
  | "orange"
  | "multi";

export type Pattern =
  | "plain"
  | "check"
  | "stripe"
  | "graphic"
  | "texture"
  | "colourblock"
  | "camo"
  | "speckle"
  | "watercolour";

/** Roles a piece can play inside the School uniform constraint pack. */
export type UniformRole = "formal" | "smart";

export type ItemContext = "home" | "out" | "dress";

export type UseType = "everyday" | "occasional";

export type ItemCondition = "like-new" | "good" | "worn";

export type WeatherMode = "cold" | "mild" | "warm";

export type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type DayType = "formal" | "smart" | "weekend";

/** Slots: home + out are everyday; "dress" is the weekday dress-code slot. */
export type OutfitSlot = "home" | "dress" | "out";

export type Fit = "tailored" | "straight" | "relaxed" | "wide" | "baggy" | "boxy" | "regular";

export type Fabric =
  | "poplin"
  | "oxford"
  | "knit"
  | "rib-knit"
  | "waffle-knit"
  | "fleece"
  | "jersey"
  | "twill"
  | "denim"
  | "chino"
  | "nylon"
  | "terry"
  | "poly";

export type StyleTag =
  | "classic"
  | "minimal"
  | "smart"
  | "preppy"
  | "heritage"
  | "street"
  | "sport"
  | "lounge"
  | "graphic"
  | "utility"
  | "statement";

export type Neckline =
  | "collar"
  | "polo"
  | "crew"
  | "quarter-zip"
  | "henley"
  | "hood"
  | "stand-collar"
  | "none";

export type Item = {
  id: string;
  n: number;
  name: string;
  shortName: string;
  image: string;
  category: Category;
  subcategory: Subcategory;
  color: ColorFamily;
  colorLabel: string;
  colorHex: string;
  secondaryHex?: string;
  pattern: Pattern;
  formality: Formality;
  /** Roles this piece can play in the School uniform pack (empty = not uniform-safe). */
  uniform: UniformRole[];
  /** True when the piece belongs in the Smart casual pack's dress-code pool. */
  smartCasual?: boolean;
  warmth: 1 | 2 | 3 | 4 | 5;
  fit: Fit;
  fabric: Fabric;
  style: StyleTag[];
  neckline: Neckline;
  formalTrouser?: boolean;
  collaredShirt?: boolean;
  smartCasualTop?: boolean;
  tie?: boolean;
  outerwear?: boolean;
  refined?: boolean;
  quantity?: number;
  contexts?: ItemContext[];
  useType?: UseType;
  condition?: ItemCondition;
  neglected?: boolean;
  review?: boolean;
  photoPending?: boolean;
  note: string;
  tags: string[];
  custom?: boolean;
};

export type WearRecord = {
  count: number;
  lastWorn: string | null;
};

/** Per-garment styling shown on the mannequin (worn sprite variants). */
export type GarmentStyling = {
  sleeves?: "down" | "rolled";
  tuck?: "in" | "out";
  zip?: "open" | "closed";
};

export type OutfitCheckKey = "colour" | "style" | "weather" | "freshness" | "layers";

/** One row of the outfit scorecard: a 1–5 judgement on a single dimension. */
export type OutfitCheck = {
  key: OutfitCheckKey;
  label: string;
  score: number;
};

/** Hidden inner layer worn under the top: a thermal base layer or a vest. */
export type InnerLayer = "thermal" | "vest";

export type Outfit = {
  id: string;
  slot: OutfitSlot;
  topId: string;
  bottomId: string;
  /** Outermost layer, kept for backward compatibility. Equals the last entry of layerIds. */
  layerId?: string;
  /** All layers ordered inner-to-outer. */
  layerIds?: string[];
  accessoryId?: string;
  dayType: DayType;
  weather: WeatherMode;
  score: number;
  reasons: string[];
  palette: string[];
  /** Five-check scorecard (colour, style, weather, freshness, layers), each 1–5. */
  checks?: OutfitCheck[];
  /** True for outfits built manually with buildCustomOutfit. */
  custom?: boolean;
  /** Optional per-item styling keyed by item id (sleeves rolled, tucked, zip open). */
  styling?: Record<string, GarmentStyling>;
  /** Inner layer worn under the top (thermal base layer or vest). */
  inner?: InnerLayer;
  /** True when a thermal base layer is worn under the top (kept for backward compatibility). */
  thermal?: boolean;
};

/** A named saved look the user can apply to Today, add to the week, or edit. */
export type Preset = {
  id: string;
  name: string;
  topId: string;
  bottomId: string;
  layerIds?: string[];
  accessoryId?: string;
  styling?: Record<string, GarmentStyling>;
  inner?: InnerLayer;
  /** Preferred slot when the preset was saved (home / dress / out). */
  slot?: OutfitSlot;
  createdAt: string;
};

export type LearningProfile = {
  itemAffinity: Record<string, number>;
  pairAffinity: Record<string, number>;
  colorPairAffinity: Record<string, number>;
  layerAffinity: Record<string, number>;
  /** Category-level affinity keyed by "top" | "bottom" | "layer" | "tie" | "accessory". */
  categoryAffinity: Record<string, number>;
  updatedAt: string;
  events: number;
};

export type LearningEvent = {
  kind: "wear" | "pick" | "edit" | "save" | "favorite" | "shuffle";
  at?: string;
  slot?: OutfitSlot;
  dayType?: DayType;
  topId?: string;
  bottomId?: string;
  layerIds?: string[];
  accessoryId?: string;
  replacedIds?: string[];
  /** Single item for kind "favorite" (also boosts its category affinity). */
  itemId?: string;
};

/* ------------------------------------------------------------------ */
/* Constraint packs                                                    */
/* ------------------------------------------------------------------ */

export type RuleId =
  | "shirtShorts"
  | "layersOverShorts"
  | "joggersSmartTops"
  | "hoodieTrousers"
  | "warmthCap"
  | "noTieCasual"
  | "coldNoShorts"
  | "formalDayRules"
  | "smartDayRules"
  | "tiesOnFormalDays"
  | "tieRules"
  | "uniformSafeOnly"
  | "uniformLayerRules"
  | "smartCasualRules";

/** A toggleable constraint pack. Packs are stored in localStorage with the app state. */
export type ConstraintPack = {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  builtin: boolean;
  /** "dress" packs govern the weekday dress-code slot; "everyday" packs govern home/out. */
  scope: "dress" | "everyday";
  rules: Partial<Record<RuleId, boolean>>;
  /** Visible warmth cap used when the warmthCap rule is on. */
  warmthCap?: number;
  /** Weekday schedule (used by the School uniform pack). */
  schedule?: Record<DayKey, DayType>;
};

/** Resolved, effective rules the engine reads. Built from the active packs. */
export type RuleSet = Record<RuleId, boolean> & {
  warmthCapValue: number;
  /** Which pack governs the weekday dress-code slot, if any. */
  dressPack: "uniform" | "smart" | null;
  /** Effective day type per weekday. */
  schedule: Record<DayKey, DayType>;
};

export type DayPlan = Partial<Record<OutfitSlot, Outfit>>;

export type Plan = Partial<Record<DayKey, DayPlan>>;

export type HistoryEntry = {
  date: string;
  day: DayKey;
  outfit: Outfit;
};

/** How dressed-up a trip is: casual days, smart days, a mix, or formal evenings. */
export type TripOccasion = "casual" | "smart" | "mixed" | "formal";

/** How much room the trip has: personal item, carry-on, checked bag or no limit. */
export type LuggageSize = "personal" | "carry-on" | "checked" | "unlimited";

/** The persisted trip setup for the travel capsule planner. */
export type TripSettings = {
  name: string;
  days: number;
  weather: WeatherMode;
  occasions: TripOccasion;
  luggage: LuggageSize;
  rewear: boolean;
};

/** Saved travel planner state: the last trip setup and its packed checklist. */
export type TripsState = {
  lastTrip: TripSettings;
  checklist: Record<string, boolean>;
};

/** A hypothetical piece saved in the wishlist sandbox (not yet owned). */
export type WishlistItem = {
  id: string;
  name: string;
  category: Category;
  subcategory: Subcategory;
  color: ColorFamily;
  warmth: 1 | 2 | 3 | 4 | 5;
  contexts: ItemContext[];
  /** Optional uniform-role override carried from an archetype (e.g. smart-only trousers). */
  uniform?: UniformRole[];
  /** Optional smart-casual override carried from an archetype. */
  smartCasual?: boolean;
  createdAt: string;
};

export type PersistedState = {
  laundry: string[];
  worn: Record<string, WearRecord>;
  plan: Plan;
  weather: WeatherMode;
  favorites: string[];
  addedItems: Item[];
  history: HistoryEntry[];
  weatherSource?: "live" | "manual";
  location?: { lat: number; lon: number; label: string } | null;
  learning?: LearningProfile;
  /** User-created presets (named saved looks), unlimited. */
  presets?: Preset[];
  /** Constraint packs (School uniform, Smart casual, Casual) with their rule toggles. */
  packs?: ConstraintPack[];
  /** Hypothetical pieces saved in the wishlist sandbox. */
  wishlist?: WishlistItem[];
  /** Travel capsule planner: last trip setup and packing checklist. */
  trips?: TripsState;
};

export type DayInfo = {
  key: DayKey;
  short: string;
  long: string;
  type: DayType;
  dateLabel: string;
  isoDate: string;
  isToday: boolean;
};

/* ------------------------------------------------------------------ */
/* Optional BYOK AI settings (stored in localStorage only)             */
/* ------------------------------------------------------------------ */

export type AiProvider = "openai" | "openrouter" | "anthropic" | "custom";

export type AiSettings = {
  provider: AiProvider;
  apiKey: string;
  model: string;
  /** Base URL for the "custom" OpenAI-compatible provider. */
  baseUrl?: string;
};
