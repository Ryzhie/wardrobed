import type { Item } from "../types";

/**
 * Fit data for the mannequin stage.
 *
 * Every wardrobe cutout is a 1000x1200 transparent PNG, trimmed and centred
 * with 64px padding. Tops span the full trimmed width and are centred
 * vertically; bottoms and ties span the full trimmed height and are centred
 * horizontally. A single content aspect ratio per item is therefore enough to
 * recover the exact content box inside the PNG.
 */
export const MANNEQUIN_ASPECT: Record<string, number> = {
  "01": 1.0,
  "02": 1.0,
  "03": 1.0,
  "04": 0.86,
  "05": 0.86,
  "06": 1.0,
  "07": 0.95,
  "08": 0.95,
  "09": 0.95,
  "10": 0.5,
  "11": 0.5,
  "12": 0.5,
  "13": 0.5,
  "14": 1.1,
  "15": 0.48,
  "16": 0.25,
  "17": 0.25,
  "18": 0.82,
};

export const STAGE_W = 600;
export const STAGE_H = 750;

export type StageBox = { left: number; top: number; width: number; height: number };

export function contentAspect(item: Item): number {
  const known = MANNEQUIN_ASPECT[item.id];
  if (known) return known;
  if (item.category === "accessory") return 0.27;
  if (item.category === "bottom") return item.subcategory === "shorts" ? 1.08 : 0.52;
  if (item.category === "layer") return item.subcategory === "puffer" ? 0.66 : 0.9;
  return 1;
}

/** Normalised content box (0..1 of the 1000x1200 PNG) for an item. */
export function contentBox(item: Item): { x: number; y: number; w: number; h: number } {
  const aspect = contentAspect(item);
  const fullHeight =
    item.category === "accessory" || (item.category === "bottom" && item.subcategory !== "shorts");
  if (fullHeight) {
    const h = 0.893;
    const w = Math.min(0.92, aspect * 1.0716);
    return { x: 0.5 - w / 2, y: 0.053, w, h };
  }
  const w = 0.872;
  const h = Math.min(0.92, 0.72667 / aspect);
  return { x: 0.064, y: 0.5 - h / 2, w, h };
}

export function placeTop(item: Item): StageBox {
  const fit = item.fit;
  let width = 202;
  let top = 96;
  switch (item.subcategory) {
    case "shirt":
      width = 204;
      top = 90;
      break;
    case "tshirt":
      width = fit === "relaxed" || fit === "boxy" ? 226 : 204;
      top = 102;
      break;
    case "sweatshirt":
      width = fit === "relaxed" || fit === "boxy" ? 216 : 206;
      top = 96;
      break;
    case "jumper":
      width = 204;
      top = 96;
      break;
    case "polo":
      width = fit === "relaxed" ? 210 : 204;
      top = 96;
      break;
    case "longsleeve":
      width = 198;
      top = 96;
      break;
    default:
      break;
  }
  const natural = width / contentAspect(item);
  const hem = 316;
  const target = hem - top;
  if (natural >= target) {
    return { left: (STAGE_W - width) / 2, top, width, height: natural };
  }
  const height = Math.min(target, natural * 1.22);
  return { left: (STAGE_W - width) / 2, top: hem - height, width, height };
}

export function placeBottom(item: Item): StageBox {
  const isShorts = item.subcategory === "shorts";
  const top = isShorts ? 300 : 310;
  const bottom = isShorts ? 502 : 704;
  const height = bottom - top;
  const width = height * contentAspect(item);
  return { left: (STAGE_W - width) / 2, top, width, height };
}

export function placeLayer(item: Item, topBox: StageBox): StageBox {
  let k = 1.1;
  let extra = 8;
  let dy = -6;
  switch (item.subcategory) {
    case "puffer":
      k = 1.16;
      extra = 14;
      dy = -8;
      break;
    case "hoodie":
      k = 1.12;
      extra = 10;
      dy = -6;
      break;
    case "trackjacket":
      k = 1.08;
      extra = 6;
      dy = -4;
      break;
    case "sweatshirt":
      k = 1.1;
      extra = 8;
      dy = -4;
      break;
    default:
      break;
  }
  const width = topBox.width * k + extra;
  const height = width / contentAspect(item);
  return { left: (STAGE_W - width) / 2, top: topBox.top + dy, width, height };
}

export function placeTie(item: Item, topBox: StageBox, layer?: Item | null): StageBox {
  const height = 158;
  const width = height * contentAspect(item);
  const top = layer ? topBox.top + (layer.subcategory === "sweatshirt" ? 16 : 44) : topBox.top + 12;
  return { left: (STAGE_W - width) / 2, top, width, height };
}

/**
 * Approximate clickable hit zone (stage coordinates) for a worn sprite.
 * The sprite itself always covers the full 600x750 stage; the hit zone only
 * decides which garment a click lands on.
 */
export function wornHitBox(item: Item, role: "top" | "bottom" | "layer" | "tie"): StageBox {
  if (role === "tie") return { left: 280, top: 104, width: 40, height: 172 };
  if (role === "layer") return { left: 156, top: 80, width: 288, height: 286 };
  if (role === "bottom") {
    const isShorts = item.subcategory === "shorts";
    return { left: 212, top: 300, width: 176, height: isShorts ? 214 : 422 };
  }
  return { left: 164, top: 100, width: 272, height: 242 };
}
