import type { ColorFamily } from "../types";
import { COLOR_META } from "../data/items";

/**
 * Client-side garment processing for Add item — no API key needed.
 *
 *  - resizeImageFile: shrink an uploaded photo to a sensible size
 *  - removeBackgroundHeuristic: flood-fill the flat background from the
 *    corners to transparent (works best on plain, light backgrounds)
 *  - extractGarmentColor: median colour of the garment pixels, mapped to the
 *    nearest wardrobe colour family
 *
 * Everything is best-effort: failures fall back to the original image and the
 * user can always pick the colour by hand.
 */

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.readAsDataURL(file);
  });
}

export async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load that image."));
    image.src = src;
  });
}

export async function resizeImageFile(file: File, maxW = 800, maxH = 960): Promise<string> {
  const dataUrl = await fileToDataUrl(file);
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxW / img.width, maxH / img.height);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/png");
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return { h, s, l };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

function rgbToHex(r: number, g: number, b: number): string {
  const to = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function nearestColorFamily(r: number, g: number, b: number): ColorFamily {
  const hsl = rgbToHsl(r, g, b);
  if (hsl.l < 0.13) return "black";
  if (hsl.l > 0.87 && hsl.s < 0.18) return "white";
  if (hsl.s < 0.11) return hsl.l < 0.34 ? "black" : "grey";
  // Navy is a dark, slightly desaturated blue.
  if (hsl.h >= 200 && hsl.h <= 255 && hsl.l < 0.32) return "navy";
  let best: ColorFamily = "grey";
  let bestDist = Infinity;
  for (const [family, meta] of Object.entries(COLOR_META) as Array<[ColorFamily, { hex: string }]>) {
    if (family === "multi") continue;
    const [mr, mg, mb] = hexToRgb(meta.hex);
    const dist = Math.sqrt((r - mr) ** 2 + (g - mg) ** 2 + (b - mb) ** 2);
    if (dist < bestDist) {
      bestDist = dist;
      best = family;
    }
  }
  return best;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function extractColorFromImageData(data: ImageData): { color: ColorFamily; hex: string } {
  const { width, height, data: px } = data;
  const samples: Array<[number, number, number]> = [];
  const hasAlpha = (() => {
    for (let i = 3; i < px.length; i += 4 * 97) if (px[i] < 200) return true;
    return false;
  })();

  // Background estimate from the four corners (for opaque photos).
  let bg: [number, number, number] | null = null;
  if (!hasAlpha) {
    const corners: Array<[number, number]> = [
      [2, 2],
      [width - 3, 2],
      [2, height - 3],
      [width - 3, height - 3],
    ];
    const rs: number[] = [];
    const gs: number[] = [];
    const bs: number[] = [];
    for (const [cx, cy] of corners) {
      const idx = (Math.max(0, Math.min(height - 1, cy)) * width + Math.max(0, Math.min(width - 1, cx))) * 4;
      rs.push(px[idx]);
      gs.push(px[idx + 1]);
      bs.push(px[idx + 2]);
    }
    bg = [median(rs), median(gs), median(bs)];
  }

  const x0 = Math.floor(width * 0.18);
  const x1 = Math.ceil(width * 0.82);
  const y0 = Math.floor(height * 0.18);
  const y1 = Math.ceil(height * 0.82);
  const step = Math.max(1, Math.floor(Math.min(width, height) / 90));
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const idx = (y * width + x) * 4;
      const a = px[idx + 3];
      if (hasAlpha && a < 180) continue;
      const r = px[idx];
      const g = px[idx + 1];
      const b = px[idx + 2];
      if (bg) {
        const dist = Math.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2);
        if (dist < 42) continue;
      }
      samples.push([r, g, b]);
    }
  }
  if (samples.length === 0) {
    // Fall back to the whole central box.
    for (let y = y0; y < y1; y += step) {
      for (let x = x0; x < x1; x += step) {
        const idx = (y * width + x) * 4;
        if (hasAlpha && px[idx + 3] < 180) continue;
        samples.push([px[idx], px[idx + 1], px[idx + 2]]);
      }
    }
  }
  if (samples.length === 0) return { color: "grey", hex: COLOR_META.grey.hex };
  const r = median(samples.map((s) => s[0]));
  const g = median(samples.map((s) => s[1]));
  const b = median(samples.map((s) => s[2]));
  return { color: nearestColorFamily(r, g, b), hex: rgbToHex(r, g, b) };
}

export async function extractGarmentColor(dataUrl: string): Promise<{ color: ColorFamily; hex: string }> {
  const img = await loadImage(dataUrl);
  const maxSide = 220;
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { color: "grey", hex: COLOR_META.grey.hex };
  ctx.drawImage(img, 0, 0, w, h);
  return extractColorFromImageData(ctx.getImageData(0, 0, w, h));
}

/**
 * Flood-fill the flat background from the image border to transparent.
 * Returns a PNG data URL; on any failure returns the input unchanged.
 */
export async function removeBackgroundHeuristic(dataUrl: string, tolerance = 36): Promise<string> {
  try {
    const img = await loadImage(dataUrl);
    const maxSide = 900;
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    const px = imageData.data;

    // Already transparent? Nothing to do.
    let transparentCorners = 0;
    for (const [cx, cy] of [
      [0, 0],
      [w - 1, 0],
      [0, h - 1],
      [w - 1, h - 1],
    ]) {
      if (px[(cy * w + cx) * 4 + 3] < 24) transparentCorners++;
    }
    if (transparentCorners >= 3) return dataUrl;

    // Estimate the background colour from the border pixels.
    const border: Array<[number, number, number]> = [];
    for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 40))) {
      for (const y of [0, h - 1]) {
        const idx = (y * w + x) * 4;
        border.push([px[idx], px[idx + 1], px[idx + 2]]);
      }
    }
    for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 40))) {
      for (const x of [0, w - 1]) {
        const idx = (y * w + x) * 4;
        border.push([px[idx], px[idx + 1], px[idx + 2]]);
      }
    }
    const bg: [number, number, number] = [
      median(border.map((c) => c[0])),
      median(border.map((c) => c[1])),
      median(border.map((c) => c[2])),
    ];
    const distAt = (idx: number) =>
      Math.sqrt((px[idx] - bg[0]) ** 2 + (px[idx + 1] - bg[1]) ** 2 + (px[idx + 2] - bg[2]) ** 2);

    const visited = new Uint8Array(w * h);
    const queue: number[] = [];
    const push = (x: number, y: number) => {
      const p = y * w + x;
      if (visited[p]) return;
      const idx = p * 4;
      if (px[idx + 3] < 24) {
        visited[p] = 1;
        queue.push(p);
        return;
      }
      if (distAt(idx) <= tolerance) {
        visited[p] = 1;
        queue.push(p);
      }
    };
    for (let x = 0; x < w; x++) {
      push(x, 0);
      push(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      push(0, y);
      push(w - 1, y);
    }
    let head = 0;
    while (head < queue.length) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0) push(x - 1, y);
      if (x < w - 1) push(x + 1, y);
      if (y > 0) push(x, y - 1);
      if (y < h - 1) push(x, y + 1);
    }
    if (queue.length === 0 || queue.length > w * h * 0.92) return dataUrl;

    // Clear the background and feather the boundary pixels.
    for (const p of queue) px[p * 4 + 3] = 0;
    const feather = tolerance * 1.7;
    for (const p of queue) {
      const x = p % w;
      const y = (p - x) / w;
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const np = ny * w + nx;
        if (visited[np]) continue;
        const idx = np * 4;
        const d = distAt(idx);
        if (d < feather) {
          const keep = Math.max(0, Math.min(1, (d - tolerance) / (feather - tolerance)));
          px[idx + 3] = Math.round(px[idx + 3] * keep);
        }
      }
    }
    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL("image/png");
  } catch {
    return dataUrl;
  }
}
