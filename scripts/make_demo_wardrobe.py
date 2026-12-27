#!/usr/bin/env python3
"""Generate the procedural demo wardrobe flat-lays (1000x1200 RGBA PNGs).

Every piece is drawn from scratch with PIL + numpy: no photos, no personal
data. The output follows the same convention as the rest of the app:

  * 1000x1200 transparent canvas, content trimmed and centred with 64px padding
  * tops / layers / shorts span the full content width (872px) and are centred
    vertically; bottoms and ties span the full content height (1072px) and are
    centred horizontally
  * a consistent light source (top-left), soft shading, seams and trims

Usage:
    python3 scripts/make_demo_wardrobe.py            # write src/assets/wardrobe/*.png
    python3 scripts/make_demo_wardrobe.py --sheet docs/demo-wardrobe-sheet.png
"""
from __future__ import annotations

import argparse
import math
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "src/assets/wardrobe"
CANVAS_W, CANVAS_H = 1000, 1200
PAD = 64
SS = 2  # supersampling factor

# ---------------------------------------------------------------------------
# Colour helpers
# ---------------------------------------------------------------------------

def rgb(c):
    return tuple(int(round(v)) for v in c)


def mix(a, b, t):
    return tuple(a[i] * (1 - t) + b[i] * t for i in range(3))


def lighten(c, amt):
    return mix(c, (255, 255, 255), amt)


def darken(c, amt):
    return mix(c, (0, 0, 0), amt)


def rgba(c, a=255):
    return (int(round(c[0])), int(round(c[1])), int(round(c[2])), int(a))


def gradient_image(w, h, top, bottom, light=0.07):
    yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    t = np.clip(yy * 0.80 + xx * 0.20, 0.0, 1.0)
    top_a = np.array(top, dtype=np.float32)
    bot_a = np.array(bottom, dtype=np.float32)
    arr = top_a[None, None, :] * (1.0 - t[..., None]) + bot_a[None, None, :] * t[..., None]
    shade = 1.0 + light * (0.55 - xx) + light * 0.45 * (0.42 - yy)
    arr = np.clip(arr * shade[..., None], 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB")


# ---------------------------------------------------------------------------
# Drawing surface
# ---------------------------------------------------------------------------

class Art:
    """A supersampled RGBA drawing surface with mask-based fills."""

    def __init__(self, w, h):
        self.w = int(w)
        self.h = int(h)
        self.W = self.w * SS
        self.H = self.h * SS
        self.img = Image.new("RGBA", (self.W, self.H), (0, 0, 0, 0))

    def P(self, u, v):
        return (u * self.W, v * self.H)

    def pts(self, pairs):
        return [self.P(u, v) for u, v in pairs]

    def mirror(self, pairs):
        return [(1.0 - u, v) for u, v in pairs]

    def new_mask(self):
        return Image.new("L", (self.W, self.H), 0)

    def mask_poly(self, mask, pairs, value=255):
        ImageDraw.Draw(mask).polygon(self.pts(pairs), fill=value)

    def mask_ellipse(self, mask, cx, cy, rx, ry, value=255):
        x0, y0 = self.P(cx - rx, cy - ry)
        x1, y1 = self.P(cx + rx, cy + ry)
        ImageDraw.Draw(mask).ellipse([x0, y0, x1, y1], fill=value)

    def mask_round_rect(self, mask, u0, v0, u1, v1, radius, value=255):
        x0, y0 = self.P(u0, v0)
        x1, y1 = self.P(u1, v1)
        r = radius * self.W
        ImageDraw.Draw(mask).rounded_rectangle([x0, y0, x1, y1], radius=r, fill=value)

    def fill(self, mask, color, bottom=None, light=0.07):
        bottom = bottom if bottom is not None else darken(color, 0.16)
        grad = gradient_image(self.W, self.H, color, bottom, light)
        layer = Image.new("RGBA", (self.W, self.H), (0, 0, 0, 0))
        layer.paste(grad, (0, 0), mask)
        self.img.alpha_composite(layer)

    def overlay(self):
        return Image.new("RGBA", (self.W, self.H), (0, 0, 0, 0))

    def blur(self, layer, radius):
        return layer.filter(ImageFilter.GaussianBlur(radius * SS))

    def line(self, layer, pairs, color, width=0.004, alpha=255):
        ImageDraw.Draw(layer).line(self.pts(pairs), fill=rgba(color, alpha), width=max(1, int(round(width * self.W))), joint="curve")

    def poly(self, layer, pairs, color, alpha=255):
        ImageDraw.Draw(layer).polygon(self.pts(pairs), fill=rgba(color, alpha))

    def ellipse(self, layer, cx, cy, rx, ry, color, alpha=255):
        x0, y0 = self.P(cx - rx, cy - ry)
        x1, y1 = self.P(cx + rx, cy + ry)
        ImageDraw.Draw(layer).ellipse([x0, y0, x1, y1], fill=rgba(color, alpha))

    def ring(self, layer, cx, cy, rx, ry, color, width=0.006, alpha=255):
        x0, y0 = self.P(cx - rx, cy - ry)
        x1, y1 = self.P(cx + rx, cy + ry)
        ImageDraw.Draw(layer).ellipse([x0, y0, x1, y1], outline=rgba(color, alpha), width=max(1, int(round(width * self.W))))

    def arc(self, layer, cx, cy, rx, ry, start, end, color, width=0.006, alpha=255):
        x0, y0 = self.P(cx - rx, cy - ry)
        x1, y1 = self.P(cx + rx, cy + ry)
        ImageDraw.Draw(layer).arc([x0, y0, x1, y1], start=start, end=end, fill=rgba(color, alpha), width=max(1, int(round(width * self.W))))

    def clip(self, layer, mask):
        out = Image.new("RGBA", (self.W, self.H), (0, 0, 0, 0))
        out.paste(layer, (0, 0), mask)
        return out

    def finish(self):
        return self.img.resize((self.w, self.h), Image.Resampling.LANCZOS)


def soft_fold(art, layer, pairs, color, width=0.012, alpha=70, blur=0.010):
    tmp = art.overlay()
    art.line(tmp, pairs, color, width=width, alpha=alpha)
    art.img.alpha_composite(art.blur(tmp, blur))


def seam(art, layer, pairs, color, width=0.0035, alpha=150):
    art.line(layer, pairs, color, width=width, alpha=alpha)


def stitch(art, layer, pairs, color, width=0.0022, alpha=120, dash=0.012, gap=0.010):
    """Dashed stitch line along a polyline."""
    draw = ImageDraw.Draw(layer)
    wpx = max(1, int(round(width * art.W)))
    col = rgba(color, alpha)
    for i in range(len(pairs) - 1):
        u0, v0 = pairs[i]
        u1, v1 = pairs[i + 1]
        x0, y0 = art.P(u0, v0)
        x1, y1 = art.P(u1, v1)
        length = math.hypot(x1 - x0, y1 - y0)
        if length <= 0:
            continue
        n = max(1, int(length / ((dash + gap) * art.W)))
        for k in range(n + 1):
            t0 = k / (n + 1)
            t1 = min(1.0, t0 + dash / (dash + gap) / (n + 1) * 1.0)
            # simpler: fixed pixel dashes
        step = (dash + gap) * art.W
        pos = 0.0
        while pos < length:
            a = pos / length
            b = min(1.0, (pos + dash * art.W) / length)
            draw.line([(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a), (x0 + (x1 - x0) * b, y0 + (y1 - y0) * b)], fill=col, width=wpx)
            pos += step


# ---------------------------------------------------------------------------
# Shared garment parts
# ---------------------------------------------------------------------------

def edge_stroke(art, mask, pairs, color, alpha=110, width=0.004):
    """Thin inner edge stroke so light garments read against the paper card."""
    lay = art.overlay()
    ImageDraw.Draw(lay).line(art.pts(pairs + [pairs[0]]), fill=rgba(darken(color, 0.45), alpha), width=max(1, int(round(width * art.W))), joint="curve")
    art.img.alpha_composite(art.clip(lay, mask))


def body_shading(art, mask, color, strength=0.16):
    """Soft side shading + a gentle highlight down the centre."""
    dark = art.overlay()
    # left/right edge darkening
    for side in (-1, 1):
        pts = [(0.5 + side * 0.34, 0.10), (0.5 + side * 0.40, 0.45), (0.5 + side * 0.38, 0.95)]
        art.line(dark, pts, darken(color, 0.55), width=0.05, alpha=int(70 * strength / 0.16))
    art.img.alpha_composite(art.clip(art.blur(dark, 0.022), mask))
    hi = art.overlay()
    art.line(hi, [(0.44, 0.14), (0.42, 0.55), (0.44, 0.90)], lighten(color, 0.5), width=0.035, alpha=int(46 * strength / 0.16))
    art.img.alpha_composite(art.clip(art.blur(hi, 0.020), mask))


def rib_band(art, mask, u0, v0, u1, v1, color, vertical=True, lines=14, alpha=70):
    """Ribbed knit band clipped to the garment mask."""
    band = art.new_mask()
    art.mask_round_rect(band, u0, v0, u1, v1, 0.012)
    band = Image.fromarray(np.minimum(np.asarray(band), np.asarray(mask)))
    art.fill(band, darken(color, 0.06), darken(color, 0.16), light=0.05)
    lay = art.overlay()
    if vertical:
        for i in range(1, lines):
            u = u0 + (u1 - u0) * i / lines
            art.line(lay, [(u, v0 + 0.004), (u, v1 - 0.004)], darken(color, 0.45), width=0.0028, alpha=alpha)
    else:
        for i in range(1, lines):
            v = v0 + (v1 - v0) * i / lines
            art.line(lay, [(u0 + 0.004, v), (u1 - 0.004, v)], darken(color, 0.45), width=0.0028, alpha=alpha)
    art.img.alpha_composite(art.clip(lay, band))


def neck_rib(art, mask, cx, cy, rx, ry, color, width=0.024):
    """Ribbed collar ring around a neck opening."""
    ring = art.new_mask()
    art.mask_ellipse(ring, cx, cy, rx + width, ry + width)
    inner = art.new_mask()
    art.mask_ellipse(inner, cx, cy, rx, ry)
    ring = Image.fromarray(np.clip(np.asarray(ring, dtype=np.int16) - np.asarray(inner, dtype=np.int16), 0, 255).astype(np.uint8))
    ring = Image.fromarray(np.minimum(np.asarray(ring), np.asarray(mask)))
    art.fill(ring, darken(color, 0.04), darken(color, 0.18), light=0.05)
    lay = art.overlay()
    for i in range(18):
        ang = math.pi * 2 * i / 18
        x0 = cx + math.cos(ang) * rx
        y0 = cy + math.sin(ang) * ry
        x1 = cx + math.cos(ang) * (rx + width)
        y1 = cy + math.sin(ang) * (ry + width)
        art.line(lay, [(x0, y0), (x1, y1)], darken(color, 0.45), width=0.0024, alpha=60)
    art.img.alpha_composite(art.clip(lay, ring))


def buttons(art, layer, us, vs, color, r=0.011):
    for u, v in zip(us, vs):
        art.ellipse(layer, u, v, r, r * 1.05, darken(color, 0.25), 230)
        art.ellipse(layer, u - r * 0.22, v - r * 0.25, r * 0.42, r * 0.42, lighten(color, 0.55), 210)


# ---------------------------------------------------------------------------
# Tops
# ---------------------------------------------------------------------------

def tee_silhouette(art, relaxed=False):
    """Left half of a short-sleeve tee; mirrored to a closed polygon."""
    k = 1.0 if not relaxed else 1.04
    left = [
        (0.405, 0.072),
        (0.315, 0.098),
        (0.045 * k, 0.275),
        (0.082 * k, 0.435),
        (0.250, 0.360),
        (0.272, 0.395),
        (0.238, 0.945),
        (0.5, 0.958),
    ]
    right = art.mirror(left)
    return left + list(reversed(right))


def draw_tee(spec):
    art = Art(872, 872)
    color = spec["color"]
    mask = art.new_mask()
    poly = tee_silhouette(art, spec.get("relaxed", False))
    art.mask_poly(mask, poly)
    # neck cut-out
    art.mask_ellipse(mask, 0.5, 0.058, 0.098, 0.098, 0)
    art.fill(mask, color, darken(color, 0.14))
    edge_stroke(art, mask, poly, color, alpha=150 if sum(color) > 520 else 95)
    body_shading(art, mask, color, 0.14)
    neck_rib(art, mask, 0.5, 0.058, 0.098, 0.098, color, width=0.026)

    lay = art.overlay()
    # shoulder + sleeve seams
    for side in (-1, 1):
        seam(art, lay, [(0.5 + side * 0.095, 0.10), (0.5 + side * 0.185, 0.105), (0.5 + side * 0.255, 0.36)], darken(color, 0.42), 0.0032, 130)
        seam(art, lay, [(0.5 + side * 0.185, 0.105), (0.5 + side * 0.42, 0.285)], darken(color, 0.42), 0.0030, 110)
        # sleeve hem stitch
        stitch(art, lay, [(0.5 + side * 0.425, 0.405), (0.5 + side * 0.385, 0.425)], lighten(color, 0.45), 0.0024, 120)
        # side seam
        seam(art, lay, [(0.5 + side * 0.228, 0.40), (0.5 + side * 0.262, 0.93)], darken(color, 0.42), 0.0030, 110)
    # hem stitch
    stitch(art, lay, [(0.245, 0.925), (0.5, 0.938), (0.755, 0.925)], lighten(color, 0.45), 0.0024, 130)
    art.img.alpha_composite(lay)

    # soft folds
    soft_fold(art, art.overlay(), [(0.33, 0.42), (0.36, 0.62), (0.34, 0.86)], darken(color, 0.5), 0.014, 55)
    soft_fold(art, art.overlay(), [(0.66, 0.44), (0.63, 0.66), (0.66, 0.88)], darken(color, 0.5), 0.012, 45)
    soft_fold(art, art.overlay(), [(0.44, 0.30), (0.47, 0.55), (0.45, 0.80)], lighten(color, 0.5), 0.018, 38)
    return art.finish()


def long_sleeve_silhouette(art, bulk=0.0, hem_v=0.95, cuff_v=0.60, cuff_out=0.035, cuff_in=0.115, sleeve_out=0.052):
    """Left half of a long-sleeve top with sleeves angled out; mirrored."""
    left = [
        (0.405, 0.070),
        (0.315, 0.094),
        (sleeve_out, 0.285),
        (cuff_out, cuff_v),
        (cuff_in, cuff_v + 0.022),
        (0.225 - bulk * 0.3, 0.430),
        (0.278 - bulk, 0.345),
        (0.252 - bulk, hem_v - 0.02),
        (0.5, hem_v),
    ]
    right = art.mirror(left)
    return left + list(reversed(right))


def draw_shirt(spec):
    art = Art(872, 1014)
    color = spec["color"]
    mask = art.new_mask()
    poly = long_sleeve_silhouette(art, bulk=0.0, hem_v=0.955, cuff_v=0.615, cuff_out=0.030, cuff_in=0.118, sleeve_out=0.050)
    art.mask_poly(mask, poly)
    # neck opening (small V notch under the collar)
    art.mask_poly(mask, [(0.455, 0.055), (0.545, 0.055), (0.5, 0.125)], 0)
    art.fill(mask, color, darken(color, 0.13), light=0.06)
    edge_stroke(art, mask, poly, color, alpha=150 if sum(color) > 520 else 95)
    body_shading(art, mask, color, 0.12)

    lay = art.overlay()
    # placket
    art.poly(lay, [(0.478, 0.085), (0.522, 0.085), (0.522, 0.945), (0.478, 0.945)], lighten(color, 0.10), 255)
    seam(art, lay, [(0.478, 0.09), (0.478, 0.945)], darken(color, 0.35), 0.0028, 150)
    seam(art, lay, [(0.522, 0.09), (0.522, 0.945)], darken(color, 0.35), 0.0028, 150)
    buttons(art, lay, [0.5] * 6, [0.16, 0.29, 0.42, 0.55, 0.68, 0.81], color)
    # collar: two flaps
    for side in (-1, 1):
        flap = [
            (0.5 + side * 0.008, 0.070),
            (0.5 + side * 0.105, 0.060),
            (0.5 + side * 0.135, 0.105),
            (0.5 + side * 0.070, 0.165),
            (0.5 + side * 0.012, 0.120),
        ]
        art.poly(lay, flap, lighten(color, 0.06), 255)
        seam(art, lay, flap + [flap[0]], darken(color, 0.38), 0.0030, 170)
        # collar shadow
        soft_fold(art, art.overlay(), [(0.5 + side * 0.02, 0.13), (0.5 + side * 0.10, 0.175)], darken(color, 0.6), 0.018, 70)
    # cuffs
    for side in (-1, 1):
        cuff = [
            (0.5 + side * 0.448, 0.585),
            (0.5 + side * 0.365, 0.612),
            (0.5 + side * 0.382, 0.660),
            (0.5 + side * 0.466, 0.632),
        ]
        art.poly(lay, cuff, lighten(color, 0.05), 255)
        seam(art, lay, cuff + [cuff[0]], darken(color, 0.38), 0.0030, 170)
        art.ellipse(lay, 0.5 + side * 0.425, 0.622, 0.010, 0.010, darken(color, 0.3), 220)
    # chest pocket
    pocket = [(0.335, 0.285), (0.425, 0.285), (0.425, 0.385), (0.38, 0.405), (0.335, 0.385)]
    art.poly(lay, pocket, lighten(color, 0.04), 220)
    seam(art, lay, pocket + [pocket[0]], darken(color, 0.36), 0.0028, 160)
    # seams
    for side in (-1, 1):
        seam(art, lay, [(0.5 + side * 0.095, 0.10), (0.5 + side * 0.185, 0.105), (0.5 + side * 0.262, 0.345)], darken(color, 0.40), 0.0030, 130)
        seam(art, lay, [(0.5 + side * 0.185, 0.105), (0.5 + side * 0.42, 0.295)], darken(color, 0.40), 0.0028, 110)
        seam(art, lay, [(0.5 + side * 0.255, 0.36), (0.5 + side * 0.262, 0.945)], darken(color, 0.40), 0.0028, 110)
    # curved hem stitch
    stitch(art, lay, [(0.262, 0.925), (0.5, 0.945), (0.738, 0.925)], lighten(color, 0.4), 0.0022, 120)
    art.img.alpha_composite(lay)

    soft_fold(art, art.overlay(), [(0.34, 0.44), (0.37, 0.66), (0.35, 0.88)], darken(color, 0.5), 0.014, 50)
    soft_fold(art, art.overlay(), [(0.66, 0.46), (0.63, 0.68), (0.66, 0.88)], darken(color, 0.5), 0.012, 42)
    soft_fold(art, art.overlay(), [(0.44, 0.22), (0.46, 0.52), (0.44, 0.82)], lighten(color, 0.5), 0.018, 34)
    return art.finish()


def draw_jumper(spec):
    art = Art(872, 872)
    color = spec["color"]
    mask = art.new_mask()
    poly = long_sleeve_silhouette(art, bulk=0.012, hem_v=0.945, cuff_v=0.600, cuff_out=0.032, cuff_in=0.118, sleeve_out=0.048)
    art.mask_poly(mask, poly)
    art.mask_ellipse(mask, 0.5, 0.052, 0.088, 0.082, 0)
    art.fill(mask, color, darken(color, 0.16))
    edge_stroke(art, mask, poly, color, alpha=150 if sum(color) > 520 else 95)
    body_shading(art, mask, color, 0.15)
    neck_rib(art, mask, 0.5, 0.052, 0.088, 0.082, color, width=0.030)
    # ribbed hem band
    rib_band(art, mask, 0.245, 0.875, 0.755, 0.948, color, vertical=True, lines=26, alpha=80)
    # ribbed cuffs
    for side in (-1, 1):
        u0 = 0.5 + side * 0.468 if side < 0 else 0.5 + side * 0.382
        u1 = 0.5 + side * 0.382 if side < 0 else 0.5 + side * 0.468
        rib_band(art, mask, min(u0, u1), 0.585, max(u0, u1), 0.640, color, vertical=True, lines=9, alpha=75)

    lay = art.overlay()
    # knit texture: fine vertical ribs on the body
    for i in range(1, 24):
        u = 0.28 + (0.72 - 0.28) * i / 24
        art.line(lay, [(u, 0.18), (u, 0.87)], darken(color, 0.35), width=0.0022, alpha=36)
    for side in (-1, 1):
        seam(art, lay, [(0.5 + side * 0.095, 0.10), (0.5 + side * 0.185, 0.105), (0.5 + side * 0.27, 0.35)], darken(color, 0.42), 0.0030, 130)
        seam(art, lay, [(0.5 + side * 0.185, 0.105), (0.5 + side * 0.42, 0.29)], darken(color, 0.42), 0.0028, 110)
        seam(art, lay, [(0.5 + side * 0.262, 0.37), (0.5 + side * 0.262, 0.875)], darken(color, 0.42), 0.0028, 110)
    art.img.alpha_composite(lay)
    soft_fold(art, art.overlay(), [(0.34, 0.44), (0.37, 0.64), (0.35, 0.84)], darken(color, 0.5), 0.014, 48)
    soft_fold(art, art.overlay(), [(0.66, 0.46), (0.63, 0.66), (0.66, 0.84)], darken(color, 0.5), 0.012, 40)
    soft_fold(art, art.overlay(), [(0.44, 0.22), (0.46, 0.52), (0.44, 0.80)], lighten(color, 0.5), 0.018, 32)
    return art.finish()


def draw_hoodie(spec):
    art = Art(872, 918)
    color = spec["color"]
    # hood behind the shoulders
    hood = art.new_mask()
    art.mask_ellipse(hood, 0.5, 0.115, 0.175, 0.135)
    art.mask_round_rect(hood, 0.325, 0.075, 0.675, 0.20, 0.04)
    art.fill(hood, darken(color, 0.08), darken(color, 0.22))
    body = art.new_mask()
    poly = long_sleeve_silhouette(art, bulk=0.02, hem_v=0.945, cuff_v=0.600, cuff_out=0.030, cuff_in=0.120, sleeve_out=0.045)
    art.mask_poly(body, poly)
    art.mask_ellipse(body, 0.5, 0.085, 0.105, 0.085, 0)
    art.fill(body, color, darken(color, 0.16))
    edge_stroke(art, body, poly, color, alpha=150 if sum(color) > 520 else 95)
    body_shading(art, body, color, 0.15)
    # inner hood shadow
    inner = art.new_mask()
    art.mask_ellipse(inner, 0.5, 0.085, 0.105, 0.085)
    art.fill(inner, darken(color, 0.42), darken(color, 0.58), light=0.03)
    # hood rim
    rim = art.new_mask()
    art.mask_ellipse(rim, 0.5, 0.085, 0.122, 0.100)
    inner2 = art.new_mask()
    art.mask_ellipse(inner2, 0.5, 0.085, 0.103, 0.083)
    rim = Image.fromarray(np.clip(np.asarray(rim, dtype=np.int16) - np.asarray(inner2, dtype=np.int16), 0, 255).astype(np.uint8))
    art.fill(rim, lighten(color, 0.05), darken(color, 0.10), light=0.05)

    # ribbed hem + cuffs
    rib_band(art, body, 0.240, 0.872, 0.760, 0.948, color, vertical=True, lines=26, alpha=80)
    for side in (-1, 1):
        u0 = 0.5 + side * 0.470 if side < 0 else 0.5 + side * 0.380
        u1 = 0.5 + side * 0.380 if side < 0 else 0.5 + side * 0.470
        rib_band(art, body, min(u0, u1), 0.585, max(u0, u1), 0.640, color, vertical=True, lines=9, alpha=75)

    lay = art.overlay()
    # zip line
    art.line(lay, [(0.5, 0.17), (0.5, 0.935)], darken(color, 0.5), width=0.008, alpha=220)
    art.line(lay, [(0.5, 0.17), (0.5, 0.935)], lighten(color, 0.35), width=0.0025, alpha=170)
    art.ellipse(lay, 0.5, 0.19, 0.011, 0.016, lighten(color, 0.55), 240)
    # drawstrings
    for side in (-1, 1):
        art.line(lay, [(0.5 + side * 0.035, 0.16), (0.5 + side * 0.045, 0.30)], lighten(color, 0.65), width=0.006, alpha=235)
        art.ellipse(lay, 0.5 + side * 0.045, 0.305, 0.010, 0.012, lighten(color, 0.55), 240)
    # kangaroo pocket
    pocket = [(0.335, 0.615), (0.665, 0.615), (0.705, 0.80), (0.295, 0.80)]
    art.poly(lay, pocket, darken(color, 0.05), 210)
    seam(art, lay, pocket + [pocket[0]], darken(color, 0.42), 0.0030, 170)
    seam(art, lay, [(0.5, 0.615), (0.5, 0.80)], darken(color, 0.42), 0.0028, 150)
    # pocket openings
    seam(art, lay, [(0.335, 0.615), (0.30, 0.70)], darken(color, 0.5), 0.004, 180)
    seam(art, lay, [(0.665, 0.615), (0.70, 0.70)], darken(color, 0.5), 0.004, 180)
    # seams
    for side in (-1, 1):
        seam(art, lay, [(0.5 + side * 0.095, 0.11), (0.5 + side * 0.185, 0.115), (0.5 + side * 0.27, 0.35)], darken(color, 0.42), 0.0030, 130)
        seam(art, lay, [(0.5 + side * 0.185, 0.115), (0.5 + side * 0.42, 0.29)], darken(color, 0.42), 0.0028, 110)
        seam(art, lay, [(0.5 + side * 0.268, 0.37), (0.5 + side * 0.262, 0.872)], darken(color, 0.42), 0.0028, 110)
    art.img.alpha_composite(lay)
    soft_fold(art, art.overlay(), [(0.33, 0.42), (0.36, 0.60)], darken(color, 0.5), 0.014, 46)
    soft_fold(art, art.overlay(), [(0.67, 0.44), (0.64, 0.60)], darken(color, 0.5), 0.012, 40)
    return art.finish()


def draw_jacket(spec):
    art = Art(872, 918)
    color = spec["color"]
    mask = art.new_mask()
    poly = long_sleeve_silhouette(art, bulk=0.022, hem_v=0.945, cuff_v=0.600, cuff_out=0.030, cuff_in=0.122, sleeve_out=0.044)
    art.mask_poly(mask, poly)
    # collar opening
    art.mask_poly(mask, [(0.44, 0.050), (0.56, 0.050), (0.5, 0.115)], 0)
    art.fill(mask, color, darken(color, 0.18))
    edge_stroke(art, mask, poly, color, alpha=150 if sum(color) > 520 else 95)
    body_shading(art, mask, color, 0.16)

    lay = art.overlay()
    # collar: stand collar band
    collar = [(0.425, 0.055), (0.575, 0.055), (0.60, 0.115), (0.5, 0.135), (0.40, 0.115)]
    art.poly(lay, collar, lighten(color, 0.07), 255)
    seam(art, lay, collar + [collar[0]], darken(color, 0.40), 0.0032, 180)
    # zip
    art.line(lay, [(0.5, 0.13), (0.5, 0.94)], darken(color, 0.55), width=0.009, alpha=230)
    art.line(lay, [(0.5, 0.13), (0.5, 0.94)], lighten(color, 0.4), width=0.0025, alpha=180)
    art.ellipse(lay, 0.5, 0.15, 0.011, 0.016, lighten(color, 0.55), 240)
    # hem band + cuffs
    rib_band(art, mask, 0.235, 0.885, 0.765, 0.948, color, vertical=True, lines=24, alpha=70)
    for side in (-1, 1):
        u0 = 0.5 + side * 0.470 if side < 0 else 0.5 + side * 0.380
        u1 = 0.5 + side * 0.380 if side < 0 else 0.5 + side * 0.470
        rib_band(art, mask, min(u0, u1), 0.585, max(u0, u1), 0.640, color, vertical=True, lines=9, alpha=70)
    # pockets
    for side in (-1, 1):
        # slanted hand pocket
        seam(art, lay, [(0.5 + side * 0.19, 0.60), (0.5 + side * 0.25, 0.74)], darken(color, 0.5), 0.0045, 200)
        seam(art, lay, [(0.5 + side * 0.20, 0.60), (0.5 + side * 0.26, 0.74)], lighten(color, 0.35), 0.002, 140)
    if spec.get("field"):
        # chest pockets with flaps
        for side in (-1, 1):
            u0 = 0.5 + side * 0.085
            u1 = 0.5 + side * 0.225
            x0, x1 = min(u0, u1), max(u0, u1)
            pocket = [(x0, 0.31), (x1, 0.31), (x1, 0.43), (x0, 0.43)]
            art.poly(lay, pocket, darken(color, 0.05), 200)
            seam(art, lay, pocket + [pocket[0]], darken(color, 0.45), 0.003, 180)
            flap = [(x0 - 0.008, 0.30), (x1 + 0.008, 0.30), (x1 + 0.008, 0.345), (x0 - 0.008, 0.345)]
            art.poly(lay, flap, lighten(color, 0.05), 235)
            seam(art, lay, flap + [flap[0]], darken(color, 0.45), 0.003, 180)
            art.ellipse(lay, (x0 + x1) / 2, 0.335, 0.009, 0.009, darken(color, 0.3), 220)
    # seams
    for side in (-1, 1):
        seam(art, lay, [(0.5 + side * 0.095, 0.11), (0.5 + side * 0.185, 0.115), (0.5 + side * 0.27, 0.35)], darken(color, 0.42), 0.0030, 130)
        seam(art, lay, [(0.5 + side * 0.185, 0.115), (0.5 + side * 0.42, 0.29)], darken(color, 0.42), 0.0028, 110)
        seam(art, lay, [(0.5 + side * 0.268, 0.37), (0.5 + side * 0.262, 0.885)], darken(color, 0.42), 0.0028, 110)
    art.img.alpha_composite(lay)
    soft_fold(art, art.overlay(), [(0.33, 0.42), (0.36, 0.62), (0.34, 0.84)], darken(color, 0.5), 0.014, 46)
    soft_fold(art, art.overlay(), [(0.67, 0.44), (0.64, 0.64), (0.66, 0.84)], darken(color, 0.5), 0.012, 40)
    return art.finish()


def draw_puffer(spec):
    art = Art(872, 1063)
    color = spec["color"]
    # hood
    hood = art.new_mask()
    art.mask_ellipse(hood, 0.5, 0.085, 0.165, 0.115)
    art.mask_round_rect(hood, 0.335, 0.06, 0.665, 0.17, 0.04)
    art.fill(hood, darken(color, 0.05), darken(color, 0.20))
    body = art.new_mask()
    poly = long_sleeve_silhouette(art, bulk=0.045, hem_v=0.955, cuff_v=0.615, cuff_out=0.022, cuff_in=0.130, sleeve_out=0.030)
    art.mask_poly(body, poly)
    art.mask_ellipse(body, 0.5, 0.085, 0.105, 0.085, 0)
    art.fill(body, color, darken(color, 0.18))
    edge_stroke(art, body, poly, color, alpha=150 if sum(color) > 520 else 95)
    body_shading(art, body, color, 0.18)
    # inner hood
    inner = art.new_mask()
    art.mask_ellipse(inner, 0.5, 0.085, 0.105, 0.085)
    art.fill(inner, darken(color, 0.45), darken(color, 0.62), light=0.03)
    rim = art.new_mask()
    art.mask_ellipse(rim, 0.5, 0.085, 0.125, 0.102)
    inner2 = art.new_mask()
    art.mask_ellipse(inner2, 0.5, 0.085, 0.103, 0.083)
    rim = Image.fromarray(np.clip(np.asarray(rim, dtype=np.int16) - np.asarray(inner2, dtype=np.int16), 0, 255).astype(np.uint8))
    art.fill(rim, lighten(color, 0.06), darken(color, 0.10), light=0.05)

    # quilted channels: horizontal seams with soft shadows + highlights
    lay = art.overlay()
    n = 9
    for i in range(1, n):
        v = 0.17 + (0.95 - 0.17) * i / n
        seam(art, lay, [(0.20, v), (0.5, v + 0.012), (0.80, v)], darken(color, 0.55), 0.007, 190)
        seam(art, lay, [(0.20, v - 0.012), (0.5, v), (0.80, v - 0.012)], lighten(color, 0.35), 0.004, 110)
    # sleeve channels
    for side in (-1, 1):
        for i in range(1, 6):
            t = i / 6
            v = 0.30 + t * 0.30
            u = 0.5 + side * (0.40 - t * 0.06)
            seam(art, lay, [(u - side * 0.045, v + 0.012), (u + side * 0.045, v - 0.012)], darken(color, 0.55), 0.006, 170)
    # zip
    art.line(lay, [(0.5, 0.17), (0.5, 0.95)], darken(color, 0.6), width=0.009, alpha=230)
    art.line(lay, [(0.5, 0.17), (0.5, 0.95)], lighten(color, 0.4), width=0.0025, alpha=170)
    art.ellipse(lay, 0.5, 0.19, 0.011, 0.016, lighten(color, 0.55), 240)
    # pockets
    for side in (-1, 1):
        seam(art, lay, [(0.5 + side * 0.17, 0.66), (0.5 + side * 0.24, 0.78)], darken(color, 0.55), 0.005, 210)
    # cuffs
    for side in (-1, 1):
        u0 = 0.5 + side * 0.478 if side < 0 else 0.5 + side * 0.370
        u1 = 0.5 + side * 0.370 if side < 0 else 0.5 + side * 0.478
        rib_band(art, body, min(u0, u1), 0.600, max(u0, u1), 0.650, color, vertical=True, lines=8, alpha=70)
    art.img.alpha_composite(lay)
    return art.finish()


# ---------------------------------------------------------------------------
# Bottoms
# ---------------------------------------------------------------------------

def bottom_silhouette(art, shorts=False, joggers=False, wide=0.0):
    """Closed outline: top centre -> right side -> crotch -> left side -> top centre."""
    if shorts:
        right = [
            (0.5, 0.010), (0.925, 0.010), (0.955, 0.22), (0.980, 0.55),
            (0.965, 0.985), (0.545, 0.985), (0.525, 0.46), (0.5, 0.40),
        ]
    else:
        right = [
            (0.5, 0.010), (0.925, 0.010), (0.950, 0.10), (0.982 - wide * 0.02, 0.24),
            (0.972 - wide * 0.02, 0.62), (0.970 - wide * 0.03, 0.985),
            (0.545 - wide * 0.02, 0.985), (0.522, 0.40), (0.5, 0.345),
        ]
    left = [(1.0 - u, v) for u, v in reversed(right)]
    return right + left


def draw_bottom(spec):
    kind = spec["kind"]
    shorts = kind == "shorts"
    joggers = kind == "joggers"
    color = spec["color"]
    if shorts:
        art = Art(872, 793)
    else:
        art = Art(536, 1072)
    mask = art.new_mask()
    poly = bottom_silhouette(art, shorts=shorts, joggers=joggers, wide=spec.get("wide", 0.0))
    art.mask_poly(mask, poly)
    art.fill(mask, color, darken(color, 0.16))
    edge_stroke(art, mask, poly, color, alpha=150 if sum(color) > 520 else 95)
    body_shading(art, mask, color, 0.14)

    lay = art.overlay()
    waist_v = 0.075 if not shorts else 0.085
    # waistband
    band = [(0.075, 0.010), (0.925, 0.010), (0.935, waist_v), (0.065, waist_v)]
    art.poly(lay, band, darken(color, 0.05), 255)
    seam(art, lay, [(0.065, waist_v), (0.935, waist_v)], darken(color, 0.45), 0.0035, 190)
    # belt loops
    for u in (0.16, 0.34, 0.66, 0.84):
        art.poly(lay, [(u - 0.014, 0.010), (u + 0.014, 0.010), (u + 0.014, waist_v + 0.012), (u - 0.014, waist_v + 0.012)], darken(color, 0.12), 255)
        seam(art, lay, [(u - 0.014, 0.010), (u - 0.014, waist_v + 0.012)], darken(color, 0.45), 0.0022, 160)
        seam(art, lay, [(u + 0.014, 0.010), (u + 0.014, waist_v + 0.012)], darken(color, 0.45), 0.0022, 160)
    # button + fly
    art.ellipse(lay, 0.5, 0.042, 0.020, 0.020, darken(color, 0.3), 230)
    art.ellipse(lay, 0.492, 0.036, 0.007, 0.007, lighten(color, 0.5), 210)
    seam(art, lay, [(0.5, waist_v), (0.5, 0.345 if not shorts else 0.40)], darken(color, 0.45), 0.0032, 170)
    seam(art, lay, [(0.535, waist_v + 0.01), (0.535, 0.30 if not shorts else 0.36), (0.5, 0.345 if not shorts else 0.40)], darken(color, 0.45), 0.0028, 150)
    # front pockets
    for side in (-1, 1):
        seam(art, lay, [(0.5 + side * 0.40, waist_v + 0.005), (0.5 + side * 0.42, 0.16), (0.5 + side * 0.33, 0.20)], darken(color, 0.45), 0.0032, 170)
        stitch(art, lay, [(0.5 + side * 0.405, waist_v + 0.01), (0.5 + side * 0.42, 0.155), (0.5 + side * 0.34, 0.19)], lighten(color, 0.4), 0.0022, 110)
    # outer + inner leg seams
    for side in (-1, 1):
        seam(art, lay, [(0.5 + side * 0.455, 0.10), (0.5 + side * 0.475, 0.30), (0.5 + side * 0.468, 0.62), (0.5 + side * 0.452, 0.975)], darken(color, 0.42), 0.0032, 140)
        seam(art, lay, [(0.5 + side * 0.022, 0.42), (0.5 + side * 0.030, 0.70), (0.5 + side * 0.036, 0.975)], darken(color, 0.42), 0.0030, 130)
    # hem stitch
    for side in (-1, 1):
        stitch(art, lay, [(0.5 + side * 0.455, 0.955), (0.5 + side * 0.040, 0.955)], lighten(color, 0.4), 0.0024, 120)
    # knee creases / folds
    for side in (-1, 1):
        soft_fold(art, art.overlay(), [(0.5 + side * 0.16, 0.52), (0.5 + side * 0.20, 0.62), (0.5 + side * 0.17, 0.74)], darken(color, 0.5), 0.012, 46)
        soft_fold(art, art.overlay(), [(0.5 + side * 0.30, 0.30), (0.5 + side * 0.33, 0.55), (0.5 + side * 0.31, 0.90)], lighten(color, 0.5), 0.016, 30)

    if kind == "jeans":
        # denim twill texture + contrast stitching
        for i in range(1, 14):
            u = 0.06 + 0.88 * i / 14
            art.line(lay, [(u, 0.10), (u - 0.02, 0.97)], lighten(color, 0.35), width=0.0018, alpha=26)
        for side in (-1, 1):
            stitch(art, lay, [(0.5 + side * 0.455, 0.10), (0.5 + side * 0.475, 0.30), (0.5 + side * 0.468, 0.62), (0.5 + side * 0.452, 0.975)], lighten(color, 0.55), 0.0024, 150)
            # back pocket hint / coin pocket
            seam(art, lay, [(0.5 + side * 0.33, 0.12), (0.5 + side * 0.40, 0.12)], lighten(color, 0.5), 0.0024, 120)
    elif kind == "trousers":
        # centre crease
        for side in (-1, 1):
            seam(art, lay, [(0.5 + side * 0.24, 0.10), (0.5 + side * 0.25, 0.55), (0.5 + side * 0.245, 0.97)], lighten(color, 0.35), 0.0035, 90)
            seam(art, lay, [(0.5 + side * 0.245, 0.10), (0.5 + side * 0.255, 0.55), (0.5 + side * 0.25, 0.97)], darken(color, 0.4), 0.0022, 70)
        # slanted side pockets
        for side in (-1, 1):
            seam(art, lay, [(0.5 + side * 0.43, waist_v + 0.01), (0.5 + side * 0.40, 0.17)], darken(color, 0.45), 0.0032, 170)
    elif kind == "chinos":
        for side in (-1, 1):
            seam(art, lay, [(0.5 + side * 0.24, 0.12), (0.5 + side * 0.25, 0.55), (0.5 + side * 0.245, 0.97)], lighten(color, 0.3), 0.0030, 70)
            # slant pocket
            seam(art, lay, [(0.5 + side * 0.43, waist_v + 0.01), (0.5 + side * 0.385, 0.18)], darken(color, 0.45), 0.0034, 180)
            stitch(art, lay, [(0.5 + side * 0.42, waist_v + 0.02), (0.5 + side * 0.38, 0.175)], lighten(color, 0.4), 0.0022, 110)
    elif kind == "joggers":
        # drawstring
        for side in (-1, 1):
            art.line(lay, [(0.5 + side * 0.02, 0.06), (0.5 + side * 0.05, 0.19)], lighten(color, 0.65), width=0.008, alpha=235)
            art.ellipse(lay, 0.5 + side * 0.05, 0.195, 0.012, 0.014, lighten(color, 0.55), 240)
        # elastic cuffs
        for side in (-1, 1):
            u0 = 0.5 + side * 0.475 if side < 0 else 0.5 + side * 0.035
            u1 = 0.5 + side * 0.035 if side < 0 else 0.5 + side * 0.475
            rib_band(art, mask, min(u0, u1), 0.925, max(u0, u1), 0.985, color, vertical=True, lines=12, alpha=75)
        # side pocket seams
        for side in (-1, 1):
            seam(art, lay, [(0.5 + side * 0.42, waist_v + 0.01), (0.5 + side * 0.44, 0.22)], darken(color, 0.42), 0.003, 150)
    art.img.alpha_composite(lay)
    return art.finish()


# ---------------------------------------------------------------------------
# Ties
# ---------------------------------------------------------------------------

def draw_tie(spec):
    art = Art(268, 1072)
    color = spec["color"]
    secondary = spec["secondary"]
    mask = art.new_mask()
    # knot
    knot = [(0.27, 0.004), (0.73, 0.004), (0.64, 0.085), (0.36, 0.085)]
    art.mask_poly(mask, knot)
    # blade
    blade = [
        (0.36, 0.085), (0.64, 0.085),
        (0.80, 0.42), (0.60, 0.955), (0.5, 1.0), (0.40, 0.955), (0.20, 0.42),
    ]
    art.mask_poly(mask, blade)
    art.fill(mask, color, darken(color, 0.20), light=0.06)
    edge_stroke(art, mask, knot, color, alpha=110, width=0.012)
    edge_stroke(art, mask, blade, color, alpha=110, width=0.012)

    # pattern
    pat = art.overlay()
    if spec.get("pattern") == "stripe":
        # diagonal stripes
        for i in range(-6, 22):
            y = i * 0.075
            art.line(pat, [(0.0, y + 0.06), (1.0, y - 0.06)], secondary, width=0.035, alpha=235)
    else:
        # tiny dot texture
        for row in range(26):
            for col in range(6):
                u = 0.12 + col * 0.15 + (0.075 if row % 2 else 0.0)
                v = 0.10 + row * 0.034
                art.ellipse(pat, u, v, 0.016, 0.006, secondary, 190)
    art.img.alpha_composite(art.clip(pat, mask))

    # shading: centre highlight, edge darkening, knot shadow
    hi = art.overlay()
    art.line(hi, [(0.46, 0.10), (0.44, 0.50), (0.47, 0.92)], lighten(color, 0.55), width=0.06, alpha=60)
    art.img.alpha_composite(art.clip(art.blur(hi, 0.018), mask))
    sh = art.overlay()
    art.line(sh, [(0.76, 0.12), (0.80, 0.42), (0.60, 0.95)], darken(color, 0.6), width=0.05, alpha=80)
    art.line(sh, [(0.24, 0.12), (0.20, 0.42), (0.40, 0.95)], darken(color, 0.6), width=0.04, alpha=60)
    art.img.alpha_composite(art.clip(art.blur(sh, 0.020), mask))
    # knot shading + seam
    lay = art.overlay()
    art.line(lay, [(0.36, 0.085), (0.64, 0.085)], darken(color, 0.55), width=0.012, alpha=200)
    art.line(lay, [(0.27, 0.004), (0.36, 0.085)], darken(color, 0.45), width=0.008, alpha=160)
    art.line(lay, [(0.73, 0.004), (0.64, 0.085)], darken(color, 0.45), width=0.008, alpha=160)
    art.img.alpha_composite(art.clip(lay, mask))
    return art.finish()


# ---------------------------------------------------------------------------
# Item specs
# ---------------------------------------------------------------------------

ITEMS = [
    dict(id="01", slug="white-tee", kind="tee", color=(241, 239, 232), aspect=1.0),
    dict(id="02", slug="grey-tee", kind="tee", color=(154, 155, 156), aspect=1.0),
    dict(id="03", slug="black-tee", kind="tee", color=(30, 31, 36), aspect=1.0),
    dict(id="04", slug="white-shirt", kind="shirt", color=(241, 239, 232), aspect=0.86),
    dict(id="05", slug="blue-shirt", kind="shirt", color=(77, 127, 168), aspect=0.86),
    dict(id="06", slug="navy-jumper", kind="jumper", color=(29, 44, 71), aspect=1.0),
    dict(id="07", slug="grey-hoodie", kind="hoodie", color=(154, 155, 156), aspect=0.95),
    dict(id="08", slug="black-jacket", kind="jacket", color=(30, 31, 36), aspect=0.95),
    dict(id="09", slug="olive-jacket", kind="jacket", color=(111, 115, 82), aspect=0.95, field=True),
    dict(id="10", slug="blue-jeans", kind="jeans", color=(63, 106, 154), aspect=0.50),
    dict(id="11", slug="black-jeans", kind="jeans", color=(34, 35, 40), aspect=0.50),
    dict(id="12", slug="grey-joggers", kind="joggers", color=(154, 155, 156), aspect=0.50),
    dict(id="13", slug="beige-chinos", kind="chinos", color=(200, 180, 154), aspect=0.50),
    dict(id="14", slug="black-shorts", kind="shorts", color=(30, 31, 36), aspect=1.10),
    dict(id="15", slug="navy-trousers", kind="trousers", color=(29, 44, 71), aspect=0.48),
    dict(id="16", slug="navy-tie", kind="tie", color=(27, 42, 69), secondary=(51, 71, 106), pattern="texture", aspect=0.25),
    dict(id="17", slug="burgundy-tie", kind="tie", color=(110, 36, 51), secondary=(201, 164, 74), pattern="stripe", aspect=0.25),
    dict(id="18", slug="navy-puffer", kind="puffer", color=(22, 35, 58), aspect=0.82),
]


def render_item(spec):
    kind = spec["kind"]
    if kind == "tee":
        content = draw_tee(spec)
    elif kind == "shirt":
        content = draw_shirt(spec)
    elif kind == "jumper":
        content = draw_jumper(spec)
    elif kind == "hoodie":
        content = draw_hoodie(spec)
    elif kind == "jacket":
        content = draw_jacket(spec)
    elif kind == "puffer":
        content = draw_puffer(spec)
    elif kind == "tie":
        content = draw_tie(spec)
    else:
        content = draw_bottom(spec)

    # Normalise to the exact content box the app expects.
    full_height = kind in ("jeans", "joggers", "chinos", "trousers", "tie")
    if full_height:
        target_h = CANVAS_H - 2 * PAD
        target_w = int(round(target_h * spec["aspect"]))
    else:
        target_w = CANVAS_W - 2 * PAD
        target_h = int(round(target_w / spec["aspect"]))
    content = content.resize((target_w, target_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (CANVAS_W, CANVAS_H), (0, 0, 0, 0))
    canvas.alpha_composite(content, ((CANVAS_W - target_w) // 2, (CANVAS_H - target_h) // 2))
    return canvas, target_w / target_h


def make_sheet(rendered, out_path):
    cols = 6
    cell_w, cell_h = 300, 360
    rows = (len(rendered) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h), (240, 239, 236))
    draw = ImageDraw.Draw(sheet)
    for i, (spec, im) in enumerate(rendered):
        cx = (i % cols) * cell_w
        cy = (i // cols) * cell_h
        thumb = im.copy()
        thumb.thumbnail((cell_w - 24, cell_h - 44), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (cx + (cell_w - thumb.width) // 2, cy + (cell_h - 44 - thumb.height) // 2), thumb)
        draw.text((cx + 12, cy + cell_h - 28), f"{spec['id']} {spec['slug']}", fill=(40, 34, 28))
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, optimize=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sheet", default="", help="also write a contact sheet PNG to this path")
    args = ap.parse_args()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rendered = []
    aspects = {}
    for spec in ITEMS:
        im, aspect = render_item(spec)
        out = OUT_DIR / f"{spec['id']}-{spec['slug']}.png"
        im.save(out, optimize=True)
        rendered.append((spec, im))
        aspects[spec["id"]] = round(aspect, 3)
        print(f"wrote {out.relative_to(ROOT)} ({im.width}x{im.height}, aspect {aspect:.3f})")
    print("ASPECTS =", aspects)
    if args.sheet:
        make_sheet(rendered, args.sheet)
        print(f"wrote sheet {args.sheet}")


if __name__ == "__main__":
    main()
