import type { Item } from "../types";
import { DAY_TYPE_SHORT, slotLabel, weatherLabel } from "./date";
import {
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  resolveSharedItems,
  sharedLookCheckMax,
  sharedLookCheckTotal,
  sharedLookPassed,
  type SharedLook,
  type SharedLookItem,
  type SharedLookRole,
} from "./share";
import { STAGE_H, STAGE_W, placeBottom, placeLayer, placeTie, placeTop, type StageBox } from "../components/mannequinFit";
import { stylingVariantKey, wornSprite } from "../components/wornSprites";
import figureUrl from "../assets/mannequin/figure.svg";

/**
 * Canvas renderer for the shareable "Why this works" look card.
 *
 * Draws a designed 1080x1350 card (paper + grain, Wardrobed wordmark, the
 * mannequin stage with the look's worn sprites, outfit title, slot/day/weather
 * chips, palette, pieces, the dark five-check scorecard with total and Pass
 * badge, reasons and footer) and exports it as a PNG blob. No DOM screenshot,
 * no backend, no AI — the same look always produces the same card.
 */

const W = SHARE_CARD_WIDTH;
const H = SHARE_CARD_HEIGHT;
const FONT_DISPLAY = '"Fraunces", Georgia, "Times New Roman", serif';
const FONT_SANS = '"Manrope", "Helvetica Neue", Arial, sans-serif';

const C = {
  paper: "#f0efec",
  card: "#fbf9f4",
  card2: "#f3f0e8",
  ink: "#191713",
  inkSoft: "#4f4a42",
  inkFaint: "#645f56",
  line: "#d8d3c7",
  lineStrong: "#c2bcac",
  rust: "#b5502a",
  rustDark: "#8f3d1e",
  sageSoft: "#e1e8de",
  gold: "#f2c879",
  cream: "#fffdf8",
};

const ROLE_LABELS: Record<SharedLookRole, string> = {
  top: "TOP",
  bottom: "BOTTOM",
  layer: "LAYER",
  tie: "TIE",
};

type CardImages = {
  figure: HTMLImageElement | null;
  sprites: Map<string, HTMLImageElement | null>;
  flats: Map<string, HTMLImageElement | null>;
};

/* ------------------------------------------------------------------ */
/* Small canvas helpers                                                */
/* ------------------------------------------------------------------ */

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function measureSpaced(ctx: CanvasRenderingContext2D, text: string, spacing: number): number {
  let width = 0;
  for (const ch of Array.from(text)) width += ctx.measureText(ch).width + spacing;
  return Math.max(0, width - spacing);
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
  align: "left" | "right" | "center" = "left",
): number {
  const total = measureSpaced(ctx, text, spacing);
  let cursor = align === "right" ? x - total : align === "center" ? x - total / 2 : x;
  const previousAlign = ctx.textAlign;
  ctx.textAlign = "left";
  for (const ch of Array.from(text)) {
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + spacing;
  }
  ctx.textAlign = previousAlign;
  return total;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bg: string,
  stroke: string | null,
  text: string,
  color: string,
  font: string,
  spacing = 0,
) {
  roundRectPath(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  if (!text) return;
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const textW = spacing > 0 ? measureSpaced(ctx, text, spacing) : ctx.measureText(text).width;
  const tx = x + (w - textW) / 2;
  const ty = y + h / 2 + 1;
  if (spacing > 0) drawSpacedText(ctx, text, tx, ty, spacing);
  else ctx.fillText(text, tx, ty);
  ctx.textBaseline = "alphabetic";
}

function drawCheck(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string, lineWidth: number) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx - size, cy);
  ctx.lineTo(cx - size * 0.25, cy + size * 0.72);
  ctx.lineTo(cx + size, cy - size * 0.68);
  ctx.stroke();
  ctx.restore();
}

function drawSparkle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + r * 0.18, cy - r * 0.18, cx + r, cy);
  ctx.quadraticCurveTo(cx + r * 0.18, cy + r * 0.18, cx, cy + r);
  ctx.quadraticCurveTo(cx - r * 0.18, cy + r * 0.18, cx - r, cy);
  ctx.quadraticCurveTo(cx - r * 0.18, cy - r * 0.18, cx, cy - r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): { lines: string[]; truncated: boolean } {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  const flush = () => {
    if (current) {
      lines.push(current);
      current = "";
    }
  };
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    flush();
    if (ctx.measureText(word).width <= maxWidth) {
      current = word;
      continue;
    }
    let chunk = "";
    for (const ch of Array.from(word)) {
      if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    current = chunk;
  }
  flush();
  if (lines.length <= maxLines) return { lines, truncated: false };
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.replace(/[\s,;:.-]+$/, "")}…`;
  return { lines: kept, truncated: true };
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out.replace(/\s+$/, "")}…`;
}

function fitTitle(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) {
  for (const size of [44, 40, 36, 32]) {
    ctx.font = `600 ${size}px ${FONT_DISPLAY}`;
    const wrapped = wrapLines(ctx, text, maxWidth, maxLines);
    if (!wrapped.truncated) return { size, lines: wrapped.lines, lineHeight: Math.round(size * 1.09) };
  }
  ctx.font = `600 32px ${FONT_DISPLAY}`;
  const wrapped = wrapLines(ctx, text, maxWidth, maxLines);
  return { size: 32, lines: wrapped.lines, lineHeight: 35 };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0").slice(0, 6);
  const value = parseInt(full, 16);
  if (!Number.isFinite(value)) return [154, 155, 156];
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const mix = (channel: number) =>
    Math.round(amount >= 0 ? channel + (255 - channel) * amount : channel * (1 + amount));
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

function isLight(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function grainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const size = 160;
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const octx = off.getContext("2d");
  if (!octx) return null;
  const rand = mulberry32(20261227);
  const image = octx.createImageData(size, size);
  const cell = 2;
  const cells = size / cell;
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const v = rand();
      const dark = v > 0.5;
      const alpha = Math.floor(Math.abs(v - 0.5) * 2 * 12);
      for (let dy = 0; dy < cell; dy++) {
        for (let dx = 0; dx < cell; dx++) {
          const i = ((cy * cell + dy) * size + (cx * cell + dx)) * 4;
          image.data[i] = dark ? 25 : 255;
          image.data[i + 1] = dark ? 23 : 253;
          image.data[i + 2] = dark ? 19 : 248;
          image.data[i + 3] = alpha;
        }
      }
    }
  }
  octx.putImageData(image, 0, 0);
  return ctx.createPattern(off, "repeat");
}

/* ------------------------------------------------------------------ */
/* Fonts + images                                                      */
/* ------------------------------------------------------------------ */

let fontsPromise: Promise<void> | null = null;

function ensureFonts(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  if (!fontsPromise) {
    const specs = [
      '500 44px "Fraunces"',
      '600 44px "Fraunces"',
      '700 44px "Fraunces"',
      '500 20px "Manrope"',
      '600 20px "Manrope"',
      '700 20px "Manrope"',
      '800 20px "Manrope"',
    ];
    fontsPromise = Promise.all(specs.map((spec) => document.fonts.load(spec).catch(() => [])))
      .then(() => document.fonts.ready.catch(() => undefined))
      .then(() => undefined);
  }
  return fontsPromise;
}

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const cached = imageCache.get(url);
  if (cached) return cached;
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  imageCache.set(url, promise);
  return promise;
}

async function loadCardImages(look: SharedLook, resolved: Item[]): Promise<CardImages> {
  const figurePromise = loadImage(figureUrl);
  const spritePromises = new Map<string, Promise<HTMLImageElement | null>>();
  const flatPromises = new Map<string, Promise<HTMLImageElement | null>>();
  look.items.forEach((entry, index) => {
    const item = resolved[index];
    if (!item) return;
    const variant = stylingVariantKey(look.styling?.[entry.id]);
    if (!item.custom) {
      const spriteUrl = wornSprite(entry.id, variant);
      if (spriteUrl) {
        spritePromises.set(entry.id, loadImage(spriteUrl));
        return;
      }
    }
    if (item.image) flatPromises.set(entry.id, loadImage(item.image));
  });
  const [figure, sprites, flats] = await Promise.all([
    figurePromise,
    Promise.all([...spritePromises.entries()].map(async ([id, promise]) => [id, await promise] as const)),
    Promise.all([...flatPromises.entries()].map(async ([id, promise]) => [id, await promise] as const)),
  ]);
  return { figure, sprites: new Map(sprites), flats: new Map(flats) };
}

/* ------------------------------------------------------------------ */
/* Card sections                                                       */
/* ------------------------------------------------------------------ */

function drawBackground(ctx: CanvasRenderingContext2D) {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#f4f0e8");
  bg.addColorStop(1, "#e7e2d6");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const rustGlow = ctx.createRadialGradient(W * 0.88, H * 0.04, 20, W * 0.88, H * 0.04, 640);
  rustGlow.addColorStop(0, "rgba(181,80,42,0.10)");
  rustGlow.addColorStop(1, "rgba(181,80,42,0)");
  ctx.fillStyle = rustGlow;
  ctx.fillRect(0, 0, W, H);

  const navyGlow = ctx.createRadialGradient(W * 0.08, H * 0.96, 20, W * 0.08, H * 0.96, 640);
  navyGlow.addColorStop(0, "rgba(29,44,71,0.08)");
  navyGlow.addColorStop(1, "rgba(29,44,71,0)");
  ctx.fillStyle = navyGlow;
  ctx.fillRect(0, 0, W, H);

  const grain = grainPattern(ctx);
  if (grain) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  ctx.save();
  ctx.shadowColor = "rgba(23,22,18,0.16)";
  ctx.shadowBlur = 48;
  ctx.shadowOffsetY = 20;
  roundRectPath(ctx, 32, 32, W - 64, H - 64, 40);
  ctx.fillStyle = C.card;
  ctx.fill();
  ctx.restore();

  roundRectPath(ctx, 32, 32, W - 64, H - 64, 40);
  ctx.strokeStyle = "rgba(25,23,19,0.10)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  roundRectPath(ctx, 32, 32, W - 64, H - 64, 40);
  ctx.clip();
  const topGlow = ctx.createLinearGradient(0, 32, 0, 340);
  topGlow.addColorStop(0, "rgba(240,217,205,0.34)");
  topGlow.addColorStop(1, "rgba(240,217,205,0)");
  ctx.fillStyle = topGlow;
  ctx.fillRect(32, 32, W - 64, 320);
  ctx.restore();
}

function drawHeader(ctx: CanvasRenderingContext2D, look: SharedLook) {
  const x = 88;
  const y = 88;

  roundRectPath(ctx, x, y, 56, 56, 16);
  ctx.fillStyle = C.rust;
  ctx.fill();
  ctx.save();
  ctx.strokeStyle = C.cream;
  ctx.lineWidth = 3.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const cx = x + 28;
  const cy = y + 28;
  ctx.beginPath();
  ctx.arc(cx, cy - 13, 5, Math.PI * 0.9, Math.PI * 2.1);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - 8);
  ctx.lineTo(cx, cy - 4);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - 4);
  ctx.lineTo(cx - 17, cy + 12);
  ctx.lineTo(cx + 17, cy + 12);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = C.ink;
  ctx.font = `600 38px ${FONT_DISPLAY}`;
  ctx.fillText("Wardrobed", x + 72, y + 32);
  const brandW = ctx.measureText("Wardrobed").width;
  ctx.fillStyle = C.rustDark;
  ctx.fillText(".", x + 72 + brandW, y + 32);
  ctx.fillStyle = C.inkFaint;
  ctx.font = `800 11.5px ${FONT_SANS}`;
  drawSpacedText(ctx, "DETERMINISTIC OUTFIT STUDIO", x + 73, y + 53, 2.2);

  const slotText = slotLabel(look.slot, look.dressPack ?? "uniform").toUpperCase();
  const metaText = `${DAY_TYPE_SHORT[look.dayType]} · ${weatherLabel(look.weather)}`;
  ctx.font = `800 12.5px ${FONT_SANS}`;
  const slotW = measureSpaced(ctx, slotText, 1.4) + 28;
  ctx.font = `700 14px ${FONT_SANS}`;
  const metaW = ctx.measureText(metaText).width + 28;
  let px = 992 - slotW;
  drawPill(ctx, px, 92, slotW, 34, C.ink, null, slotText, C.cream, `800 12.5px ${FONT_SANS}`, 1.4);
  px -= 10 + metaW;
  drawPill(ctx, px, 92, metaW, 34, C.card2, C.line, metaText, C.inkSoft, `700 14px ${FONT_SANS}`);
}

function stageBoxes(look: SharedLook, resolved: Item[]): Map<number, StageBox> {
  const boxes = new Map<number, StageBox>();
  const topIndex = look.items.findIndex((entry) => entry.role === "top");
  const bottomIndex = look.items.findIndex((entry) => entry.role === "bottom");
  const layerIndexes = look.items
    .map((entry, index) => (entry.role === "layer" ? index : -1))
    .filter((index) => index >= 0);
  const tieIndex = look.items.findIndex((entry) => entry.role === "tie");
  let topBox: StageBox | null = null;
  if (topIndex >= 0 && resolved[topIndex]) {
    topBox = placeTop(resolved[topIndex]);
    boxes.set(topIndex, topBox);
  }
  if (bottomIndex >= 0 && resolved[bottomIndex]) {
    boxes.set(bottomIndex, placeBottom(resolved[bottomIndex]));
  }
  let prevBox: StageBox = topBox ?? { left: 198, top: 96, width: 204, height: 204 };
  let outerLayer: Item | null = null;
  for (const index of layerIndexes) {
    const item = resolved[index];
    if (!item) continue;
    const box = placeLayer(item, prevBox);
    boxes.set(index, box);
    prevBox = box;
    outerLayer = item;
  }
  if (tieIndex >= 0 && resolved[tieIndex]) {
    boxes.set(tieIndex, placeTie(resolved[tieIndex], topBox ?? { left: 198, top: 96, width: 204, height: 204 }, outerLayer));
  }
  return boxes;
}

function drawFallbackTie(ctx: CanvasRenderingContext2D, entry: SharedLookItem, x: number, y: number, w: number, h: number) {
  const cx = x + w / 2;
  ctx.save();
  ctx.shadowColor = "rgba(40,28,12,0.25)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 4;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.28, y);
  ctx.lineTo(cx + w * 0.28, y);
  ctx.lineTo(cx + w * 0.36, y + h * 0.1);
  ctx.lineTo(cx + w * 0.2, y + h * 0.16);
  ctx.lineTo(cx - w * 0.2, y + h * 0.16);
  ctx.lineTo(cx - w * 0.36, y + h * 0.1);
  ctx.closePath();
  ctx.fillStyle = entry.colorHex;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.2, y + h * 0.16);
  ctx.lineTo(cx + w * 0.2, y + h * 0.16);
  ctx.lineTo(cx + w * 0.46, y + h * 0.62);
  ctx.lineTo(cx + w * 0.16, y + h);
  ctx.lineTo(cx - w * 0.16, y + h);
  ctx.lineTo(cx - w * 0.46, y + h * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.2, y + h * 0.16);
  ctx.lineTo(cx + w * 0.2, y + h * 0.16);
  ctx.lineTo(cx + w * 0.46, y + h * 0.62);
  ctx.lineTo(cx + w * 0.16, y + h);
  ctx.lineTo(cx - w * 0.16, y + h);
  ctx.lineTo(cx - w * 0.46, y + h * 0.62);
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = entry.secondaryHex ?? "#d9a6c9";
  ctx.lineWidth = Math.max(2, h * 0.035);
  for (let i = -2; i < 9; i++) {
    ctx.beginPath();
    ctx.moveTo(x - w, y + h * (0.1 + i * 0.13));
    ctx.lineTo(x + w * 2, y + h * (i * 0.13));
    ctx.stroke();
  }
  ctx.restore();
}

function drawFallbackPiece(ctx: CanvasRenderingContext2D, entry: SharedLookItem, x: number, y: number, w: number, h: number) {
  if (entry.role === "tie") {
    drawFallbackTie(ctx, entry, x, y, w, h);
    return;
  }
  ctx.save();
  ctx.shadowColor = "rgba(40,28,12,0.24)";
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 6;
  roundRectPath(ctx, x, y, w, h, Math.min(18, w * 0.12));
  const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
  gradient.addColorStop(0, shade(entry.colorHex, 0.16));
  gradient.addColorStop(1, shade(entry.colorHex, -0.18));
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.restore();
  roundRectPath(ctx, x, y, w, h, Math.min(18, w * 0.12));
  ctx.strokeStyle = "rgba(23,22,18,0.18)";
  ctx.lineWidth = 2;
  ctx.stroke();
  const light = isLight(entry.colorHex);
  ctx.fillStyle = light ? "rgba(25,23,19,0.78)" : "rgba(255,253,248,0.92)";
  ctx.font = `700 ${Math.max(12, Math.min(17, w * 0.1))}px ${FONT_SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = wrapLines(ctx, entry.shortName || entry.name, w * 0.82, 2).lines;
  lines.forEach((line, index) => {
    ctx.fillText(line, x + w / 2, y + h / 2 + (index - (lines.length - 1) / 2) * 18);
  });
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
}

function drawStage(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  look: SharedLook,
  resolved: Item[],
  images: CardImages,
) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, 28);
  ctx.clip();

  const bg = ctx.createLinearGradient(0, y, 0, y + h);
  bg.addColorStop(0, "#efe8db");
  bg.addColorStop(0.6, "#e9e0d0");
  bg.addColorStop(1, "#dcd1bd");
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  const glow = ctx.createRadialGradient(x + w * 0.5, y + h * 0.32, 10, x + w * 0.5, y + h * 0.32, w * 0.72);
  glow.addColorStop(0, "rgba(255,253,247,0.96)");
  glow.addColorStop(0.46, "rgba(250,245,235,0.55)");
  glow.addColorStop(0.76, "rgba(233,224,208,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, w, h);

  if (images.figure) ctx.drawImage(images.figure, x, y, w, h);

  const floor = ctx.createLinearGradient(0, y + h * 0.76, 0, y + h);
  floor.addColorStop(0, "rgba(150,128,96,0)");
  floor.addColorStop(0.34, "rgba(150,128,96,0.1)");
  floor.addColorStop(1, "rgba(132,110,80,0.2)");
  ctx.fillStyle = floor;
  ctx.fillRect(x, y + h * 0.76, w, h * 0.24);

  const boxes = stageBoxes(look, resolved);
  const scaleX = w / STAGE_W;
  const scaleY = h / STAGE_H;
  const topIndex = look.items.findIndex((entry) => entry.role === "top");
  const bottomIndex = look.items.findIndex((entry) => entry.role === "bottom");
  const tieIndex = look.items.findIndex((entry) => entry.role === "tie");
  const layerIndexes = look.items
    .map((entry, index) => (entry.role === "layer" ? index : -1))
    .filter((index) => index >= 0);
  const order = [bottomIndex, topIndex, tieIndex, ...layerIndexes].filter((index) => index >= 0);

  for (const index of order) {
    const entry = look.items[index];
    const item = resolved[index];
    if (!entry || !item) continue;
    const sprite = images.sprites.get(entry.id);
    if (sprite) {
      ctx.drawImage(sprite, x, y, w, h);
      continue;
    }
    const box = boxes.get(index);
    if (!box) continue;
    const bx = x + box.left * scaleX;
    const by = y + box.top * scaleY;
    const bw = box.width * scaleX;
    const bh = box.height * scaleY;
    const flat = images.flats.get(entry.id);
    if (flat) {
      ctx.drawImage(flat, bx, by, bw, bh);
    } else {
      drawFallbackPiece(ctx, entry, bx, by, bw, bh);
    }
  }
  ctx.restore();

  roundRectPath(ctx, x, y, w, h, 28);
  ctx.strokeStyle = "rgba(23,22,18,0.08)";
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawHeroCopy(ctx: CanvasRenderingContext2D, look: SharedLook) {
  const rx = 568;
  const rw = 424;

  drawSparkle(ctx, rx + 8, 200, 8, C.rustDark);
  ctx.fillStyle = C.rustDark;
  ctx.font = `800 14px ${FONT_SANS}`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  drawSpacedText(ctx, "WHY THIS WORKS", rx + 24, 206, 2.4);

  const title = fitTitle(ctx, look.title, rw, 3);
  ctx.fillStyle = C.ink;
  ctx.font = `600 ${title.size}px ${FONT_DISPLAY}`;
  let baseline = 252;
  for (const line of title.lines) {
    ctx.fillText(line, rx, baseline);
    baseline += title.lineHeight;
  }
  const titleBottom = 252 + Math.max(0, title.lines.length - 1) * title.lineHeight + 12;

  const scoreY = titleBottom + 14;
  const scoreText = `${look.score}% match`;
  ctx.font = `800 17px ${FONT_SANS}`;
  const scoreW = ctx.measureText(scoreText).width + 58;
  drawPill(ctx, rx, scoreY, scoreW, 46, C.ink, null, "", C.cream, `800 17px ${FONT_SANS}`);
  drawSparkle(ctx, rx + 22, scoreY + 23, 7, C.gold);
  ctx.fillStyle = C.cream;
  ctx.font = `800 17px ${FONT_SANS}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(scoreText, rx + 38, scoreY + 24);
  ctx.textBaseline = "alphabetic";

  const chips: string[] = [
    slotLabel(look.slot, look.dressPack ?? "uniform"),
    DAY_TYPE_SHORT[look.dayType],
    weatherLabel(look.weather),
  ];
  if (look.inner) chips.push(look.inner === "vest" ? "Vest" : "Thermal");
  let chipX = rx;
  let chipY = scoreY + 46 + 12;
  ctx.font = `700 14px ${FONT_SANS}`;
  for (const chip of chips) {
    const w = ctx.measureText(chip).width + 28;
    if (chipX + w > rx + rw && chipX > rx) {
      chipX = rx;
      chipY += 36 + 8;
    }
    drawPill(ctx, chipX, chipY, w, 36, C.card2, C.line, chip, C.inkSoft, `700 14px ${FONT_SANS}`);
    chipX += w + 8;
  }
  const metaBottom = chipY + 36;

  const paletteLabelY = metaBottom + 34;
  ctx.fillStyle = C.inkFaint;
  ctx.font = `800 11.5px ${FONT_SANS}`;
  drawSpacedText(ctx, "PALETTE", rx, paletteLabelY, 2.2);
  let px = rx;
  let py = paletteLabelY + 12;
  let paletteRows = 0;
  for (const entry of look.palette) {
    ctx.font = `700 14px ${FONT_SANS}`;
    const w = 12 + 18 + 8 + ctx.measureText(entry.label).width + 14;
    if (px + w > rx + rw && px > rx) {
      if (paletteRows >= 1) break;
      paletteRows += 1;
      px = rx;
      py += 36 + 8;
    }
    drawPill(ctx, px, py, w, 36, C.paper, C.line, "", C.inkSoft, `700 14px ${FONT_SANS}`);
    ctx.beginPath();
    ctx.arc(px + 12 + 9, py + 18, 9, 0, Math.PI * 2);
    ctx.fillStyle = entry.hex;
    ctx.fill();
    ctx.strokeStyle = "rgba(23,22,18,0.18)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = C.inkSoft;
    ctx.font = `700 14px ${FONT_SANS}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(entry.label, px + 12 + 18 + 8, py + 19);
    ctx.textBaseline = "alphabetic";
    px += w + 8;
  }
  const paletteBottom = py + 36;

  const piecesLabelY = paletteBottom + 30;
  ctx.fillStyle = C.inkFaint;
  ctx.font = `800 11.5px ${FONT_SANS}`;
  drawSpacedText(ctx, "PIECES", rx, piecesLabelY, 2.2);
  let rowY = piecesLabelY + 10;
  const maxRows = 5;
  const shown = look.items.slice(0, maxRows);
  for (const entry of shown) {
    const cy = rowY + 14;
    ctx.fillStyle = C.inkFaint;
    ctx.font = `800 10.5px ${FONT_SANS}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    drawSpacedText(ctx, ROLE_LABELS[entry.role], rx, cy + 1, 1.4);
    ctx.beginPath();
    ctx.arc(rx + 68, cy, 7, 0, Math.PI * 2);
    ctx.fillStyle = entry.colorHex;
    ctx.fill();
    ctx.strokeStyle = "rgba(23,22,18,0.18)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = C.ink;
    ctx.font = `600 15px ${FONT_SANS}`;
    ctx.fillText(truncateText(ctx, entry.shortName || entry.name, rw - 88), rx + 84, cy + 1);
    rowY += 28;
  }
  if (look.items.length > maxRows) {
    ctx.fillStyle = C.inkFaint;
    ctx.font = `700 13px ${FONT_SANS}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(`+${look.items.length - maxRows} more`, rx + 84, rowY + 12);
  }
  ctx.textBaseline = "alphabetic";
}

function drawScorecard(ctx: CanvasRenderingContext2D, look: SharedLook) {
  const x = 88;
  const y = 786;
  const w = 904;
  const h = 300;
  const pad = 28;

  ctx.save();
  ctx.shadowColor = "rgba(23,22,18,0.28)";
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 16;
  roundRectPath(ctx, x, y, w, h, 28);
  const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
  gradient.addColorStop(0, "#211f19");
  gradient.addColorStop(1, "#13120f");
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.restore();

  roundRectPath(ctx, x, y, w, h, 28);
  ctx.strokeStyle = "rgba(255,253,248,0.08)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const total = sharedLookCheckTotal(look);
  const max = sharedLookCheckMax(look);
  const passed = sharedLookPassed(look);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,253,248,0.62)";
  ctx.font = `800 13px ${FONT_SANS}`;
  drawSpacedText(ctx, "SCORECARD", x + pad, y + 44, 2.4);

  ctx.textAlign = "right";
  ctx.fillStyle = C.cream;
  ctx.font = `800 30px ${FONT_SANS}`;
  ctx.fillText(`${total}/${max}`, x + w - pad, y + 48);
  const totalW = ctx.measureText(`${total}/${max}`).width;

  if (passed) {
    const passText = "PASS";
    ctx.font = `800 12.5px ${FONT_SANS}`;
    const passTextW = measureSpaced(ctx, passText, 1.2);
    const passW = 30 + passTextW + 14;
    const passX = x + w - pad - totalW - 14 - passW;
    drawPill(ctx, passX, y + 22, passW, 30, "rgba(111,128,109,0.35)", null, "", C.cream, `800 12.5px ${FONT_SANS}`);
    drawCheck(ctx, passX + 18, y + 37, 5.5, "#cfe3cf", 2.4);
    ctx.fillStyle = "#cfe3cf";
    ctx.font = `800 12.5px ${FONT_SANS}`;
    ctx.textBaseline = "middle";
    drawSpacedText(ctx, passText, passX + 30, y + 38, 1.2);
    ctx.textBaseline = "alphabetic";
  }

  ctx.strokeStyle = "rgba(255,253,248,0.12)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x + pad, y + 66);
  ctx.lineTo(x + w - pad, y + 66);
  ctx.stroke();

  const rowTop = y + 78;
  const rowH = 38;
  look.checks.forEach((check, index) => {
    const cy = rowTop + index * rowH + rowH / 2;
    ctx.beginPath();
    ctx.arc(x + pad + 14, cy, 14, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,253,248,0.12)";
    ctx.fill();
    ctx.fillStyle = "rgba(255,253,248,0.85)";
    ctx.font = `800 13px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(index + 1), x + pad + 14, cy + 0.5);

    ctx.textAlign = "left";
    ctx.fillStyle = C.cream;
    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.fillText(check.label, x + pad + 44, cy + 1);

    const scoreX = x + w - pad;
    ctx.textAlign = "right";
    ctx.font = `800 22px ${FONT_SANS}`;
    ctx.fillStyle = C.cream;
    ctx.fillText(String(check.score), scoreX, cy + 1);

    const dotR = 7;
    const dotGap = 10;
    const dotsRight = scoreX - 46;
    for (let n = 1; n <= 5; n++) {
      const dx = dotsRight - (5 - n) * (dotR * 2 + dotGap) - dotR;
      ctx.beginPath();
      ctx.arc(dx, cy, dotR, 0, Math.PI * 2);
      ctx.fillStyle = n <= check.score ? C.gold : "rgba(255,253,248,0.18)";
      ctx.fill();
    }

    if (index < look.checks.length - 1) {
      ctx.strokeStyle = "rgba(255,253,248,0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + pad, rowTop + (index + 1) * rowH);
      ctx.lineTo(x + w - pad, rowTop + (index + 1) * rowH);
      ctx.stroke();
    }
  });
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
}

function drawReasons(ctx: CanvasRenderingContext2D, look: SharedLook) {
  const x = 88;
  const maxWidth = 904 - 34;
  let y = 1104;
  const maxBottom = 1254;
  const reasons = look.reasons.slice(0, 3);
  for (const reason of reasons) {
    ctx.font = `500 19px ${FONT_SANS}`;
    const wrapped = wrapLines(ctx, reason, maxWidth, 2);
    const blockH = wrapped.lines.length * 27;
    if (y + blockH > maxBottom) break;
    ctx.beginPath();
    ctx.arc(x + 11, y + 12, 11, 0, Math.PI * 2);
    ctx.fillStyle = C.sageSoft;
    ctx.fill();
    drawCheck(ctx, x + 11, y + 12, 5, "#4f6b52", 2.2);
    ctx.fillStyle = C.inkSoft;
    ctx.font = `500 19px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    wrapped.lines.forEach((line, index) => ctx.fillText(line, x + 34, y + 19 + index * 27));
    y += blockH + 12;
  }
}

function drawFooter(ctx: CanvasRenderingContext2D) {
  ctx.strokeStyle = "rgba(25,23,19,0.12)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(88, 1272);
  ctx.lineTo(992, 1272);
  ctx.stroke();
  ctx.fillStyle = C.inkSoft;
  ctx.font = `700 15px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("wardrobed-demo.vercel.app", 88, 1298);
  ctx.fillStyle = C.inkFaint;
  ctx.font = `600 14px ${FONT_SANS}`;
  ctx.textAlign = "right";
  ctx.fillText("No AI · No account · Same inputs, same look", 992, 1298);
  ctx.textAlign = "left";
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export async function renderShareCard(look: SharedLook, baseItems: Item[]): Promise<HTMLCanvasElement> {
  await ensureFonts();
  const resolved = resolveSharedItems(look, baseItems);
  const images = await loadCardImages(look, resolved);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  drawBackground(ctx);
  drawHeader(ctx, look);
  drawStage(ctx, 88, 180, 448, 560, look, resolved, images);
  drawHeroCopy(ctx, look);
  drawScorecard(ctx, look);
  drawReasons(ctx, look);
  drawFooter(ctx);
  return canvas;
}

export async function shareCardBlob(look: SharedLook, baseItems: Item[]): Promise<Blob> {
  const canvas = await renderShareCard(look, baseItems);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not render the share card."));
    }, "image/png");
  });
}
