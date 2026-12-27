import type {
  Category,
  ColorFamily,
  DayType,
  Fabric,
  Fit,
  Item,
  ItemContext,
  LearningProfile,
  Neckline,
  Outfit,
  OutfitSlot,
  Pattern,
  RuleSet,
  StyleTag,
  Subcategory,
  UniformRole,
  WearRecord,
  WeatherMode,
  WishlistItem,
} from "../types";
import { COLOR_META, SUBCATEGORY_LABELS } from "../data/items";
import {
  DEFAULT_RULES,
  colorPairScore,
  dressModeFor,
  generateOutfits,
  isDressTrouser,
  isFormalLayer,
  isFormalShirt,
  isFormalTrouser,
  isLayerEligible,
  isMidlayer,
  isOuterLayer,
  isSmartCasualBottom,
  isSmartCasualLayer,
  isSmartCasualTop,
  isSmartLayer,
  isSmartTop,
  isSmartTrouser,
  isTie,
  isUniformLayer,
  isUniformSafe,
  layerSanityError,
  orderLayers,
  outfitIsValid,
  outfitItemIds,
  outfitLayerIds,
  outfitTitle,
  type Bottleneck,
} from "./outfits";

/* ------------------------------------------------------------------ */
/* Taxonomy helpers (mirror the engine's pool rules in outfits.ts)     */
/* ------------------------------------------------------------------ */

export const SUBCATEGORIES_BY_CATEGORY: Record<Category, Subcategory[]> = {
  top: ["shirt", "polo", "jumper", "sweatshirt", "tshirt", "longsleeve"],
  bottom: ["trousers", "jeans", "joggers", "shorts"],
  layer: ["jacket", "puffer", "hoodie", "trackjacket"],
  accessory: ["tie"],
};

export const WISHLIST_CONTEXTS: ItemContext[] = ["home", "out", "dress"];

const SMART_TOP_SUBCATEGORIES = new Set<Subcategory>(["shirt", "polo", "jumper"]);

export type PoolKey = "home" | "out" | "dressFormal" | "dressSmart" | "dressSmartCasual";

export type PoolBreakdown = {
  home: number;
  out: number;
  dressFormal: number;
  dressSmart: number;
  dressSmartCasual: number;
};

const POOL_KEYS: PoolKey[] = ["dressFormal", "dressSmart", "dressSmartCasual", "home", "out"];
const POOL_ORDER: Record<PoolKey, number> = {
  dressFormal: 0,
  dressSmart: 1,
  dressSmartCasual: 2,
  home: 3,
  out: 4,
};
const POOL_LABELS: Record<PoolKey, string> = {
  home: "Home",
  out: "Out",
  dressFormal: "Formal",
  dressSmart: "Smart",
  dressSmartCasual: "Smart-casual",
};

function emptyBreakdown(): PoolBreakdown {
  return { home: 0, out: 0, dressFormal: 0, dressSmart: 0, dressSmartCasual: 0 };
}

export function itemContexts(item: Pick<Item, "contexts" | "uniform">): ItemContext[] {
  if (item.contexts && item.contexts.length > 0) return item.contexts;
  return (item.uniform?.length ?? 0) > 0 ? ["dress"] : ["home", "out"];
}

function inContext(item: Item, context: ItemContext): boolean {
  return itemContexts(item).includes(context);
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

function contextsOverlap(a: ItemContext[], b: ItemContext[]): boolean {
  return a.some((context) => b.includes(context));
}

function activePoolKeys(rules: RuleSet): Set<PoolKey> {
  const keys = new Set<PoolKey>(["home", "out"]);
  if (rules.dressPack === "uniform") {
    keys.add("dressFormal");
    keys.add("dressSmart");
  } else if (rules.dressPack === "smart") {
    keys.add("dressSmartCasual");
  }
  return keys;
}

/* ------------------------------------------------------------------ */
/* Hypothetical items                                                  */
/* ------------------------------------------------------------------ */

export type WishlistDraft = {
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
};

type ItemDefaults = {
  fit: Fit;
  fabric: Fabric;
  neckline: Neckline;
  style: StyleTag;
};

function defaultsFor(subcategory: Subcategory): ItemDefaults {
  const neckline: Neckline =
    subcategory === "shirt"
      ? "collar"
      : subcategory === "polo"
        ? "polo"
        : subcategory === "hoodie"
          ? "hood"
          : ["trackjacket", "jacket", "puffer"].includes(subcategory)
            ? "stand-collar"
            : ["tie", "trousers", "jeans", "joggers", "shorts"].includes(subcategory)
              ? "none"
              : "crew";
  const fabric: Fabric =
    subcategory === "shirt"
      ? "poplin"
      : ["polo", "jumper"].includes(subcategory)
        ? "knit"
        : ["sweatshirt", "joggers", "hoodie"].includes(subcategory)
          ? "fleece"
          : ["tshirt", "longsleeve"].includes(subcategory)
            ? "jersey"
            : subcategory === "trousers"
              ? "twill"
              : subcategory === "jeans"
                ? "denim"
                : subcategory === "shorts"
                  ? "chino"
                  : subcategory === "puffer"
                    ? "nylon"
                    : ["jacket", "trackjacket", "tie"].includes(subcategory)
                      ? "poly"
                      : "jersey";
  const fit: Fit =
    subcategory === "trousers" || subcategory === "jeans"
      ? "straight"
      : subcategory === "joggers"
        ? "relaxed"
        : "regular";
  const style: StyleTag =
    subcategory === "tie"
      ? "classic"
      : ["shirt", "trousers", "polo", "jumper"].includes(subcategory)
        ? "smart"
        : ["hoodie", "joggers", "sweatshirt", "trackjacket"].includes(subcategory)
          ? "lounge"
          : ["tshirt", "longsleeve"].includes(subcategory)
            ? "minimal"
            : "classic";
  return { fit, fabric, neckline, style };
}

function deriveUniformRoles(category: Category, subcategory: Subcategory, contexts: ItemContext[]): UniformRole[] {
  if (!contexts.includes("dress")) return [];
  if (category === "top") {
    if (subcategory === "shirt") return ["formal", "smart"];
    if (subcategory === "polo" || subcategory === "jumper") return ["smart"];
    return [];
  }
  if (category === "bottom") return subcategory === "trousers" ? ["formal", "smart"] : [];
  if (category === "layer") return ["smart"];
  if (category === "accessory") return subcategory === "tie" ? ["formal"] : [];
  return [];
}

function deriveSmartCasual(category: Category, subcategory: Subcategory, contexts: ItemContext[]): boolean {
  if (!contexts.includes("dress")) return false;
  if (category === "top") return SMART_TOP_SUBCATEGORIES.has(subcategory);
  if (category === "bottom") return subcategory === "trousers" || subcategory === "jeans";
  if (category === "layer") return !["hoodie", "trackjacket"].includes(subcategory);
  return false;
}

type HypotheticalInput = {
  id: string;
  name: string;
  category: Category;
  subcategory: Subcategory;
  color: ColorFamily;
  warmth: 1 | 2 | 3 | 4 | 5;
  contexts: ItemContext[];
  uniform?: UniformRole[];
  smartCasual?: boolean;
  pattern?: Pattern;
  fit?: Fit;
  fabric?: Fabric;
  style?: StyleTag[];
  neckline?: Neckline;
  formalTrouser?: boolean;
  collaredShirt?: boolean;
  smartCasualTop?: boolean;
  tie?: boolean;
  outerwear?: boolean;
  note?: string;
  tags?: string[];
};

function buildItem(input: HypotheticalInput): Item {
  const defaults = defaultsFor(input.subcategory);
  const color = COLOR_META[input.color];
  const contexts = input.contexts.length > 0 ? Array.from(new Set(input.contexts)) : (["home", "out"] as ItemContext[]);
  const uniform = input.uniform ?? deriveUniformRoles(input.category, input.subcategory, contexts);
  const smartCasual = input.smartCasual ?? deriveSmartCasual(input.category, input.subcategory, contexts);
  const name = input.name.trim() || `${color.label} ${SUBCATEGORY_LABELS[input.subcategory].toLowerCase()}`;
  const shortName = name.length > 28 ? `${name.slice(0, 26)}…` : name;
  const formalTrouser =
    input.formalTrouser ?? (input.category === "bottom" && input.subcategory === "trousers" && uniform.length > 0);
  const collaredShirt =
    input.collaredShirt ?? (input.category === "top" && input.subcategory === "shirt" && uniform.length > 0);
  const smartCasualTop =
    input.smartCasualTop ??
    (input.category === "top" && SMART_TOP_SUBCATEGORIES.has(input.subcategory) && uniform.includes("smart"));
  const tie = input.tie ?? (input.category === "accessory" && input.subcategory === "tie");
  const outerwear = input.outerwear ?? input.category === "layer";
  const formality = uniform.includes("formal")
    ? "formal"
    : uniform.includes("smart") || smartCasual || ["shirt", "trousers", "polo", "jumper"].includes(input.subcategory)
      ? "smart"
      : "casual";
  return {
    id: input.id,
    n: 0,
    name,
    shortName,
    image: "",
    category: input.category,
    subcategory: input.subcategory,
    color: input.color,
    colorLabel: color.label,
    colorHex: color.hex,
    pattern: input.pattern ?? "plain",
    formality,
    uniform,
    smartCasual,
    warmth: input.warmth,
    fit: input.fit ?? defaults.fit,
    fabric: input.fabric ?? defaults.fabric,
    style: input.style ?? [defaults.style],
    neckline: input.neckline ?? defaults.neckline,
    formalTrouser: formalTrouser || undefined,
    collaredShirt: collaredShirt || undefined,
    smartCasualTop: smartCasualTop || undefined,
    tie: tie || undefined,
    outerwear: outerwear || undefined,
    quantity: 1,
    contexts,
    useType: "everyday",
    condition: "good",
    note: input.note ?? "",
    tags: input.tags ?? ["wishlist"],
    custom: true,
  };
}

export function defaultWishlistName(draft: Pick<WishlistDraft, "color" | "subcategory">): string {
  const color = COLOR_META[draft.color]?.label ?? draft.color;
  const sub = SUBCATEGORY_LABELS[draft.subcategory] ?? draft.subcategory;
  return `${color} ${sub.toLowerCase()}`;
}

export function defaultWishlistDraft(): WishlistDraft {
  return {
    name: "Navy jumper",
    category: "top",
    subcategory: "jumper",
    color: "navy",
    warmth: 4,
    contexts: ["dress"],
  };
}

export function wishlistDraftToItem(draft: WishlistDraft | WishlistItem, id = "wishlist-preview"): Item {
  const name = (draft.name ?? "").trim() || defaultWishlistName(draft);
  return buildItem({
    id,
    name,
    category: draft.category,
    subcategory: draft.subcategory,
    color: draft.color,
    warmth: draft.warmth,
    contexts: draft.contexts,
    uniform: draft.uniform,
    smartCasual: draft.smartCasual,
  });
}

export function wishlistItemToItem(wishlist: WishlistItem, id: string): Item {
  return buildItem({
    id,
    name: wishlist.name,
    category: wishlist.category,
    subcategory: wishlist.subcategory,
    color: wishlist.color,
    warmth: wishlist.warmth,
    contexts: wishlist.contexts,
    uniform: wishlist.uniform,
    smartCasual: wishlist.smartCasual,
    note: "Added from your wishlist sandbox. Clean and ready for outfit picks.",
    tags: ["custom", "wishlist"],
  });
}

/* ------------------------------------------------------------------ */
/* Candidate archetypes (taxonomy: subcategory × colour × warmth × ctx) */
/* ------------------------------------------------------------------ */

export type GapArchetype = {
  id: string;
  label: string;
  category: Category;
  subcategory: Subcategory;
  color: ColorFamily;
  warmth: 1 | 2 | 3 | 4 | 5;
  contexts: ItemContext[];
  uniform?: UniformRole[];
  smartCasual?: boolean;
  pattern?: Pattern;
  fit?: Fit;
  fabric?: Fabric;
  style?: StyleTag[];
  neckline?: Neckline;
  formalTrouser?: boolean;
  collaredShirt?: boolean;
  smartCasualTop?: boolean;
  tie?: boolean;
  outerwear?: boolean;
  why: string;
};

export const GAP_ARCHETYPES: GapArchetype[] = [
  {
    id: "white-formal-shirt",
    label: "White formal shirt",
    category: "top",
    subcategory: "shirt",
    color: "white",
    warmth: 2,
    contexts: ["dress", "out"],
    uniform: ["formal", "smart"],
    smartCasual: true,
    collaredShirt: true,
    smartCasualTop: true,
    fabric: "poplin",
    fit: "tailored",
    style: ["classic", "smart", "preppy"],
    neckline: "collar",
    why: "Formal days lean on one white shirt — a second keeps Mon/Tue covered when the first is in the wash.",
  },
  {
    id: "light-blue-shirt",
    label: "Light blue shirt",
    category: "top",
    subcategory: "shirt",
    color: "blue",
    warmth: 2,
    contexts: ["dress", "out"],
    uniform: ["smart"],
    smartCasual: true,
    collaredShirt: true,
    smartCasualTop: true,
    fabric: "oxford",
    fit: "tailored",
    style: ["classic", "smart"],
    neckline: "collar",
    why: "A second blue shirt adds variety to smart days and relaxed weekend layering.",
  },
  {
    id: "grey-jumper",
    label: "Grey jumper",
    category: "top",
    subcategory: "jumper",
    color: "grey",
    warmth: 4,
    contexts: ["dress", "out"],
    uniform: ["smart"],
    smartCasual: true,
    smartCasualTop: true,
    fabric: "knit",
    fit: "regular",
    style: ["smart", "minimal"],
    neckline: "crew",
    why: "A neutral jumper that works as a smart top and as a midlayer over the white or blue shirt.",
  },
  {
    id: "navy-jumper",
    label: "Navy jumper",
    category: "top",
    subcategory: "jumper",
    color: "navy",
    warmth: 4,
    contexts: ["dress", "out"],
    uniform: ["smart"],
    smartCasual: true,
    smartCasualTop: true,
    fabric: "knit",
    fit: "regular",
    style: ["smart", "minimal"],
    neckline: "crew",
    why: "A second navy jumper keeps smart days covered when the first is in the wash.",
  },
  {
    id: "black-jumper",
    label: "Black jumper",
    category: "top",
    subcategory: "jumper",
    color: "black",
    warmth: 4,
    contexts: ["dress", "out"],
    uniform: ["smart"],
    smartCasual: true,
    smartCasualTop: true,
    fabric: "knit",
    fit: "regular",
    style: ["smart", "minimal"],
    neckline: "crew",
    why: "A dark knit that pairs with beige chinos, black jeans and the navy trousers.",
  },
  {
    id: "navy-polo",
    label: "Navy polo",
    category: "top",
    subcategory: "polo",
    color: "navy",
    warmth: 3,
    contexts: ["dress", "out"],
    uniform: ["smart"],
    smartCasual: true,
    smartCasualTop: true,
    fabric: "knit",
    fit: "regular",
    style: ["smart", "classic"],
    neckline: "polo",
    why: "A collared casual top that works on smart days and with jeans at the weekend.",
  },
  {
    id: "white-longsleeve",
    label: "White long-sleeve top",
    category: "top",
    subcategory: "longsleeve",
    color: "white",
    warmth: 2,
    contexts: ["home", "out"],
    fabric: "jersey",
    fit: "regular",
    style: ["minimal", "classic"],
    neckline: "crew",
    why: "A light layer for mild days at home and out — pairs with every bottom.",
  },
  {
    id: "navy-longsleeve",
    label: "Navy long-sleeve top",
    category: "top",
    subcategory: "longsleeve",
    color: "navy",
    warmth: 2,
    contexts: ["home", "out"],
    fabric: "jersey",
    fit: "regular",
    style: ["minimal", "classic"],
    neckline: "crew",
    why: "A dark long-sleeve base for home and out looks.",
  },
  {
    id: "grey-sweatshirt",
    label: "Grey sweatshirt",
    category: "top",
    subcategory: "sweatshirt",
    color: "grey",
    warmth: 4,
    contexts: ["home", "out"],
    fabric: "fleece",
    fit: "relaxed",
    style: ["lounge", "minimal"],
    neckline: "crew",
    why: "A mid-weight layer that works as a top or over a tee across home and out.",
  },
  {
    id: "black-sweatshirt",
    label: "Black sweatshirt",
    category: "top",
    subcategory: "sweatshirt",
    color: "black",
    warmth: 4,
    contexts: ["home", "out"],
    fabric: "fleece",
    fit: "relaxed",
    style: ["lounge", "minimal"],
    neckline: "crew",
    why: "A dark casual layer that pairs with jeans, joggers and shorts.",
  },
  {
    id: "black-smart-trousers",
    label: "Black smart trousers",
    category: "bottom",
    subcategory: "trousers",
    color: "black",
    warmth: 3,
    contexts: ["dress", "out"],
    uniform: ["smart"],
    smartCasual: true,
    formalTrouser: true,
    fabric: "twill",
    fit: "straight",
    style: ["smart", "classic"],
    neckline: "none",
    why: "Smart days run on one pair of navy trousers — black adds range and laundry cover.",
  },
  {
    id: "charcoal-formal-trousers",
    label: "Charcoal formal trousers",
    category: "bottom",
    subcategory: "trousers",
    color: "grey",
    warmth: 3,
    contexts: ["dress", "out"],
    uniform: ["formal", "smart"],
    smartCasual: true,
    formalTrouser: true,
    fabric: "twill",
    fit: "straight",
    style: ["smart", "classic"],
    neckline: "none",
    why: "A neutral formal trouser that works for both formal and smart days.",
  },
  {
    id: "grey-chinos",
    label: "Grey chinos",
    category: "bottom",
    subcategory: "trousers",
    color: "grey",
    warmth: 3,
    contexts: ["out", "dress"],
    uniform: [],
    smartCasual: true,
    fabric: "chino",
    fit: "straight",
    style: ["smart", "minimal"],
    neckline: "none",
    why: "A neutral out-day bottom that sits between jeans and joggers.",
  },
  {
    id: "beige-chinos",
    label: "Beige chinos",
    category: "bottom",
    subcategory: "trousers",
    color: "beige",
    warmth: 3,
    contexts: ["out", "dress"],
    uniform: [],
    smartCasual: true,
    fabric: "chino",
    fit: "straight",
    style: ["classic", "preppy"],
    neckline: "none",
    why: "A second pair of beige chinos keeps smart-casual days covered on wash day.",
  },
  {
    id: "black-joggers",
    label: "Black joggers",
    category: "bottom",
    subcategory: "joggers",
    color: "black",
    warmth: 3,
    contexts: ["home", "out"],
    fabric: "fleece",
    fit: "relaxed",
    style: ["lounge", "sport"],
    neckline: "none",
    why: "A dark casual bottom for home and out that works with layers.",
  },
  {
    id: "navy-shorts",
    label: "Navy shorts",
    category: "bottom",
    subcategory: "shorts",
    color: "navy",
    warmth: 1,
    contexts: ["home", "out"],
    fabric: "chino",
    fit: "regular",
    style: ["minimal", "sport"],
    neckline: "none",
    why: "A second pair of shorts gives warm days and home looks more range.",
  },
  {
    id: "second-blue-jeans",
    label: "Blue jeans",
    category: "bottom",
    subcategory: "jeans",
    color: "blue",
    warmth: 3,
    contexts: ["home", "out"],
    fabric: "denim",
    fit: "straight",
    style: ["classic", "street"],
    neckline: "none",
    why: "Blue jeans are the casual workhorse — a second pair covers wash day.",
  },
  {
    id: "second-black-jeans",
    label: "Black jeans",
    category: "bottom",
    subcategory: "jeans",
    color: "black",
    warmth: 3,
    contexts: ["home", "out", "dress"],
    smartCasual: true,
    fabric: "denim",
    fit: "straight",
    style: ["smart", "minimal"],
    neckline: "none",
    why: "A second pair of black jeans keeps smart-casual and out looks going.",
  },
  {
    id: "second-grey-joggers",
    label: "Grey joggers",
    category: "bottom",
    subcategory: "joggers",
    color: "grey",
    warmth: 3,
    contexts: ["home", "out"],
    fabric: "fleece",
    fit: "relaxed",
    style: ["lounge", "sport"],
    neckline: "none",
    why: "A second pair of grey joggers covers home and quick errands on wash day.",
  },
  {
    id: "second-black-shorts",
    label: "Black shorts",
    category: "bottom",
    subcategory: "shorts",
    color: "black",
    warmth: 1,
    contexts: ["home", "out"],
    fabric: "chino",
    fit: "regular",
    style: ["minimal", "sport"],
    neckline: "none",
    why: "A second pair of black shorts keeps warm-weather looks going on wash day.",
  },
  {
    id: "second-navy-trousers",
    label: "Navy trousers",
    category: "bottom",
    subcategory: "trousers",
    color: "navy",
    warmth: 3,
    contexts: ["dress", "out"],
    uniform: ["formal", "smart"],
    smartCasual: true,
    formalTrouser: true,
    fabric: "twill",
    fit: "straight",
    style: ["smart", "classic"],
    neckline: "none",
    why: "A spare pair of navy trousers keeps formal and smart days covered when the first is in the wash.",
  },
  {
    id: "navy-blazer",
    label: "Navy blazer",
    category: "layer",
    subcategory: "jacket",
    color: "navy",
    warmth: 3,
    contexts: ["dress", "out"],
    uniform: ["smart"],
    smartCasual: true,
    outerwear: true,
    fabric: "poly",
    fit: "tailored",
    style: ["smart", "classic"],
    neckline: "stand-collar",
    why: "A smart layer that sharpens smart days and smart-casual looks.",
  },
  {
    id: "light-jacket",
    label: "Lightweight jacket",
    category: "layer",
    subcategory: "jacket",
    color: "beige",
    warmth: 2,
    contexts: ["out"],
    outerwear: true,
    fabric: "poly",
    fit: "regular",
    style: ["classic", "minimal"],
    neckline: "stand-collar",
    why: "A light neutral outer layer for mild days out — pairs with tees, shirts and knits.",
  },
  {
    id: "warm-puffer",
    label: "Warm puffer jacket",
    category: "layer",
    subcategory: "puffer",
    color: "black",
    warmth: 5,
    contexts: ["out"],
    outerwear: true,
    fabric: "nylon",
    fit: "regular",
    style: ["minimal", "smart"],
    neckline: "stand-collar",
    why: "A warm outer layer for cold days out — more cold-weather combinations.",
  },
  {
    id: "navy-hoodie",
    label: "Navy hoodie",
    category: "layer",
    subcategory: "hoodie",
    color: "navy",
    warmth: 4,
    contexts: ["home", "out"],
    outerwear: true,
    fabric: "fleece",
    fit: "relaxed",
    style: ["lounge", "street"],
    neckline: "hood",
    why: "A casual outer layer that works at home and out, over tees and long-sleeves.",
  },
  {
    id: "second-grey-hoodie",
    label: "Grey hoodie",
    category: "layer",
    subcategory: "hoodie",
    color: "grey",
    warmth: 4,
    contexts: ["home", "out"],
    outerwear: true,
    fabric: "fleece",
    fit: "relaxed",
    style: ["lounge", "street"],
    neckline: "hood",
    why: "A second grey hoodie keeps home and out layers going on wash day.",
  },
  {
    id: "second-black-jacket",
    label: "Black jacket",
    category: "layer",
    subcategory: "jacket",
    color: "black",
    warmth: 3,
    contexts: ["dress", "out"],
    uniform: ["smart"],
    smartCasual: true,
    outerwear: true,
    fabric: "poly",
    fit: "regular",
    style: ["smart", "minimal"],
    neckline: "stand-collar",
    why: "A second black jacket keeps smart days and out layers covered.",
  },
  {
    id: "plain-navy-tie",
    label: "Plain navy tie",
    category: "accessory",
    subcategory: "tie",
    color: "navy",
    warmth: 1,
    contexts: ["dress"],
    uniform: ["formal"],
    tie: true,
    pattern: "plain",
    fabric: "poly",
    fit: "tailored",
    style: ["classic"],
    neckline: "none",
    why: "A plain navy tie gives formal days another option and covers laundry days.",
  },
  {
    id: "plain-burgundy-tie",
    label: "Plain burgundy tie",
    category: "accessory",
    subcategory: "tie",
    color: "burgundy",
    warmth: 1,
    contexts: ["dress"],
    uniform: ["formal"],
    tie: true,
    pattern: "plain",
    fabric: "poly",
    fit: "tailored",
    style: ["classic"],
    neckline: "none",
    why: "A plain burgundy tie adds a warmer accent to formal days.",
  },
  {
    id: "second-navy-tie",
    label: "Navy tie",
    category: "accessory",
    subcategory: "tie",
    color: "navy",
    warmth: 1,
    contexts: ["dress"],
    uniform: ["formal"],
    tie: true,
    pattern: "texture",
    fabric: "poly",
    fit: "tailored",
    style: ["classic"],
    neckline: "none",
    why: "A spare navy tie keeps formal days covered when the plain navy tie is in the wash.",
  },
  {
    id: "second-burgundy-tie",
    label: "Burgundy tie",
    category: "accessory",
    subcategory: "tie",
    color: "burgundy",
    warmth: 1,
    contexts: ["dress"],
    uniform: ["formal"],
    tie: true,
    pattern: "stripe",
    fabric: "poly",
    fit: "tailored",
    style: ["classic"],
    neckline: "none",
    why: "A second striped burgundy tie gives formal days another accent.",
  },
];

function archetypeToItem(archetype: GapArchetype): Item {
  return buildItem({
    id: `gap-${archetype.id}`,
    name: archetype.label,
    category: archetype.category,
    subcategory: archetype.subcategory,
    color: archetype.color,
    warmth: archetype.warmth,
    contexts: archetype.contexts,
    uniform: archetype.uniform,
    smartCasual: archetype.smartCasual,
    pattern: archetype.pattern,
    fit: archetype.fit,
    fabric: archetype.fabric,
    style: archetype.style,
    neckline: archetype.neckline,
    formalTrouser: archetype.formalTrouser,
    collaredShirt: archetype.collaredShirt,
    smartCasualTop: archetype.smartCasualTop,
    tie: archetype.tie,
    outerwear: archetype.outerwear,
  });
}

/* ------------------------------------------------------------------ */
/* Pools + fast enumeration                                            */
/* ------------------------------------------------------------------ */

type Pool = {
  key: PoolKey;
  slot: OutfitSlot;
  dayType: DayType;
  tops: Item[];
  bottoms: Item[];
  layers: Item[];
  accessories: Item[];
  layerOptions: Item[][];
  accessoryOptions: Array<Item | undefined>;
};

type CandidateSets = {
  tops: Item[];
  bottoms: Item[];
  layers: Item[];
  accessories: Item[];
};

function candidateSetsFor(
  items: Item[],
  laundry: string[],
  slot: OutfitSlot,
  dayType: DayType,
  weather: WeatherMode,
  rules: RuleSet,
): CandidateSets {
  const available = items.filter((item) => !laundry.includes(item.id));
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
      accessories: rules.noTieCasual ? [] : accessories,
    };
  }

  if (slot === "out") {
    return {
      tops: tops.filter(isOutTop),
      bottoms: bottoms.filter(isOutBottom),
      layers: layerPool.filter(isOutLayer),
      accessories: rules.noTieCasual ? [] : accessories,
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
      accessories: [],
    };
  }
  return {
    tops: dressTops,
    bottoms: dressBottoms,
    layers: dressLayers,
    accessories: dressAccessories,
  };
}

function buildLayerOptionsFor(layers: Item[]): Item[][] {
  const options: Item[][] = [[]];
  if (layers.length === 0) return options;
  const ordered = orderLayers(layers);
  for (const layer of ordered) options.push([layer]);
  const mids = ordered.filter(isMidlayer);
  const outers = ordered.filter(isOuterLayer);
  for (const mid of mids) {
    for (const outer of outers) options.push(orderLayers([mid, outer]));
  }
  return options;
}

function accessoryOptionsFor(
  sets: CandidateSets,
  slot: OutfitSlot,
  dayType: DayType,
  rules: RuleSet,
): Array<Item | undefined> {
  if (slot === "dress") {
    const mode = dressModeFor(dayType, rules);
    if (mode === "formal") return rules.tiesOnFormalDays ? sets.accessories : [undefined, ...sets.accessories];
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

function buildPools(items: Item[], laundry: string[], weather: WeatherMode, rules: RuleSet): Pool[] {
  const pools: Pool[] = [];
  const addPool = (key: PoolKey, slot: OutfitSlot, dayType: DayType) => {
    const sets = candidateSetsFor(items, laundry, slot, dayType, weather, rules);
    if (sets.tops.length === 0 || sets.bottoms.length === 0) return;
    if (formalTieRequired(slot, dayType, rules) && sets.accessories.length === 0) return;
    pools.push({
      key,
      slot,
      dayType,
      tops: sets.tops,
      bottoms: sets.bottoms,
      layers: sets.layers,
      accessories: sets.accessories,
      layerOptions: buildLayerOptionsFor(sets.layers),
      accessoryOptions: accessoryOptionsFor(sets, slot, dayType, rules),
    });
  };
  addPool("home", "home", "weekend");
  addPool("out", "out", "weekend");
  if (rules.dressPack === "uniform") {
    addPool("dressFormal", "dress", "formal");
    addPool("dressSmart", "dress", "smart");
  } else if (rules.dressPack === "smart") {
    addPool("dressSmartCasual", "dress", "smart");
  }
  return pools;
}

function makeOutfit(
  pool: Pool,
  weather: WeatherMode,
  top: Item,
  bottom: Item,
  layers: Item[],
  accessory: Item | undefined,
): Outfit {
  const layerIds = layers.map((layer) => layer.id);
  return {
    id: `${pool.slot}-${pool.dayType}-${top.id}-${bottom.id}-${layerIds.length > 0 ? layerIds.join("+") : "none"}-${accessory?.id ?? "none"}`,
    slot: pool.slot,
    topId: top.id,
    bottomId: bottom.id,
    layerId: layerIds[layerIds.length - 1],
    layerIds: layerIds.length > 0 ? layerIds : undefined,
    accessoryId: accessory?.id,
    dayType: pool.dayType,
    weather,
    score: 0,
    reasons: [],
    palette: [],
  };
}

type CandidateRole = "top" | "bottom" | "layer" | "accessory";

function candidateRoles(item: Item): CandidateRole[] {
  const roles: CandidateRole[] = [];
  if (item.category === "top") roles.push("top");
  if (isLayerEligible(item)) roles.push("layer");
  if (item.category === "bottom") roles.push("bottom");
  if (item.category === "accessory") roles.push("accessory");
  return roles;
}

type PartnerRole = "tops" | "bottoms" | "layers" | "accessories";

type Enumeration = {
  count: number;
  byPool: PoolBreakdown;
  outfits: Outfit[];
  partnerRoles: Record<PartnerRole, Set<string>>;
  partnerOutfitCounts: Map<string, number>;
};

/**
 * Counts (and optionally collects) every valid outfit that includes the
 * candidate, using the same pool rules as generateOutfits. Adding an item can
 * only add outfits that contain it, so this is exact without re-enumerating
 * the whole wardrobe for every candidate.
 */
function enumerateNewOutfits(
  items: Item[],
  candidate: Item,
  laundry: string[],
  weather: WeatherMode,
  rules: RuleSet,
  collect: boolean,
): Enumeration {
  const augmented = [...items, candidate];
  const pools = buildPools(augmented, laundry, weather, rules);
  const roles = candidateRoles(candidate);
  const byPool = emptyBreakdown();
  const outfits: Outfit[] = [];
  const partnerRoles: Record<PartnerRole, Set<string>> = {
    tops: new Set(),
    bottoms: new Set(),
    layers: new Set(),
    accessories: new Set(),
  };
  const partnerOutfitCounts = new Map<string, number>();
  let count = 0;

  const accept = (pool: Pool, outfit: Outfit, top: Item, bottom: Item, layers: Item[], accessory: Item | undefined) => {
    if (!outfitIsValid(outfit, augmented, laundry, rules)) return;
    count++;
    byPool[pool.key]++;
    if (!collect) return;
    outfits.push(outfit);
    const partners: Array<[string, PartnerRole]> = [];
    if (top.id !== candidate.id) partners.push([top.id, "tops"]);
    if (bottom.id !== candidate.id) partners.push([bottom.id, "bottoms"]);
    for (const layer of layers) if (layer.id !== candidate.id) partners.push([layer.id, "layers"]);
    if (accessory && accessory.id !== candidate.id) partners.push([accessory.id, "accessories"]);
    for (const [id, role] of partners) {
      partnerRoles[role].add(id);
      partnerOutfitCounts.set(id, (partnerOutfitCounts.get(id) ?? 0) + 1);
    }
  };

  for (const pool of pools) {
    for (const role of roles) {
      if (role === "top") {
        if (!pool.tops.some((top) => top.id === candidate.id)) continue;
        for (const bottom of pool.bottoms) {
          if (bottom.id === candidate.id) continue;
          for (const layers of pool.layerOptions) {
            if (layerSanityError(candidate, layers, rules) !== null) continue;
            if (layers.some((layer) => layer.id === candidate.id || layer.id === bottom.id)) continue;
            for (const accessory of pool.accessoryOptions) {
              if (
                accessory &&
                (accessory.id === candidate.id ||
                  accessory.id === bottom.id ||
                  layers.some((layer) => layer.id === accessory.id))
              ) {
                continue;
              }
              accept(pool, makeOutfit(pool, weather, candidate, bottom, layers, accessory), candidate, bottom, layers, accessory);
            }
          }
        }
      } else if (role === "bottom") {
        if (!pool.bottoms.some((bottom) => bottom.id === candidate.id)) continue;
        for (const top of pool.tops) {
          if (top.id === candidate.id) continue;
          for (const layers of pool.layerOptions) {
            if (layerSanityError(top, layers, rules) !== null) continue;
            if (layers.some((layer) => layer.id === candidate.id || layer.id === top.id)) continue;
            for (const accessory of pool.accessoryOptions) {
              if (
                accessory &&
                (accessory.id === candidate.id ||
                  accessory.id === top.id ||
                  layers.some((layer) => layer.id === accessory.id))
              ) {
                continue;
              }
              accept(pool, makeOutfit(pool, weather, top, candidate, layers, accessory), top, candidate, layers, accessory);
            }
          }
        }
      } else if (role === "layer") {
        if (!pool.layers.some((layer) => layer.id === candidate.id)) continue;
        const options: Item[][] = [[candidate]];
        if (isMidlayer(candidate)) {
          for (const outer of pool.layers.filter(isOuterLayer)) options.push(orderLayers([candidate, outer]));
        } else if (isOuterLayer(candidate)) {
          for (const mid of pool.layers.filter(isMidlayer)) options.push(orderLayers([mid, candidate]));
        }
        for (const top of pool.tops) {
          for (const bottom of pool.bottoms) {
            if (top.id === bottom.id) continue;
            for (const layers of options) {
              if (layers.some((layer) => layer.id === top.id || layer.id === bottom.id)) continue;
              if (layerSanityError(top, layers, rules) !== null) continue;
              for (const accessory of pool.accessoryOptions) {
                if (
                  accessory &&
                  (accessory.id === top.id ||
                    accessory.id === bottom.id ||
                    layers.some((layer) => layer.id === accessory.id))
                ) {
                  continue;
                }
                accept(pool, makeOutfit(pool, weather, top, bottom, layers, accessory), top, bottom, layers, accessory);
              }
            }
          }
        }
      } else if (role === "accessory") {
        if (!pool.accessoryOptions.some((accessory) => accessory && accessory.id === candidate.id)) continue;
        for (const top of pool.tops) {
          for (const bottom of pool.bottoms) {
            if (top.id === bottom.id) continue;
            for (const layers of pool.layerOptions) {
              if (layerSanityError(top, layers, rules) !== null) continue;
              if (layers.some((layer) => layer.id === top.id || layer.id === bottom.id)) continue;
              accept(pool, makeOutfit(pool, weather, top, bottom, layers, candidate), top, bottom, layers, candidate);
            }
          }
        }
      }
    }
  }

  return { count, byPool, outfits, partnerRoles, partnerOutfitCounts };
}

/* ------------------------------------------------------------------ */
/* Baseline outfits, orphans, bottlenecks                              */
/* ------------------------------------------------------------------ */

type Baseline = {
  byPool: Record<PoolKey, Outfit[]>;
  byPoolCount: PoolBreakdown;
  total: number;
  itemOutfits: Map<string, Outfit[]>;
  itemPoolCounts: Map<string, PoolBreakdown>;
};

function computeBaseline(
  items: Item[],
  laundry: string[],
  worn: Record<string, WearRecord>,
  weather: WeatherMode,
  todayIso: string,
  learning: LearningProfile | undefined,
  rules: RuleSet,
): Baseline {
  const base = { items, laundry, weather, worn, todayIso, seed: 0, learning, limit: 50000, rules };
  const byPool: Record<PoolKey, Outfit[]> = {
    home: generateOutfits({ ...base, slot: "home", dayType: "weekend" }),
    out: generateOutfits({ ...base, slot: "out", dayType: "weekend" }),
    dressFormal: [],
    dressSmart: [],
    dressSmartCasual: [],
  };
  if (rules.dressPack === "uniform") {
    byPool.dressFormal = generateOutfits({ ...base, slot: "dress", dayType: "formal" });
    byPool.dressSmart = generateOutfits({ ...base, slot: "dress", dayType: "smart" });
  } else if (rules.dressPack === "smart") {
    byPool.dressSmartCasual = generateOutfits({ ...base, slot: "dress", dayType: "smart" });
  }
  const byPoolCount: PoolBreakdown = {
    home: byPool.home.length,
    out: byPool.out.length,
    dressFormal: byPool.dressFormal.length,
    dressSmart: byPool.dressSmart.length,
    dressSmartCasual: byPool.dressSmartCasual.length,
  };
  const itemOutfits = new Map<string, Outfit[]>();
  const itemPoolCounts = new Map<string, PoolBreakdown>();
  let total = 0;
  for (const key of POOL_KEYS) {
    for (const outfit of byPool[key]) {
      total++;
      for (const id of outfitItemIds(outfit)) {
        const list = itemOutfits.get(id);
        if (list) list.push(outfit);
        else itemOutfits.set(id, [outfit]);
        const counts = itemPoolCounts.get(id);
        if (counts) counts[key]++;
        else {
          const next = emptyBreakdown();
          next[key] = 1;
          itemPoolCounts.set(id, next);
        }
      }
    }
  }
  return { byPool, byPoolCount, total, itemOutfits, itemPoolCounts };
}

function compareOutfits(a: Outfit, b: Outfit): number {
  if (b.score !== a.score) return b.score - a.score;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function outfitSlotText(outfit: Outfit): string {
  if (outfit.slot === "home") return "home";
  if (outfit.slot === "out") return "out";
  return outfit.dayType === "formal" ? "formal" : "smart";
}

function pluralize(unit: string): string {
  if (unit.endsWith("tie")) return `${unit.slice(0, -1)}ies`;
  if (unit.endsWith("trouser")) return `${unit}s`;
  return `${unit}s`;
}

function orphanReason(
  item: Item,
  count: number,
  outfits: Outfit[],
  items: Item[],
  laundry: string[],
  weather: WeatherMode,
  rules: RuleSet,
): string {
  if (count === 0) {
    const clean = items.filter((x) => !laundry.includes(x.id));
    if (rules.dressPack === "uniform") {
      if (isTie(item) || isFormalTrouser(item) || isFormalShirt(item) || isUniformLayer(item)) {
        if (!isFormalShirt(item) && clean.filter(isFormalShirt).length === 0) {
          return "No clean formal shirt to pair with it right now.";
        }
        if (!isFormalTrouser(item) && clean.filter(isFormalTrouser).length === 0) {
          return "No clean formal trousers to pair with it right now.";
        }
        if (rules.tiesOnFormalDays && !isTie(item) && clean.filter(isTie).length === 0) {
          return "No clean tie to finish a formal look.";
        }
      }
      if (isSmartTop(item) || isSmartTrouser(item)) {
        if (!isSmartTrouser(item) && clean.filter(isSmartTrouser).length === 0) {
          return "No clean smart-casual trousers to pair with it right now.";
        }
        if (!isSmartTop(item) && clean.filter(isSmartTop).length === 0) {
          return "No clean smart-casual top to pair with it right now.";
        }
      }
    } else if (rules.dressPack === "smart") {
      if (item.category === "accessory") {
        return "The Smart casual pack doesn't use ties — enable School uniform to wear it.";
      }
      if (isSmartCasualTop(item) || isSmartCasualBottom(item) || isSmartCasualLayer(item)) {
        if (!isSmartCasualBottom(item) && clean.filter(isSmartCasualBottom).length === 0) {
          return "No clean smart-casual bottoms to pair with it right now.";
        }
        if (!isSmartCasualTop(item) && clean.filter(isSmartCasualTop).length === 0) {
          return "No clean smart-casual top to pair with it right now.";
        }
      }
    } else if (itemContexts(item).every((context) => context === "dress")) {
      return "No dress-code pack is on — enable School uniform or Smart casual to wear it.";
    }
    if (weather === "warm" && item.category === "layer") {
      return "Layers are off in warm weather — it comes back when it cools down.";
    }
    return "No clean valid look right now — wash a partner to bring it back.";
  }
  const titles = outfits.map((outfit) => `${outfitTitle(outfit, items)} (${outfitSlotText(outfit)})`);
  if (count === 1) return `Only 1 clean look right now — ${titles[0]}.`;
  return `Only ${count} clean looks right now — ${titles.join(" or ")}.`;
}

export type OrphanPiece = {
  item: Item;
  /** Valid outfits that use this item in the current clean wardrobe (0–2). */
  count: number;
  /** Up to 3 valid outfits that use it, best first. */
  outfits: Outfit[];
  reason: string;
};

function findOrphans(
  items: Item[],
  laundry: string[],
  weather: WeatherMode,
  baseline: Baseline,
  rules: RuleSet,
): OrphanPiece[] {
  const orphans: OrphanPiece[] = [];
  for (const item of items) {
    if (laundry.includes(item.id)) continue;
    if (weather === "warm" && item.category === "layer") continue;
    const list = baseline.itemOutfits.get(item.id) ?? [];
    if (list.length > 2) continue;
    const outfits = [...list].sort(compareOutfits).slice(0, 3);
    orphans.push({
      item,
      count: list.length,
      outfits,
      reason: orphanReason(item, list.length, outfits, items, laundry, weather, rules),
    });
  }
  orphans.sort((a, b) => b.count - a.count || a.item.n - b.item.n || (a.item.id < b.item.id ? -1 : 1));
  return orphans;
}

type BottleneckGroup = {
  id: string;
  label: string;
  unit: string;
  match: (item: Item) => boolean;
  pools: PoolKey[];
};

const BOTTLENECK_GROUPS: BottleneckGroup[] = [
  { id: "formal-shirts", label: "Formal shirts", unit: "formal shirt", match: isFormalShirt, pools: ["dressFormal"] },
  {
    id: "dress-trousers",
    label: "Dress trousers",
    unit: "dress trouser",
    match: isDressTrouser,
    pools: ["dressFormal", "dressSmart"],
  },
  { id: "ties", label: "Ties", unit: "tie", match: isTie, pools: ["dressFormal"] },
  {
    id: "smart-tops",
    label: "Smart-casual tops",
    unit: "smart-casual top",
    match: isSmartTop,
    pools: ["dressSmart", "dressFormal"],
  },
  {
    id: "dress-layers",
    label: "Dress layers",
    unit: "dress layer",
    match: isUniformLayer,
    pools: ["dressFormal", "dressSmart"],
  },
  {
    id: "smart-casual-tops",
    label: "Smart-casual tops",
    unit: "smart-casual top",
    match: isSmartCasualTop,
    pools: ["dressSmartCasual"],
  },
  {
    id: "smart-casual-bottoms",
    label: "Smart-casual bottoms",
    unit: "smart-casual bottom",
    match: isSmartCasualBottom,
    pools: ["dressSmartCasual"],
  },
  {
    id: "smart-casual-layers",
    label: "Smart-casual layers",
    unit: "smart-casual layer",
    match: isSmartCasualLayer,
    pools: ["dressSmartCasual"],
  },
  { id: "home-tops", label: "Home tops", unit: "home top", match: isHomeTop, pools: ["home"] },
  { id: "home-bottoms", label: "Home bottoms", unit: "home bottom", match: isHomeBottom, pools: ["home"] },
  { id: "home-layers", label: "Home layers", unit: "home layer", match: isHomeLayer, pools: ["home"] },
  { id: "out-tops", label: "Out tops", unit: "out top", match: isOutTop, pools: ["out"] },
  { id: "out-bottoms", label: "Out bottoms", unit: "out bottom", match: isOutBottom, pools: ["out"] },
  { id: "out-layers", label: "Out layers", unit: "out layer", match: isOutLayer, pools: ["out"] },
];

export type LaundryImpactPool = {
  key: PoolKey;
  label: string;
  before: number;
  after: number;
  lost: number;
  blocks: boolean;
};

export type LaundryImpact = {
  itemId: string;
  label: string;
  totalLost: number;
  pools: LaundryImpactPool[];
  blocksPool: boolean;
};

export type GapBottleneck = Bottleneck & {
  cleanCount: number;
  totalCount: number;
  unit: string;
  cleanItemIds: string[];
  laundryImpact?: LaundryImpact;
};

function findBottlenecks(
  items: Item[],
  laundry: string[],
  weather: WeatherMode,
  baseline: Baseline,
  rules: RuleSet,
): GapBottleneck[] {
  const bottlenecks: GapBottleneck[] = [];
  const active = activePoolKeys(rules);
  for (const group of BOTTLENECK_GROUPS) {
    const groupPools = group.pools.filter((key) => active.has(key));
    if (groupPools.length === 0) continue;
    const members = items.filter(group.match);
    const cleanMembers = members.filter((item) => !laundry.includes(item.id));
    const cleanCount = cleanMembers.length;
    const totalCount = members.length;
    const cleanItemIds = cleanMembers.map((item) => item.id);
    const itemIds = cleanItemIds.length > 0 ? cleanItemIds : members.map((item) => item.id);
    if (totalCount === 0) {
      bottlenecks.push({
        id: group.id,
        title: `No ${group.label.toLowerCase()} in the wardrobe`,
        detail: `Add a ${group.unit} to unlock ${POOL_LABELS[groupPools[0]].toLowerCase()} looks.`,
        severity: "high",
        itemIds: [],
        cleanCount: 0,
        totalCount: 0,
        unit: group.unit,
        cleanItemIds: [],
      });
      continue;
    }

    const primaryKey = groupPools[0];
    let worst: { item: Item; totalLost: number; primaryLost: number; pools: LaundryImpactPool[] } | undefined;
    for (const item of cleanMembers) {
      const counts = baseline.itemPoolCounts.get(item.id) ?? emptyBreakdown();
      const rawPools: LaundryImpactPool[] = POOL_KEYS.map((key) => {
        const before = baseline.byPoolCount[key];
        const lost = counts[key];
        const after = before - lost;
        return { key, label: POOL_LABELS[key], before, after, lost, blocks: lost > 0 && after === 0 };
      })
        .filter((entry) => entry.lost > 0)
        .sort((a, b) => b.lost - a.lost || POOL_ORDER[a.key] - POOL_ORDER[b.key]);
      const primaryPoolEntry = rawPools.find((entry) => entry.key === primaryKey);
      const pools = primaryPoolEntry
        ? [primaryPoolEntry, ...rawPools.filter((entry) => entry.key !== primaryKey)]
        : rawPools;
      const totalLost = pools.reduce((sum, entry) => sum + entry.lost, 0);
      const primaryLost = counts[primaryKey];
      if (
        !worst ||
        primaryLost > worst.primaryLost ||
        (primaryLost === worst.primaryLost &&
          (totalLost > worst.totalLost ||
            (totalLost === worst.totalLost && (item.n < worst.item.n || (item.n === worst.item.n && item.id < worst.item.id)))))
      ) {
        worst = { item, totalLost, primaryLost, pools };
      }
    }

    const hasImpact = Boolean(worst && worst.pools.length > 0);
    const laundryImpact: LaundryImpact | undefined =
      worst && hasImpact
        ? {
            itemId: worst.item.id,
            label: worst.item.shortName,
            totalLost: worst.totalLost,
            pools: worst.pools,
            blocksPool: worst.pools.some((entry) => entry.blocks),
          }
        : undefined;

    const poolBlocked = groupPools.every((key) => baseline.byPoolCount[key] === 0);

    let severity: Bottleneck["severity"];
    if (cleanCount === 0) severity = "high";
    else if (poolBlocked) severity = "medium";
    else if (!hasImpact) severity = "good";
    else if (cleanCount === 1) severity = laundryImpact?.blocksPool ? "high" : "medium";
    else if (laundryImpact?.blocksPool) severity = "high";
    else if (cleanCount <= 2) severity = "medium";
    else if (worst && worst.pools.some((entry) => entry.before > 0 && entry.lost / entry.before >= 0.25)) {
      severity = "medium";
    } else severity = "good";

    let title: string;
    if (cleanCount === 0) title = `No clean ${group.label.toLowerCase()}`;
    else if (cleanCount === 1) title = `Only 1 clean ${group.unit}`;
    else if (cleanCount < totalCount) title = `${cleanCount} of ${totalCount} ${group.label.toLowerCase()} clean`;
    else title = `${cleanCount} clean ${group.label.toLowerCase()}`;

    let detail: string;
    if (cleanCount === 0) {
      detail = `All ${totalCount} ${pluralize(group.unit)} are in laundry — ${POOL_LABELS[groupPools[0]].toLowerCase()} looks are blocked until one is clean.`;
    } else if (poolBlocked) {
      detail = `${POOL_LABELS[groupPools[0]]} looks are blocked right now — check the laundry basket for the missing partner.`;
    } else if (worst && laundryImpact) {
      const affected = worst.pools
        .slice(0, 2)
        .map((entry) => `${entry.label.toLowerCase()} ${entry.before} → ${entry.after}${entry.blocks ? " (blocked)" : ""}`)
        .join(", ");
      detail = `If ${worst.item.shortName} goes to laundry: ${affected}.`;
      if (cleanCount < totalCount) detail = `${cleanCount} of ${totalCount} clean. ${detail}`;
    } else if (weather === "warm" && group.id.endsWith("layers")) {
      detail = "Layers are off in warm weather — no looks depend on it right now.";
    } else {
      detail = "Plenty of clean options in rotation.";
    }

    bottlenecks.push({
      id: group.id,
      title,
      detail,
      severity,
      itemIds,
      cleanCount,
      totalCount,
      unit: group.unit,
      cleanItemIds,
      laundryImpact,
    });
  }
  const severityRank: Record<Bottleneck["severity"], number> = { high: 0, medium: 1, good: 2 };
  const groupOrder = new Map(BOTTLENECK_GROUPS.map((group, index) => [group.id, index]));
  bottlenecks.sort(
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] ||
      a.cleanCount - b.cleanCount ||
      (groupOrder.get(a.id) ?? 0) - (groupOrder.get(b.id) ?? 0),
  );
  return bottlenecks;
}

/* ------------------------------------------------------------------ */
/* Gap candidates                                                      */
/* ------------------------------------------------------------------ */

export type GapCandidate = {
  id: string;
  label: string;
  category: Category;
  subcategory: Subcategory;
  color: ColorFamily;
  colorLabel: string;
  colorHex: string;
  warmth: 1 | 2 | 3 | 4 | 5;
  contexts: ItemContext[];
  uniform: UniformRole[];
  smartCasual: boolean;
  /** The hypothetical item used for the simulation (id `gap-<archetype>`). */
  item: Item;
  /** Exact number of new valid outfits the piece unlocks. */
  newCount: number;
  byPool: PoolBreakdown;
  /** Up to 4 example new looks, picked for variety. */
  examples: Outfit[];
  partners: { tops: number; bottoms: number; layers: number; accessories: number };
  /** True when the wardrobe already has a piece with the same type + colour. */
  duplicate: boolean;
  existingItemIds: string[];
  reason: string;
  why: string;
};

export type GapAnalysis = {
  /** Top 5 missing archetypes ranked by new outfits unlocked. */
  missing: GapCandidate[];
  /** Top 5 dress-code archetypes, so formal/smart gaps stay visible. */
  dressGaps: GapCandidate[];
  orphans: OrphanPiece[];
  bottlenecks: GapBottleneck[];
  totalOutfits: number;
  byPool: PoolBreakdown;
  weather: WeatherMode;
  dressPack: "uniform" | "smart" | null;
};

function exampleScore(outfit: Outfit, byId: Map<string, Item>, weather: WeatherMode): number {
  const top = byId.get(outfit.topId);
  const bottom = byId.get(outfit.bottomId);
  if (!top || !bottom) return 0;
  const layers = outfitLayerIds(outfit)
    .map((id) => byId.get(id))
    .filter((item): item is Item => Boolean(item));
  const accessory = outfit.accessoryId ? byId.get(outfit.accessoryId) : undefined;
  let score = colorPairScore(top, bottom);
  for (const layer of layers) score += (colorPairScore(layer, top) + colorPairScore(layer, bottom)) / 2;
  if (accessory) score += colorPairScore(accessory, top) / 2;
  if (weather === "cold" && layers.length > 0) score += 3;
  if (weather === "mild" && layers.length === 1) score += 2;
  if (weather === "warm" && layers.length === 0) score += 2;
  return score;
}

function pickExamples(outfits: Outfit[], items: Item[], weather: WeatherMode, limit: number): Outfit[] {
  if (outfits.length === 0) return [];
  const byId = new Map(items.map((item) => [item.id, item]));
  const scored = outfits
    .map((outfit) => ({ outfit, score: exampleScore(outfit, byId, weather) }))
    .sort((a, b) => b.score - a.score || (a.outfit.id < b.outfit.id ? -1 : a.outfit.id > b.outfit.id ? 1 : 0));
  const picked: Outfit[] = [];
  const seen = new Set<string>();
  const bottoms = new Set<string>();
  const tops = new Set<string>();
  for (const entry of scored) {
    if (picked.length >= limit) break;
    if (seen.has(entry.outfit.id) || bottoms.has(entry.outfit.bottomId) || tops.has(entry.outfit.topId)) continue;
    seen.add(entry.outfit.id);
    bottoms.add(entry.outfit.bottomId);
    tops.add(entry.outfit.topId);
    picked.push(entry.outfit);
  }
  for (const entry of scored) {
    if (picked.length >= limit) break;
    if (seen.has(entry.outfit.id) || bottoms.has(entry.outfit.bottomId)) continue;
    seen.add(entry.outfit.id);
    bottoms.add(entry.outfit.bottomId);
    picked.push(entry.outfit);
  }
  for (const entry of scored) {
    if (picked.length >= limit) break;
    if (seen.has(entry.outfit.id)) continue;
    seen.add(entry.outfit.id);
    picked.push(entry.outfit);
  }
  return picked;
}

function joinWithAnd(parts: string[]): string {
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function buildReason(
  label: string,
  item: Item,
  count: number,
  byPool: PoolBreakdown,
  partners: { tops: number; bottoms: number; layers: number; accessories: number },
  roles: CandidateRole[],
  duplicate: boolean,
): string {
  const poolParts: string[] = [];
  if (byPool.dressFormal > 0) poolParts.push(`${byPool.dressFormal} formal`);
  if (byPool.dressSmart > 0) poolParts.push(`${byPool.dressSmart} smart`);
  if (byPool.dressSmartCasual > 0) poolParts.push(`${byPool.dressSmartCasual} smart-casual`);
  if (byPool.home > 0) poolParts.push(`${byPool.home} home`);
  if (byPool.out > 0) poolParts.push(`${byPool.out} out`);
  const poolSummary = poolParts.length > 0 ? ` (${poolParts.join(", ")})` : "";
  const partnerParts: string[] = [];
  const add = (n: number, singular: string, plural: string) => {
    if (n > 0) partnerParts.push(`${n} ${n === 1 ? singular : plural}`);
  };
  if (item.category === "top") {
    add(partners.bottoms, "bottom", "bottoms");
    add(partners.layers, "layer", "layers");
    add(partners.accessories, "tie", "ties");
  } else if (item.category === "bottom") {
    add(partners.tops, "top", "tops");
    add(partners.layers, "layer", "layers");
    add(partners.accessories, "tie", "ties");
  } else if (item.category === "layer") {
    add(partners.tops, "top", "tops");
    add(partners.bottoms, "bottom", "bottoms");
    add(partners.accessories, "tie", "ties");
  } else {
    add(partners.tops, "shirt", "shirts");
    add(partners.bottoms, "trouser", "trousers");
    add(partners.layers, "layer", "layers");
  }
  const partnerText = joinWithAnd(partnerParts) || "your clean pieces";
  const lead = duplicate ? `Second ${label.toLowerCase()}` : `New ${label.toLowerCase()}`;
  let reason = `${lead} — pairs with ${partnerText}, unlocking +${count} new look${count === 1 ? "" : "s"}${poolSummary}.`;
  if (item.category === "top" && roles.includes("layer") && partners.tops > 0) {
    reason += ` Also works as a layer over ${partners.tops} ${partners.tops === 1 ? "top" : "tops"}.`;
  }
  return reason;
}

function rankGapCandidates(
  items: Item[],
  laundry: string[],
  weather: WeatherMode,
  rules: RuleSet,
): { missing: GapCandidate[]; dressGaps: GapCandidate[] } {
  const scored: Array<{ archetype: GapArchetype; item: Item; count: number; byPool: PoolBreakdown; order: number }> = [];
  GAP_ARCHETYPES.forEach((archetype, order) => {
    if (weather === "warm" && archetype.category === "layer") return;
    const item = archetypeToItem(archetype);
    const result = enumerateNewOutfits(items, item, laundry, weather, rules, false);
    if (result.count > 0) scored.push({ archetype, item, count: result.count, byPool: result.byPool, order });
  });
  scored.sort((a, b) => b.count - a.count || a.order - b.order);
  const toCandidate = ({ archetype, item, count, byPool }: (typeof scored)[number]): GapCandidate => {
    const detail = enumerateNewOutfits(items, item, laundry, weather, rules, true);
    const examples = pickExamples(detail.outfits, [...items, item], weather, 4);
    const existing = items.filter(
      (candidate) =>
        candidate.category === item.category &&
        candidate.subcategory === item.subcategory &&
        candidate.color === item.color &&
        candidate.pattern === item.pattern,
    );
    const partners = {
      tops: detail.partnerRoles.tops.size,
      bottoms: detail.partnerRoles.bottoms.size,
      layers: detail.partnerRoles.layers.size,
      accessories: detail.partnerRoles.accessories.size,
    };
    const roles = candidateRoles(item);
    return {
      id: archetype.id,
      label: archetype.label,
      category: archetype.category,
      subcategory: archetype.subcategory,
      color: archetype.color,
      colorLabel: item.colorLabel,
      colorHex: item.colorHex,
      warmth: archetype.warmth,
      contexts: [...archetype.contexts],
      uniform: [...item.uniform],
      smartCasual: Boolean(item.smartCasual),
      item,
      newCount: count,
      byPool: { ...byPool },
      examples,
      partners,
      duplicate: existing.length > 0,
      existingItemIds: existing.map((candidate) => candidate.id),
      reason: buildReason(archetype.label, item, count, byPool, partners, roles, existing.length > 0),
      why: archetype.why,
    };
  };
  const missing = scored.slice(0, 5).map(toCandidate);
  const missingIds = new Set(missing.map((candidate) => candidate.id));
  const dressGaps =
    rules.dressPack === null
      ? []
      : scored
          .filter((entry) => entry.archetype.contexts.includes("dress") && !missingIds.has(entry.archetype.id))
          .slice(0, 5)
          .map(toCandidate);
  return { missing, dressGaps };
}

export function analyzeGaps(
  items: Item[],
  laundry: string[],
  worn: Record<string, WearRecord>,
  weather: WeatherMode,
  todayIso: string,
  learning?: LearningProfile,
  rules: RuleSet = DEFAULT_RULES,
): GapAnalysis {
  const baseline = computeBaseline(items, laundry, worn, weather, todayIso, learning, rules);
  const { missing, dressGaps } = rankGapCandidates(items, laundry, weather, rules);
  return {
    missing,
    dressGaps,
    orphans: findOrphans(items, laundry, weather, baseline, rules),
    bottlenecks: findBottlenecks(items, laundry, weather, baseline, rules),
    totalOutfits: baseline.total,
    byPool: { ...baseline.byPoolCount },
    weather,
    dressPack: rules.dressPack,
  };
}

/* ------------------------------------------------------------------ */
/* Wishlist sandbox                                                    */
/* ------------------------------------------------------------------ */

export type GapFill = {
  kind: "missing" | "orphan" | "bottleneck";
  id: string;
  label: string;
  detail: string;
};

export type WishlistSimulation = {
  item: Item;
  /** Up to 6 example new looks, best first. */
  newOutfits: Outfit[];
  /** Exact number of new valid outfits the piece would unlock. */
  newCount: number;
  byPool: PoolBreakdown;
  fillsGaps: GapFill[];
  archetypeId?: string;
  duplicate: boolean;
  reason: string;
};

function computeFillsGaps(
  items: Item[],
  laundry: string[],
  weather: WeatherMode,
  baseline: Baseline,
  candidate: Item,
  detail: Enumeration,
  rules: RuleSet,
): GapFill[] {
  const fills: GapFill[] = [];
  const seen = new Set<string>();
  const push = (fill: GapFill) => {
    const key = `${fill.kind}:${fill.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    fills.push(fill);
  };

  const archetype = GAP_ARCHETYPES.find(
    (entry) =>
      entry.category === candidate.category &&
      entry.subcategory === candidate.subcategory &&
      entry.color === candidate.color &&
      contextsOverlap(entry.contexts, itemContexts(candidate)),
  );
  if (archetype && detail.count > 0) {
    push({
      kind: "missing",
      id: archetype.id,
      label: archetype.label,
      detail: `Fills the “${archetype.label}” gap — +${detail.count} new outfit${detail.count === 1 ? "" : "s"}.`,
    });
  }

  const orphans = findOrphans(items, laundry, weather, baseline, rules);
  for (const orphan of orphans) {
    const gained = detail.partnerOutfitCounts.get(orphan.item.id) ?? 0;
    if (gained > 0) {
      push({
        kind: "orphan",
        id: orphan.item.id,
        label: orphan.item.shortName,
        detail: `Gives ${orphan.item.shortName} ${gained} more look${gained === 1 ? "" : "s"} (was ${orphan.count}).`,
      });
    }
  }

  const bottlenecks = findBottlenecks(items, laundry, weather, baseline, rules);
  for (const bottleneck of bottlenecks) {
    if (bottleneck.severity === "good") continue;
    const group = BOTTLENECK_GROUPS.find((entry) => entry.id === bottleneck.id);
    if (!group || !group.match(candidate)) continue;
    const gainParts = group.pools
      .filter((key) => detail.byPool[key] > 0)
      .map((key) => `+${detail.byPool[key]} ${POOL_LABELS[key].toLowerCase()}`);
    const gain = group.pools.reduce((sum, key) => sum + detail.byPool[key], 0);
    if (gain <= 0) continue;
    push({
      kind: "bottleneck",
      id: bottleneck.id,
      label: bottleneck.title,
      detail: `${bottleneck.title} — adds ${joinWithAnd(gainParts)} look${gain === 1 ? "" : "s"} and a spare for laundry days.`,
    });
  }

  for (const key of POOL_KEYS) {
    if (baseline.byPoolCount[key] === 0 && detail.byPool[key] > 0) {
      push({
        kind: "bottleneck",
        id: `pool-${key}`,
        label: `Unblocks ${POOL_LABELS[key].toLowerCase()} looks`,
        detail: `${POOL_LABELS[key]} looks go from 0 to ${detail.byPool[key]} with this piece.`,
      });
    }
  }

  return fills;
}

export function countNewOutfitsForDraft(
  items: Item[],
  laundry: string[],
  weather: WeatherMode,
  draft: WishlistDraft | WishlistItem,
  rules: RuleSet = DEFAULT_RULES,
): { newCount: number; byPool: PoolBreakdown } {
  const item = wishlistDraftToItem(draft, "wishlist-preview");
  const detail = enumerateNewOutfits(items, item, laundry, weather, rules, false);
  return { newCount: detail.count, byPool: { ...detail.byPool } };
}

export function simulateWishlistItem(
  items: Item[],
  laundry: string[],
  worn: Record<string, WearRecord>,
  weather: WeatherMode,
  todayIso: string,
  learning: LearningProfile | undefined,
  draft: WishlistDraft | WishlistItem,
  rules: RuleSet = DEFAULT_RULES,
): WishlistSimulation {
  const item = wishlistDraftToItem(draft, "wishlist-preview");
  const detail = enumerateNewOutfits(items, item, laundry, weather, rules, true);
  const newOutfits = pickExamples(detail.outfits, [...items, item], weather, 6);
  const baseline = computeBaseline(items, laundry, worn, weather, todayIso, learning, rules);
  const fillsGaps = computeFillsGaps(items, laundry, weather, baseline, item, detail, rules);
  const existing = items.filter(
    (candidate) =>
      candidate.category === item.category &&
      candidate.subcategory === item.subcategory &&
      candidate.color === item.color &&
      candidate.pattern === item.pattern,
  );
  const archetype = GAP_ARCHETYPES.find(
    (entry) =>
      entry.category === item.category &&
      entry.subcategory === item.subcategory &&
      entry.color === item.color &&
      contextsOverlap(entry.contexts, itemContexts(item)),
  );
  const partners = {
    tops: detail.partnerRoles.tops.size,
    bottoms: detail.partnerRoles.bottoms.size,
    layers: detail.partnerRoles.layers.size,
    accessories: detail.partnerRoles.accessories.size,
  };
  const reason =
    detail.count > 0
      ? buildReason(item.name, item, detail.count, detail.byPool, partners, candidateRoles(item), existing.length > 0)
      : "No new valid outfits with the current clean wardrobe and weather — try another colour, warmth or context.";
  return {
    item,
    newOutfits,
    newCount: detail.count,
    byPool: { ...detail.byPool },
    fillsGaps,
    archetypeId: archetype?.id,
    duplicate: existing.length > 0,
    reason,
  };
}

export function wishlistDraftFromArchetype(candidate: GapCandidate): WishlistDraft {
  return {
    name: candidate.label,
    category: candidate.category,
    subcategory: candidate.subcategory,
    color: candidate.color,
    warmth: candidate.warmth,
    contexts: [...candidate.contexts],
    uniform: [...candidate.uniform],
    smartCasual: candidate.smartCasual,
  };
}
