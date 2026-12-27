#!/usr/bin/env python3
"""Generate worn-on-mannequin garment sprites (600x750 RGBA) from the flat-lay photos.

Each wardrobe item is warped from its flat-lay cutout onto the tailor's-form
figure (src/assets/mannequin/figure.svg, 600x750 stage) with a thin-plate-spline
mapping, masked by a worn-garment silhouette, then lit with procedural shading,
fold shadows and a baked soft drop shadow.  Output: src/assets/worn/<id>.png.

Usage:
    python3 scripts/make_worn_sprites.py                 # all items + sheets
    python3 scripts/make_worn_sprites.py --only 01,08   # subset
    python3 scripts/make_worn_sprites.py --no-sheets    # sprites only
"""
from __future__ import annotations

import argparse
import glob
import math
import os
import re
import sys
import zlib
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.interpolate import PchipInterpolator, RBFInterpolator

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WARDROBE_DIR = os.path.join(ROOT, "src", "assets", "wardrobe")
WORN_DIR = os.path.join(ROOT, "src", "assets", "worn")
ITEMS_TS = os.path.join(ROOT, "src", "data", "items.ts")
FIGURE_SVG = os.path.join(ROOT, "src", "assets", "mannequin", "figure.svg")

W, H = 600, 750
SS = 2  # supersampling factor for rendering
WW, HH = W * SS, H * SS
CX = 299.5


def mirror(x):
    return 2.0 * CX - x


# ---------------------------------------------------------------------------
# Figure geometry (measured from figure.svg rendered at 600x750)
# ---------------------------------------------------------------------------

# Left torso edge x at row y (symmetric about CX).
_TORSO_L = [
    (104, 279.5), (106, 270.0), (110, 262.0), (115, 251.0), (120, 241.0), (125, 233.0),
    (130, 225.0), (135, 218.0), (140, 214.0), (145, 215.0), (150, 216.0), (160, 217.0),
    (170, 219.0), (180, 220.0), (190, 222.0), (200, 223.0), (210, 225.0), (220, 226.0),
    (230, 228.0), (240, 230.0), (250, 231.0), (260, 233.0), (270, 235.0), (280, 237.0),
    (290, 239.0), (300, 240.0), (310, 242.0), (318, 243.0), (325, 241.5), (330, 240.0),
    (340, 237.0), (350, 235.0), (360, 232.0), (370, 230.0), (380, 229.0), (390, 227.0),
    (400, 226.0), (410, 226.0), (420, 226.0), (430, 226.0), (440, 226.0), (450, 227.0),
    (460, 227.0), (470, 227.0), (472, 227.0),
]
# Left leg outer / inner edge x at row y.
_LEG_OUT_L = [
    (472, 227.0), (480, 227.0), (500, 227.0), (520, 227.0), (540, 228.0), (560, 229.0),
    (580, 232.0), (600, 235.0), (620, 237.0), (640, 240.0), (660, 243.0), (680, 247.0),
    (700, 249.0), (710, 246.0), (720, 244.0), (730, 246.0),
]
_LEG_IN_L = [
    (472, 300.0), (480, 294.0), (490, 290.0), (500, 287.0), (510, 285.0), (520, 283.0),
    (530, 281.0), (540, 280.0), (550, 278.0), (560, 277.0), (570, 277.0), (580, 276.0),
    (590, 275.0), (600, 274.0), (610, 274.0), (620, 273.0), (630, 273.0), (640, 272.0),
    (650, 272.0), (660, 272.0), (670, 272.0), (680, 272.0), (690, 273.0), (700, 275.0),
    (710, 278.0), (720, 281.0), (730, 284.0),
]
# Left arm centreline x and half-width at row y.
_ARM_C_L = [
    (132, 225.5), (136, 223.0), (144, 220.5), (152, 218.0), (160, 215.5), (168, 212.5),
    (176, 210.8), (184, 209.0), (192, 207.5), (200, 206.0), (208, 204.5), (216, 203.0),
    (224, 201.5), (232, 200.0), (240, 198.8), (248, 197.5), (256, 196.3), (264, 195.0),
    (272, 193.8), (280, 192.5), (288, 191.5), (296, 190.5), (304, 189.5), (312, 188.5),
    (320, 187.8), (328, 187.0), (336, 186.3), (344, 185.5), (352, 185.3), (360, 185.0),
    (368, 184.8), (376, 184.5), (384, 185.0), (392, 185.5), (400, 186.3), (408, 187.0),
    (416, 187.8), (424, 188.5), (432, 189.0),
]
_ARM_HW_L = [
    (132, 4.0), (136, 6.5), (144, 15.0), (152, 15.5), (160, 16.5), (168, 17.0), (176, 17.3),
    (184, 17.5), (200, 17.5), (216, 17.5), (232, 17.5), (248, 17.0), (264, 16.5), (280, 16.0),
    (296, 16.0), (312, 16.0), (328, 15.5), (344, 15.0), (360, 14.5), (376, 14.0), (392, 14.0),
    (408, 14.5), (416, 13.5), (424, 12.0), (432, 8.0),
]

torso_l = PchipInterpolator(*zip(*_TORSO_L))
leg_out_l = PchipInterpolator(*zip(*_LEG_OUT_L))
leg_in_l = PchipInterpolator(*zip(*_LEG_IN_L))
arm_c_l = PchipInterpolator(*zip(*_ARM_C_L))
arm_hw_l = PchipInterpolator(*zip(*_ARM_HW_L))


def torso_side_x(y, ease, drape, flare=0.0, hem_y=None):
    """Left torso edge of a worn garment at row y."""
    base = float(torso_l(y))
    chest = float(torso_l(200.0))
    x = base - ease - drape * (base - chest)
    if flare and hem_y is not None and y > hem_y - 34:
        x -= flare * ((y - (hem_y - 34)) / 34.0)
    return x


def arm_c(y, side):
    c = float(arm_c_l(y))
    return c if side == "L" else mirror(c)


def arm_hw(y):
    return float(arm_hw_l(y))


# ---------------------------------------------------------------------------
# Item metadata (parsed from src/data/items.ts)
# ---------------------------------------------------------------------------

@dataclass
class ItemMeta:
    id: str
    n: float
    name: str
    short_name: str
    category: str
    subcategory: str
    color: str
    color_hex: str
    secondary_hex: str | None
    pattern: str
    fit: str
    fabric: str
    neckline: str
    image_path: str | None


def load_items() -> list[ItemMeta]:
    src = open(ITEMS_TS, encoding="utf-8").read()
    style = {}
    for m in re.finditer(
        r'"([0-9a-d]+)":\s*\{\s*fit:\s*"([^"]+)",\s*fabric:\s*"([^"]+)",\s*style:\s*\[[^\]]*\],\s*neckline:\s*"([^"]+)"',
        src,
    ):
        style[m.group(1)] = {"fit": m.group(2), "fabric": m.group(3), "neckline": m.group(4)}
    seed_re = re.compile(
        r'id:\s*"([^"]+)",\s*n:\s*([\d.]+),\s*name:\s*"([^"]+)",\s*shortName:\s*"([^"]+)",\s*'
        r'category:\s*"([^"]+)",\s*subcategory:\s*"([^"]+)",\s*color:\s*"([^"]+)",\s*'
        r'colorLabel:\s*"([^"]+)",\s*colorHex:\s*"([^"]+)",(?:\s*secondaryHex:\s*"([^"]+)",)?\s*'
        r'pattern:\s*"([^"]+)"',
        re.S,
    )
    items = []
    for m in seed_re.findall(src):
        iid, n, name, short, cat, sub, color, _cl, chex, shex, pattern = m
        n = float(n)
        needle = f"/{iid}-"
        matches = [p for p in sorted(glob.glob(os.path.join(WARDROBE_DIR, "*.png"))) if needle in p.replace(os.sep, "/")]
        img = matches[0] if matches else None
        st = style.get(iid, {"fit": "regular", "fabric": "jersey", "neckline": "none"})
        items.append(
            ItemMeta(
                id=iid, n=n, name=name, short_name=short, category=cat, subcategory=sub,
                color=color, color_hex=chex, secondary_hex=shex or None, pattern=pattern,
                fit=st["fit"], fabric=st["fabric"], neckline=st["neckline"], image_path=img,
            )
        )
    return items


# ---------------------------------------------------------------------------
# Source flat-lay analysis
# ---------------------------------------------------------------------------

class Source:
    def __init__(self, path: str):
        im = Image.open(path).convert("RGBA")
        arr = np.asarray(im).astype(np.float32) / 255.0
        self.rgb = arr[:, :, :3]
        self.alpha = arr[:, :, 3]
        self.mask = self.alpha > 0.5
        ys, xs = np.where(self.mask)
        self.x0, self.x1 = int(xs.min()), int(xs.max())
        self.y0, self.y1 = int(ys.min()), int(ys.max())
        self.w = self.x1 - self.x0 + 1
        self.h = self.y1 - self.y0 + 1
        self.cx = (self.x0 + self.x1) / 2.0
        self.left = np.full(self.h, np.nan, np.float32)
        self.right = np.full(self.h, np.nan, np.float32)
        self.width = np.zeros(self.h, np.float32)
        for i in range(self.h):
            r = np.where(self.mask[self.y0 + i])[0]
            if len(r):
                self.left[i] = r.min()
                self.right[i] = r.max()
                self.width[i] = r.max() - r.min() + 1
        # colour-pad transparent pixels with the nearest opaque colour
        _, (iy, ix) = ndimage.distance_transform_edt(~self.mask, return_indices=True)
        self.padded = self.rgb[iy, ix]

    # normalised helpers (u: 0..1 across bbox, v: 0..1 down bbox)
    def X(self, u):
        return self.x0 + u * (self.w - 1)

    def Y(self, v):
        return self.y0 + v * (self.h - 1)

    def S(self, u, v):
        return (self.X(u), self.Y(v))

    def row(self, v):
        i = int(round(np.clip(v, 0, 1) * (self.h - 1)))
        return i

    def L(self, v):
        i = self.row(v)
        return float(self.left[i]) if not np.isnan(self.left[i]) else self.x0

    def R(self, v):
        i = self.row(v)
        return float(self.right[i]) if not np.isnan(self.right[i]) else self.x1

    def Wd(self, v):
        i = self.row(v)
        return float(self.width[i])

    def runs_at(self, v):
        y = int(round(self.Y(v)))
        y = int(np.clip(y, 0, self.mask.shape[0] - 1))
        xs = np.where(self.mask[y])[0]
        if len(xs) == 0:
            return []
        out = []
        s = p = xs[0]
        for x in xs[1:]:
            if x > p + 1:
                out.append((int(s), int(p)))
                s = x
            p = x
        out.append((int(s), int(p)))
        return out

    def median_colour(self, u0=0.35, u1=0.65, v0=0.3, v1=0.7):
        xa, xb = int(self.X(u0)), int(self.X(u1))
        ya, yb = int(self.Y(v0)), int(self.Y(v1))
        sub = self.rgb[ya:yb, xa:xb]
        m = self.mask[ya:yb, xa:xb]
        if m.sum() == 0:
            return np.array([0.5, 0.5, 0.5], np.float32)
        return np.median(sub[m], axis=0)


# ---------------------------------------------------------------------------
# Silhouette builders (stage coordinates, 600x750)
# ---------------------------------------------------------------------------

def bezier(p0, p1, p2, p3, n=14):
    pts = []
    for i in range(n + 1):
        t = i / n
        mt = 1 - t
        x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
        y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
        pts.append((x, y))
    return pts


def neckline_points(kind, half, ny, dip, n=14):
    """Points from the right neck point (CX+half, ny) to the left neck point (CX-half, ny)."""
    R = (CX + half, ny)
    L = (CX - half, ny)
    if kind == "v":
        return [R, (CX, ny + dip), L]
    if kind == "collar":
        # narrow V with a small collar roll at the top
        return [R, (CX + half * 0.45, ny + 1.5), (CX + half * 0.16, ny + dip * 0.55), (CX, ny + dip),
                (CX - half * 0.16, ny + dip * 0.55), (CX - half * 0.45, ny + 1.5), L]
    if kind == "henley":
        pts = bezier(R, (CX + half * 0.9, ny + dip * 0.85), (CX + half * 0.45, ny + dip), (CX, ny + dip), n)
        pts += [(CX + 3.5, ny + dip + 4), (CX, ny + dip + 11), (CX - 3.5, ny + dip + 4)]
        pts += bezier((CX, ny + dip), (CX - half * 0.45, ny + dip), (CX - half * 0.9, ny + dip * 0.85), L, n)
        return pts
    if kind == "polo":
        pts = bezier(R, (CX + half * 0.9, ny + dip * 0.8), (CX + half * 0.42, ny + dip), (CX, ny + dip), n)
        pts += [(CX + 3, ny + dip + 3), (CX, ny + dip + 9), (CX - 3, ny + dip + 3)]
        pts += bezier((CX, ny + dip), (CX - half * 0.42, ny + dip), (CX - half * 0.9, ny + dip * 0.8), L, n)
        return pts
    if kind == "zip":
        pts = bezier(R, (CX + half * 0.95, ny + dip * 0.7), (CX + half * 0.5, ny + dip), (CX + 2, ny + dip), n)
        pts += [(CX, ny + dip + 3), (CX - 2, ny + dip)]
        pts += bezier((CX - 2, ny + dip), (CX - half * 0.5, ny + dip), (CX - half * 0.95, ny + dip * 0.7), L, n)
        return pts
    if kind == "stand":
        pts = bezier(R, (CX + half * 0.9, ny + dip * 0.6), (CX + half * 0.4, ny + dip), (CX, ny + dip), n)
        pts += bezier((CX, ny + dip), (CX - half * 0.4, ny + dip), (CX - half * 0.9, ny + dip * 0.6), L, n)
        return pts
    # crew / hood opening: U shape
    pts = bezier(R, (CX + half * 0.98, ny + dip * 0.72), (CX + half * 0.52, ny + dip), (CX, ny + dip), n)
    pts += bezier((CX, ny + dip), (CX - half * 0.52, ny + dip), (CX - half * 0.98, ny + dip * 0.72), L, n)
    return pts


def torso_polygon(p):
    """Closed polygon for the torso of a top/layer."""
    ease_sh = p["ease_sh"]
    ease = p["ease_chest"]
    drape = p["drape"]
    flare = p.get("flare", 0.0)
    hem_y = p["hem_y"]
    hem_bow = p.get("hem_bow", 2.5)
    nh = p["neck_half"]
    ny = p["neck_y"]
    left = []
    # shoulder slope (neck -> shoulder tip), offset from the figure shoulder
    for y in range(int(round(ny)) + 1, 143, 2):
        x = float(torso_l(y)) - ease_sh
        x = min(x, CX - nh)
        left.append((x, float(y)))
    # side seam
    for y in range(143, int(round(hem_y)) + 1, 2):
        left.append((torso_side_x(float(y), ease, drape, flare, hem_y), float(y)))
    if left[-1][1] < hem_y:
        left.append((torso_side_x(hem_y, ease, drape, flare, hem_y), hem_y))
    xl = left[-1][0]
    xr = mirror(xl)
    half = (xr - xl) / 2.0
    hem = []
    for i in range(1, 24):
        t = i / 24.0
        x = xl + (xr - xl) * t
        u = (x - CX) / half
        hem.append((x, hem_y + hem_bow * (1 - u * u)))
    right = [(mirror(x), y) for x, y in reversed(left)]
    neck = neckline_points(p["neck"], nh, ny, p["neck_dip"])
    return left + hem + right + neck


def sleeve_hw(p, y):
    """Half-width of a worn sleeve at row y (smooth, with rolled cuff bulge)."""
    y_start = p.get("sl_start", 140.0)
    y_end = p["sl_end"]
    hw_top = p["sl_hw_top"]
    hw_mid = p["sl_hw_mid"]
    hw_cuff = p["sl_hw_cuff"]
    rolled = p.get("rolled", False)
    if y <= 260.0:
        t = float(np.clip((y - y_start) / max(1.0, 260.0 - y_start), 0.0, 1.0))
        s = t * t * (3.0 - 2.0 * t)
        base = hw_top + (hw_mid - hw_top) * s
    else:
        t = float(np.clip((y - 260.0) / max(1.0, y_end - 260.0), 0.0, 1.0))
        s = t * t * (3.0 - 2.0 * t)
        base = hw_mid + (hw_cuff - hw_mid) * s
    if rolled and y > y_end - 18.0:
        # thicker rolled cuff band at the new sleeve end
        tb = min(1.0, (y - (y_end - 18.0)) / 18.0)
        base += 2.4 * math.sin(tb * math.pi * 0.5)
    return base


def sleeve_edges(p, side, y):
    """Outer and inner x of a worn sleeve at row y."""
    y_start = p.get("sl_start", 140.0)
    blend_end = p.get("sl_blend", 182.0)
    start_x = float(torso_l(y_start)) - p["ease_sh"] - 1.0  # left-side shoulder tip
    c = arm_c(y, side)
    hw = sleeve_hw(p, y)
    target = (c - hw) if side == "L" else (c + hw)
    if y < blend_end:
        t = (y - y_start) / (blend_end - y_start)
        s = t * (0.55 + 0.45 * t)
        sx = start_x if side == "L" else mirror(start_x)
        out = sx + (target - sx) * s
    else:
        out = target
    inn = (c + hw) if side == "L" else (c - hw)
    return out, inn


def sleeve_polygon(p, side):
    """Closed polygon for a worn sleeve on the given side ('L' or 'R')."""
    y_start = p.get("sl_start", 140.0)
    y_end = p["sl_end"]
    cuff_angle = p.get("cuff_angle", 4.0)

    ys = np.arange(y_start, y_end + 0.01, 2.0)
    edges = [sleeve_edges(p, side, float(y)) for y in ys]
    outer = [(e[0], float(y)) for e, y in zip(edges, ys)]
    inner = [(e[1], float(y)) for e, y in zip(edges, ys)]
    # cuff edge from outer corner to inner corner (inner corner sits a little lower)
    co = outer[-1]
    ci = (inner[-1][0], inner[-1][1] + cuff_angle)
    cuff = []
    for i in range(1, 8):
        t = i / 8.0
        x = co[0] + (ci[0] - co[0]) * t
        y = co[1] + (ci[1] - co[1]) * t + 1.5 * math.sin(t * math.pi)
        cuff.append((x, y))
    poly = outer + cuff + [(ci[0], ci[1])] + list(reversed(inner))
    return poly


def hood_polygons(p):
    """Outer and inner (hole) polygons of a hood bunched around the neck."""
    h = p["hood"]
    rx = h.get("rx", 44.0)
    top = h.get("top", 84.0)
    cy = h.get("cy", 112.0)
    hole_rx = h.get("hole_rx", 24.0)
    hole_top = h.get("hole_top", 92.0)
    bottom = h.get("bottom", 138.0)
    hole_bottom = h.get("hole_bottom", bottom + 4.0)
    outer = []
    # outer boundary, clockwise from bottom-left
    outer += bezier((CX - rx, bottom), (CX - rx - 3, cy + 8), (CX - rx - 2, top + 14), (CX - rx + 10, top + 2), 12)
    outer += bezier((CX - rx + 10, top + 2), (CX - rx + 20, top - 2), (CX - 14, top + 4), (CX, top + 4), 10)
    outer += bezier((CX, top + 4), (CX + 14, top + 4), (CX + rx - 20, top - 2), (CX + rx - 10, top + 2), 10)
    outer += bezier((CX + rx - 10, top + 2), (CX + rx + 2, top + 14), (CX + rx + 3, cy + 8), (CX + rx, bottom), 12)
    outer += [(CX + rx - 6, bottom + 4), (CX - rx + 6, bottom + 4)]
    inner = []
    inner += bezier((CX - hole_rx, hole_bottom), (CX - hole_rx, cy + 14), (CX - hole_rx + 2, hole_top + 8), (CX - hole_rx + 9, hole_top + 2), 10)
    inner += bezier((CX - hole_rx + 9, hole_top + 2), (CX - 8, hole_top - 1), (CX + 8, hole_top - 1), (CX + hole_rx - 9, hole_top + 2), 8)
    inner += bezier((CX + hole_rx - 9, hole_top + 2), (CX + hole_rx - 2, hole_top + 8), (CX + hole_rx, cy + 14), (CX + hole_rx, hole_bottom), 10)
    return outer, inner


def bottom_polygons(p):
    """Closed polygon for the waist/hip block of a worn bottom.

    The block stops at the crotch (with a small curved crotch seam) instead of
    running to the hem, so the two leg polygons below the crotch stay separate
    and the space between the legs is transparent.
    """
    hem_y = p["hem_y"]
    ease_waist = p["ease_waist"]
    ease_hip = p["ease_hip"]
    ease_leg = p["ease_leg"]
    flare = p.get("flare", 0.0)
    waist_y = p.get("waist_y", 304.0)
    crotch_y = p.get("crotch_y", 472.0)
    crotch_dip = p.get("crotch_dip", 5.0)
    # waistband top edge (slight downward bow)
    wl = float(torso_l(318.0)) - ease_waist
    wr = mirror(wl)
    top_bow = p.get("waist_bow", 2.0)
    top = []
    for i in range(0, 17):
        t = i / 16.0
        x = wl + (wr - wl) * t
        u = (x - CX) / ((wr - wl) / 2.0)
        top.append((x, waist_y + top_bow * (1 - u * u)))
    # left side from waist to crotch
    def side_x(y):
        base = float(torso_l(y)) if y <= 472 else float(leg_out_l(y))
        if y <= 472:
            # blend waist ease -> hip ease
            t = np.clip((y - waist_y) / (410.0 - waist_y), 0.0, 1.0)
            e = ease_waist + (ease_hip - ease_waist) * t
            # blend toward the leg ease near the crotch so the side seam meets the leg
            tb = np.clip((y - 440.0) / max(1.0, crotch_y - 440.0), 0.0, 1.0)
            e = e + (ease_leg - e) * tb
            return base - e
        return base - ease_leg - flare * ((y - 472.0) / max(1.0, hem_y - 472.0))

    left = []
    for y in range(int(round(waist_y)) + 2, int(round(crotch_y)) + 1, 2):
        left.append((side_x(float(y)), float(y)))
    if left[-1][1] < crotch_y:
        left.append((side_x(crotch_y), crotch_y))
    xl = left[-1][0]
    xr = mirror(xl)
    # curved crotch seam, right -> left, dipping slightly at the centre so the
    # legs overlap the hip block and no gap opens at the crotch
    seam = []
    for i in range(1, 16):
        t = i / 16.0
        x = xr + (xl - xr) * t
        u = (x - CX) / ((xr - xl) / 2.0)
        seam.append((x, crotch_y + crotch_dip * (1 - u * u)))
    right_down = [(mirror(x), y) for x, y in left]
    return top + right_down + seam + list(reversed(left))


def leg_edges(p, y):
    """Outer and inner x of the left leg at row y (for bottoms)."""
    hem_y = p["hem_y"]
    ease_leg = p["ease_leg"]
    flare = p.get("flare", 0.0)
    crotch_y = p.get("crotch_y", 472.0)
    taper = p.get("taper", 0.0)  # >0 narrows toward hem (joggers), <0 widens (wide-leg)
    gap_flare = p.get("gap_flare", 0.0)
    cuff_hw = p.get("cuff_hw", None)
    t = float(np.clip((y - crotch_y) / max(1.0, hem_y - crotch_y), 0.0, 1.0))
    out = float(leg_out_l(y)) - ease_leg - flare * t + taper * t
    inn = float(leg_in_l(y)) + ease_leg * 0.55 - taper * 0.9 * t - gap_flare * t
    if cuff_hw is not None and y >= hem_y - 1.0:
        c = (out + inn) / 2.0
        out, inn = c - cuff_hw, c + cuff_hw
    return out, inn


def leg_polygon(p, side):
    """Single leg polygon from the crotch down to the hem (for bottoms)."""
    hem_y = p["hem_y"]
    crotch_y = p.get("crotch_y", 472.0)
    ys = np.arange(crotch_y, hem_y + 0.01, 2.0)
    edges = [leg_edges(p, float(y)) for y in ys]
    outer = [(e[0], float(y)) for e, y in zip(edges, ys)]
    inner = [(e[1], float(y)) for e, y in zip(edges, ys)]
    # hem edge with a slight curve
    hem = []
    for i in range(1, 8):
        t = i / 8.0
        x = outer[-1][0] + (inner[-1][0] - outer[-1][0]) * t
        hem.append((x, hem_y + 1.5 * math.sin(t * math.pi)))
    poly = outer + hem + [(inner[-1][0], inner[-1][1])] + list(reversed(inner))
    if side == "R":
        poly = [(mirror(x), y) for x, y in poly]
    return poly


def tie_polygons(p):
    """Knot + blade polygons for a worn tie."""
    knot_y = p.get("knot_y", 112.0)
    tip_y = p.get("tip_y", 270.0)
    knot_w = p.get("knot_w", 21.0)
    blade_w = p.get("blade_w", 27.0)
    sway = p.get("sway", 2.5)
    knot_h = p.get("knot_h", 20.0)
    # knot: trapezoid, wider at the top
    kt = knot_w / 2.0
    kb = knot_w * 0.36
    knot = [
        (CX - kt, knot_y), (CX + kt, knot_y),
        (CX + kb, knot_y + knot_h), (CX - kb, knot_y + knot_h),
    ]
    # blade: from the knot bottom, widening to blade_w around 40% down, then tapering to the tip
    y0 = knot_y + knot_h - 1
    blade = []
    n = 18
    left = []
    right = []
    for i in range(n + 1):
        t = i / n
        y = y0 + (tip_y - y0) * t
        # centreline sways gently
        c = CX + sway * math.sin(t * math.pi * 0.9) * (1 - 0.3 * t)
        if t < 0.42:
            hw = kb + (blade_w / 2.0 - kb) * (t / 0.42) ** 0.8
        else:
            u = (t - 0.42) / 0.58
            hw = (blade_w / 2.0) * max(0.0, 1 - u) ** 0.85
        left.append((c - hw, y))
        right.append((c + hw, y))
    blade = left + list(reversed(right))
    return knot, blade


# ---------------------------------------------------------------------------
# Rasterisation
# ---------------------------------------------------------------------------

def rasterize(polys, holes=None, blur=1.1):
    """Rasterise polygons (stage coords) into a float mask at 2x resolution."""
    img = Image.new("L", (WW, HH), 0)
    d = ImageDraw.Draw(img)
    for poly in polys:
        d.polygon([(float(x) * SS, float(y) * SS) for x, y in poly], fill=255)
    if holes:
        for hole in holes:
            d.polygon([(float(x) * SS, float(y) * SS) for x, y in hole], fill=0)
    arr = np.asarray(img, np.float32) / 255.0
    if blur > 0:
        arr = ndimage.gaussian_filter(arr, blur * SS)
        arr = np.clip((arr - 0.5) * 1.6 + 0.5, 0.0, 1.0)
    return arr


def smooth_mask(mask, sigma=1.0):
    m = ndimage.gaussian_filter(mask, sigma * SS)
    return np.clip((m - 0.5) * 1.5 + 0.5, 0.0, 1.0)


# ---------------------------------------------------------------------------
# Signed-distance silhouettes: smooth unions, rounded corners, soft edges
# ---------------------------------------------------------------------------

def rasterize_bin(polys, holes=None):
    """Hard binary mask at 2x resolution (no blur)."""
    img = Image.new("L", (WW, HH), 0)
    d = ImageDraw.Draw(img)
    for poly in polys:
        d.polygon([(float(x) * SS, float(y) * SS) for x, y in poly], fill=255)
    if holes:
        for hole in holes:
            d.polygon([(float(x) * SS, float(y) * SS) for x, y in hole], fill=0)
    return np.asarray(img, np.float32) / 255.0


def mask_to_sdf(mask):
    """Signed distance field in stage pixels (positive inside) at 2x."""
    m = mask > 0.5
    inside = ndimage.distance_transform_edt(m)
    outside = ndimage.distance_transform_edt(~m)
    return ((inside - outside) / SS).astype(np.float32)


def smax(a, b, k):
    """Smooth union of inside-positive SDFs (fillet radius grows with k)."""
    if k <= 0:
        return np.maximum(a, b)
    h = np.clip(k - np.abs(a - b), 0.0, None) / k
    return np.maximum(a, b) + h * h * (k * 0.25)


def smin(a, b, k):
    """Smooth intersection of inside-positive SDFs."""
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(k - np.abs(a - b), 0.0, None) / k
    return np.minimum(a, b) - h * h * (k * 0.25)


def sdf_to_alpha(d, aa=1.2):
    """Anti-aliased coverage from a signed distance field (stage px)."""
    t = np.clip(d / aa + 0.5, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def round_sdf(d, sigma):
    """Round corners of a silhouette by smoothing its distance field."""
    if sigma <= 0:
        return d
    return ndimage.gaussian_filter(d, sigma * SS)


# ---------------------------------------------------------------------------
# Thin-plate-spline warp
# ---------------------------------------------------------------------------

def tps_mapping(dest_pts, src_pts, smoothing=0.0):
    """Return (mapx, mapy) arrays at 2x resolution mapping dest stage px -> source px."""
    dest = np.asarray(dest_pts, np.float64)
    src = np.asarray(src_pts, np.float64)
    rbf = RBFInterpolator(dest, src, kernel="thin_plate_spline", smoothing=smoothing, degree=1)
    # evaluate on a coarse grid, then bilinearly upsample
    gx = np.linspace(0, W - 1, 121)
    gy = np.linspace(0, H - 1, 151)
    GX, GY = np.meshgrid(gx, gy)
    q = np.column_stack([GX.ravel(), GY.ravel()])
    vals = rbf(q).reshape(len(gy), len(gx), 2)
    mapx = ndimage.zoom(vals[:, :, 0], (HH / len(gy), WW / len(gx)), order=1, grid_mode=True, mode="nearest")
    mapy = ndimage.zoom(vals[:, :, 1], (HH / len(gy), WW / len(gx)), order=1, grid_mode=True, mode="nearest")
    return mapx.astype(np.float32), mapy.astype(np.float32)


def sample_source(src: Source, mapx, mapy, order=3):
    """Sample the colour-padded source at 2x dest resolution (cubic by default)."""
    coords = np.stack([mapy, mapx], axis=0)
    out = np.empty((HH, WW, 3), np.float32)
    for c in range(3):
        out[:, :, c] = ndimage.map_coordinates(src.padded[:, :, c], coords, order=order, mode="nearest")
    return out


# ---------------------------------------------------------------------------
# Shading helpers
# ---------------------------------------------------------------------------

def make_grid():
    xs = (np.arange(WW, dtype=np.float32) + 0.5) / SS
    ys = (np.arange(HH, dtype=np.float32) + 0.5) / SS
    return np.meshgrid(xs, ys)


def strokes_layer(strokes, blur=2.0):
    """Draw soft strokes [(points, width, intensity)] into a float array at 2x."""
    img = Image.new("L", (WW, HH), 0)
    d = ImageDraw.Draw(img)
    for pts, width, inten in strokes:
        if len(pts) < 2:
            continue
        d.line([(x * SS, y * SS) for x, y in pts], fill=int(np.clip(inten, 0, 1) * 255),
               width=max(1, int(round(width * SS))), joint="curve")
    arr = np.asarray(img, np.float32) / 255.0
    if blur > 0:
        arr = ndimage.gaussian_filter(arr, blur * SS)
    return arr


def curve(p0, p1, p2, n=12):
    """Quadratic bezier points."""
    pts = []
    for i in range(n + 1):
        t = i / n
        mt = 1 - t
        pts.append((mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
                    mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1]))
    return pts


def cyl(t, strength=0.16, dark_right=0.05, hl=0.05, hl_pos=-0.35, hl_w=0.4):
    t = np.clip(t, -1.25, 1.25)
    s = 1.0 - strength * t * t - dark_right * np.maximum(0.0, t)
    s = s + hl * np.exp(-((t - hl_pos) / hl_w) ** 2)
    return s


def global_light(x, y):
    xn = (x - 300.0) / 170.0
    yn = (y - 380.0) / 340.0
    return np.clip(1.0 + 0.06 * (-xn) + 0.035 * (-yn), 0.87, 1.09)


def edge_ao(mask, x, y, sigma=5.0, strength=0.22):
    dist = ndimage.distance_transform_edt(mask > 0.5).astype(np.float32) / SS
    edge = np.exp(-dist / sigma)
    rightness = np.clip((x - CX) / 150.0, 0.0, 1.0)
    bottomness = np.clip((y - 320.0) / 360.0, 0.0, 1.0)
    dark = edge * strength * (0.45 + 0.55 * rightness + 0.3 * bottomness)
    leftness = np.clip((CX - x) / 150.0, 0.0, 1.0)
    rim = np.exp(-dist / 2.2) * 0.06 * leftness * (1.0 - 0.5 * bottomness)
    return 1.0 - dark + rim


# ---------------------------------------------------------------------------
# Garment parameters
# ---------------------------------------------------------------------------

def top_params(meta: ItemMeta) -> dict:
    sub, fit, cat = meta.subcategory, meta.fit, meta.category
    p = dict(
        kind="top", ease_sh=6.0, ease_chest=7.0, drape=0.4, flare=0.8,
        hem_y=320.0, hem_bow=2.5,
        sl_start=142.0, sl_end=409.0, sl_hw_top=22.0, sl_hw_mid=18.5, sl_hw_cuff=15.0,
        cuff_angle=5.0, sl_cap=16.0, sleeve="long",
        neck="crew", neck_half=22.0, neck_y=106.0, neck_dip=15.0,
        hood=None, quilt=False, layer=False, tie_peek=False,
    )
    if cat == "layer":
        p["layer"] = True
    if sub == "shirt":
        p.update(ease_sh=5.5, ease_chest=6.0, drape=0.15, hem_y=325.0, hem_bow=4.0, flare=0.6,
                 sl_hw_top=21.0, sl_hw_mid=18.0, sl_hw_cuff=16.0, sl_end=408.0, cuff_angle=6.0,
                 neck="collar", neck_half=20.0, neck_y=104.0, neck_dip=17.0)
    elif sub == "tshirt":
        p.update(ease_sh=6.5, ease_chest=7.5, drape=0.45, hem_y=325.0, hem_bow=2.5, flare=0.8,
                 sleeve="short", sl_end=242.0, sl_hw_top=20.5, sl_hw_mid=21.0, sl_hw_cuff=21.5,
                 cuff_angle=5.0, sl_cap=18.0,
                 neck="crew", neck_half=23.0, neck_y=106.0, neck_dip=16.0)
        if fit in ("relaxed", "boxy"):
            p.update(ease_sh=7.5, ease_chest=10.0, drape=0.65, hem_y=329.0, flare=1.2,
                     sl_hw_top=22.5, sl_hw_mid=23.0, sl_hw_cuff=23.5, sl_end=246.0,
                     neck_half=25.0, neck_dip=17.0)
        if meta.neckline == "henley":
            p.update(neck="henley", neck_dip=13.0)
    elif sub == "longsleeve":
        p.update(ease_sh=6.0, ease_chest=7.0, drape=0.4, hem_y=325.0, hem_bow=2.5,
                 sl_hw_top=21.5, sl_hw_mid=18.5, sl_hw_cuff=15.0, sl_end=408.0, cuff_angle=5.0,
                 neck="crew", neck_half=22.0, neck_y=106.0, neck_dip=15.0)
        if meta.neckline == "henley":
            p.update(neck="henley", neck_dip=13.0)
    elif sub == "sweatshirt":
        p.update(ease_sh=7.0, ease_chest=8.5, drape=0.5, hem_y=332.0, hem_bow=2.5, flare=0.8,
                 sl_hw_top=23.0, sl_hw_mid=20.0, sl_hw_cuff=14.5, sl_end=410.0, cuff_angle=4.0,
                 neck="crew", neck_half=23.0, neck_y=106.0, neck_dip=15.0)
        if fit in ("relaxed", "boxy"):
            p.update(ease_sh=7.5, ease_chest=10.5, drape=0.65, hem_y=336.0, flare=1.0,
                     sl_hw_top=25.0, sl_hw_mid=21.5, sl_hw_cuff=15.0, neck_half=24.0)
        if cat == "layer":
            p.update(ease_sh=7.5, ease_chest=10.5, drape=0.6, hem_y=344.0, hem_bow=2.0, flare=1.0,
                     sl_hw_top=24.0, sl_hw_mid=21.0, sl_hw_cuff=15.0, sl_end=412.0,
                     neck="crew", neck_half=23.0, neck_y=106.0, neck_dip=16.0)
    elif sub == "jumper":
        p.update(ease_sh=6.5, ease_chest=7.5, drape=0.35, hem_y=328.0, hem_bow=2.5, flare=0.6,
                 sl_hw_top=22.0, sl_hw_mid=19.0, sl_hw_cuff=14.5, sl_end=410.0, cuff_angle=4.0,
                 neck="crew", neck_half=22.0, neck_y=106.0, neck_dip=14.0)
        if meta.neckline == "quarter-zip":
            p.update(neck="zip", neck_half=21.0, neck_y=104.0, neck_dip=24.0)
    elif sub == "polo":
        p.update(ease_sh=7.0, ease_chest=8.5, drape=0.5, hem_y=328.0, hem_bow=2.5, flare=0.8,
                 sl_hw_top=23.0, sl_hw_mid=20.0, sl_hw_cuff=15.0, sl_end=410.0, cuff_angle=4.0,
                 neck="polo", neck_half=21.0, neck_y=105.0, neck_dip=20.0)
    elif sub == "hoodie":
        p.update(ease_sh=8.0, ease_chest=11.0, drape=0.6, hem_y=346.0, hem_bow=2.0, flare=0.8,
                 sl_hw_top=25.0, sl_hw_mid=22.0, sl_hw_cuff=16.0, sl_end=414.0, cuff_angle=4.0,
                 neck="v", neck_half=24.0, neck_y=106.0, neck_dip=54.0,
                 hood=dict(rx=45.0, top=84.0, cy=112.0, hole_rx=24.0, hole_top=92.0, bottom=140.0, hole_bottom=164.0))
    elif sub == "jacket":
        p.update(ease_sh=7.5, ease_chest=10.5, drape=0.55, hem_y=344.0, hem_bow=2.0, flare=0.8,
                 sl_hw_top=24.0, sl_hw_mid=21.0, sl_hw_cuff=17.0, sl_end=412.0, cuff_angle=5.0,
                 neck="collar", neck_half=22.0, neck_y=104.0, neck_dip=44.0)
        if meta.neckline == "hood":
            p.update(neck="v", neck_half=24.0, neck_y=106.0, neck_dip=52.0,
                     hood=dict(rx=45.0, top=84.0, cy=112.0, hole_rx=24.0, hole_top=92.0, bottom=140.0, hole_bottom=162.0))
    elif sub == "puffer":
        p.update(ease_sh=9.0, ease_chest=15.0, drape=0.6, hem_y=354.0, hem_bow=2.0, flare=0.6,
                 sl_hw_top=28.0, sl_hw_mid=26.0, sl_hw_cuff=21.0, sl_end=416.0, cuff_angle=4.0,
                 neck="v", neck_half=25.0, neck_y=106.0, neck_dip=56.0, quilt=True,
                 hood=dict(rx=50.0, top=82.0, cy=112.0, hole_rx=26.0, hole_top=92.0, bottom=142.0, hole_bottom=166.0))
    elif sub == "trackjacket":
        p.update(ease_sh=7.5, ease_chest=9.5, drape=0.5, hem_y=342.0, hem_bow=2.0, flare=0.8,
                 sl_hw_top=23.0, sl_hw_mid=20.0, sl_hw_cuff=15.0, sl_end=412.0, cuff_angle=4.0,
                 neck="stand", neck_half=21.0, neck_y=103.0, neck_dip=16.0)
    return p


def bottom_params(meta: ItemMeta) -> dict:
    sub, fit = meta.subcategory, meta.fit
    p = dict(kind="bottom", shorts=False, waist_y=304.0, hem_y=704.0, crotch_y=472.0,
             ease_waist=7.0, ease_hip=6.0, ease_leg=5.0, flare=0.0, taper=0.0, waist_bow=2.0,
             cuff_hw=None, crease=False, jogger_cuff=False)
    if sub == "shorts":
        p.update(shorts=True, waist_y=304.0, hem_y=506.0, crotch_y=470.0,
                 ease_waist=7.0, ease_hip=7.0, ease_leg=8.0, flare=3.0, taper=0.0, gap_flare=8.0)
        if fit == "regular":
            p.update(ease_leg=7.0, flare=2.0, gap_flare=7.0)
    elif sub == "joggers":
        p.update(waist_y=304.0, hem_y=700.0, ease_waist=8.0, ease_hip=8.0, ease_leg=7.0,
                 taper=4.0, jogger_cuff=True, cuff_hw=21.0)
        if fit == "wide":
            p.update(ease_leg=9.0, taper=0.0, cuff_hw=24.0, flare=1.0)
        elif fit == "relaxed":
            p.update(ease_leg=8.0, taper=2.0, cuff_hw=22.0)
    elif sub == "jeans":
        p.update(waist_y=304.0, hem_y=704.0, ease_waist=6.5, ease_hip=6.0, ease_leg=5.0)
        if fit == "straight":
            p.update(ease_leg=5.0, taper=0.0)
        elif fit == "relaxed":
            p.update(ease_leg=7.0, taper=-1.0)
        elif fit == "baggy":
            p.update(ease_leg=9.0, taper=-3.0, flare=2.0)
    elif sub == "trousers":
        p.update(waist_y=304.0, hem_y=704.0, ease_waist=6.5, ease_hip=6.0, ease_leg=5.0, crease=True)
        if fit == "tailored":
            p.update(ease_leg=4.0, taper=1.0)
        elif fit == "straight":
            p.update(ease_leg=5.0, taper=0.0)
        elif fit == "wide":
            p.update(ease_leg=7.0, taper=-4.0, flare=2.0)
    return p


def tie_params(meta: ItemMeta) -> dict:
    return dict(kind="tie", knot_y=111.0, tip_y=270.0, knot_w=21.0, blade_w=27.0, sway=2.5, knot_h=20.0)


# ---------------------------------------------------------------------------
# Worn garment variants: rolled sleeves, tucked hem, open zip/button front
# ---------------------------------------------------------------------------

VARIANT_ORDER = ("rolled", "tucked", "open")

# Sleeve end (stage y) when the sleeve is rolled to the elbow / forearm.
ROLLED_SL_END = {
    "shirt": 312.0,
    "longsleeve": 310.0,
    "sweatshirt": 314.0,
    "jumper": 310.0,
    "polo": 312.0,
    "hoodie": 316.0,
    "jacket": 314.0,
    "puffer": 318.0,
    "trackjacket": 314.0,
}

# Tucked hem (stage y) and (ease_chest, drape) so the hem sits at the waistband.
TUCKED_HEM = {
    "shirt": 308.0,
    "longsleeve": 308.0,
    "tshirt": 310.0,
    "sweatshirt": 310.0,
    "jumper": 308.0,
    "polo": 308.0,
}

TUCKED_EASE = {
    "shirt": (5.0, 0.05),
    "longsleeve": (5.5, 0.12),
    "tshirt": (6.0, 0.20),
    "sweatshirt": (6.5, 0.25),
    "jumper": (5.5, 0.10),
    "polo": (6.0, 0.15),
}

# Open-front specs: style ("zip" / "button"), hem half-width, optional fixed
# bottom y (quarter-zip 47 stops at the chest) and opening mode ("wedge" widens
# toward the hem, "v" is widest at the collar and narrows to the zip stop).
OPEN_SPECS = {
    "07": dict(style="zip", hw=42.0, bottom=None, mode="wedge"),
    "08": dict(style="zip", hw=40.0, bottom=None, mode="wedge"),
    "09": dict(style="zip", hw=40.0, bottom=None, mode="wedge"),
    "18": dict(style="zip", hw=46.0, bottom=None, mode="wedge"),
}


def variant_features(meta: ItemMeta) -> list[str]:
    """Styling features that apply to an item, in canonical order."""
    feats: list[str] = []
    if meta.category in ("top", "layer") and meta.subcategory != "tshirt":
        feats.append("rolled")
    if meta.category == "top" and meta.subcategory in TUCKED_HEM:
        feats.append("tucked")
    if meta.id in OPEN_SPECS:
        feats.append("open")
    return feats


def variants_for(meta: ItemMeta) -> list[str]:
    """All non-empty feature combinations for an item, deterministic order."""
    feats = variant_features(meta)
    out: list[str] = []
    for mask in range(1, 1 << len(feats)):
        out.append("+".join(f for i, f in enumerate(feats) if mask & (1 << i)))
    preferred = ("open", "rolled", "tucked") if (meta.category == "layer" and "open" in feats) else VARIANT_ORDER
    rank = {f: i for i, f in enumerate(preferred)}
    out.sort(key=lambda v: (len(v.split("+")), [rank[f] for f in v.split("+")]))
    return out


def apply_variant(p: dict, meta: ItemMeta, variant: str) -> dict:
    """Return a copy of the garment params with variant features applied."""
    feats = set(f for f in variant.split("+") if f)
    if not feats:
        return p
    p = dict(p)
    if "rolled" in feats:
        p["rolled"] = True
        sl_end = ROLLED_SL_END.get(meta.subcategory, 312.0)
        if meta.category == "layer" and meta.subcategory == "sweatshirt":
            sl_end = 316.0
        p["sl_end"] = sl_end
        p["sl_hw_cuff"] = p["sl_hw_cuff"] + 1.5
        p["cuff_angle"] = min(p.get("cuff_angle", 4.0), 4.0)
    if "tucked" in feats:
        p["tucked"] = True
        p["hem_y"] = TUCKED_HEM.get(meta.subcategory, 308.0)
        p["hem_bow"] = 1.0 if meta.subcategory in ("shirt", "jumper", "polo", "longsleeve") else 1.5
        ease_chest, drape = TUCKED_EASE.get(meta.subcategory, (6.0, 0.15))
        p["ease_chest"] = ease_chest
        p["drape"] = drape
        p["ease_sh"] = max(4.5, p["ease_sh"] - 1.0)
        p["flare"] = 0.2
    if "open" in feats:
        spec = OPEN_SPECS[meta.id]
        p["open"] = True
        p["open_style"] = spec["style"]
        p["open_mode"] = spec["mode"]
        p["open_hw"] = spec["hw"]
        p["open_top_y"] = p["neck_y"] if spec["mode"] == "v" else p["neck_y"] + p["neck_dip"]
        p["open_bottom_y"] = spec["bottom"] if spec["bottom"] is not None else p["hem_y"] + 6.0
        p["open_power"] = 0.72
    return p


def opening_hw_at(p: dict, y: float) -> float:
    """Half-width of the open-front cut at row y."""
    top_y = p["open_top_y"]
    bottom_y = p["open_bottom_y"]
    hw = p["open_hw"]
    power = p.get("open_power", 0.72)
    t = float(np.clip((y - top_y) / max(1.0, bottom_y - top_y), 0.0, 1.0))
    if p.get("open_mode", "wedge") == "v":
        return hw * ((1.0 - t) ** power)
    return 1.5 + (hw - 1.5) * (t ** power)


def opening_polygon(p: dict):
    """Transparent center opening polygon for an open zip/button garment."""
    mode = p.get("open_mode", "wedge")
    top_y = p["open_top_y"]
    bottom_y = p["open_bottom_y"]
    hw = p["open_hw"]
    n = 24
    if mode == "v":
        # quarter-zip: widest at the collar, narrowing to the zip stop
        left = [(CX - hw, top_y - 6.0)]
        right = [(CX + hw, top_y - 6.0)]
        for i in range(n + 1):
            t = i / n
            y = top_y + (bottom_y - top_y) * t
            w = opening_hw_at(p, y)
            left.append((CX - w, y))
            right.append((CX + w, y))
        return left + list(reversed(right))
    # full-length wedge: narrow at the neckline, widening toward the hem
    left = [(CX - 1.5, top_y - 5.0)]
    right = [(CX + 1.5, top_y - 5.0)]
    for i in range(n + 1):
        t = i / n
        y = top_y + (bottom_y - top_y) * t
        w = opening_hw_at(p, y)
        left.append((CX - w, y))
        right.append((CX + w, y))
    return left + [(CX + hw, bottom_y + 8.0), (CX - hw, bottom_y + 8.0)] + list(reversed(right))


# ---------------------------------------------------------------------------
# Source control points
# ---------------------------------------------------------------------------

def detect_top_landmarks(src: Source, meta: ItemMeta):
    """Detect flat-lay landmarks for a top/layer."""
    w, h = src.w, src.h
    v_sh = 0.08
    for i in range(2, h):
        if src.width[i] >= 0.5 * w:
            v_sh = i / (h - 1)
            break
    # hem: bottommost opaque row in the central band
    cb = src.mask[:, int(src.cx - 0.12 * w): int(src.cx + 0.12 * w) + 1]
    rows = np.where(cb.any(axis=1))[0]
    y_hem = int(rows.max()) if len(rows) else src.y1
    v_hem = (y_hem - src.y0) / (h - 1)
    # leftmost pixel rows (sleeve end)
    lx = np.where(src.mask[:, src.x0: src.x0 + 4].any(axis=1))[0]
    y_left = float(lx.mean()) if len(lx) else src.Y(0.8)
    v_left = (y_left - src.y0) / (h - 1)
    # try to find a row with 3 runs (left cuff, body, right cuff)
    body_l = body_r = None
    cuff_l = cuff_r = None
    for v in (0.90, 0.92, 0.88, 0.94, 0.86, 0.84, 0.80, 0.95):
        rr = src.runs_at(v)
        if len(rr) == 3 and rr[0][1] < src.cx < rr[1][0] and rr[1][0] <= src.cx <= rr[1][1]:
            body_l, body_r = rr[1]
            cuff_l, cuff_r = rr[0], rr[2]
            break
    if body_l is None:
        # fall back: body run at the bottom rows
        for v in (0.97, 0.95, 0.93, 0.90, 0.85, 0.75):
            rr = src.runs_at(v)
            mid = [r for r in rr if r[0] <= src.cx <= r[1]]
            if mid:
                body_l, body_r = mid[0]
                break
    if body_l is None:
        body_l, body_r = src.cx - 0.31 * w, src.cx + 0.31 * w
    return dict(v_sh=v_sh, v_hem=v_hem, v_left=v_left, y_hem=y_hem, body_l=float(body_l),
                body_r=float(body_r), cuff_l=cuff_l, cuff_r=cuff_r)


def top_control_points(src: Source, meta: ItemMeta, p: dict):
    """Return (dest_pts, src_pts) for a top/layer."""
    lm = detect_top_landmarks(src, meta)
    w, h = src.w, src.h
    cx = src.cx
    v_sh, v_hem, v_left = lm["v_sh"], lm["v_hem"], lm["v_left"]
    y_left = src.Y(v_left)
    hooded = p["hood"] is not None
    # source body vertical range
    v_top = v_sh if hooded else 0.0
    v_body = max(0.05, v_hem - v_top)
    # body edges in source
    bl, br = lm["body_l"], lm["body_r"]
    # refine body edges: use the detected body run, but clamp to sensible fractions
    bl = float(np.clip(bl, cx - 0.38 * w, cx - 0.25 * w))
    br = float(np.clip(br, cx + 0.25 * w, cx + 0.38 * w))
    # source shoulder extents
    i_sh = src.row(v_sh)
    sh_l = float(src.left[i_sh]) if not np.isnan(src.left[i_sh]) else cx - 0.26 * w
    sh_r = float(src.right[i_sh]) if not np.isnan(src.right[i_sh]) else cx + 0.26 * w

    # dest geometry
    hem_y = p["hem_y"]
    ease = p["ease_chest"]
    drape = p["drape"]
    flare = p.get("flare", 0.0)
    nh, ny, dip = p["neck_half"], p["neck_y"], p["neck_dip"]

    def dside(y):
        return torso_side_x(y, ease, drape, flare, hem_y)

    y_arm = 206.0
    y_side = 270.0
    y_belly = 272.0
    y_chest = 186.0
    x_hem_l = dside(hem_y)
    x_side_l = dside(y_side)
    x_arm_l = dside(y_arm) - 1.0

    # source vertical positions for body landmarks
    def vy(frac):
        return src.Y(v_top + frac * v_body)

    dest = []
    srcp = []

    def add(d, s):
        dest.append((float(d[0]), float(d[1])))
        srcp.append((float(s[0]), float(s[1])))

    # --- body ---
    add((CX, ny + 1.0), (cx, src.Y(v_top + 0.004)))
    add((CX - nh, ny + 1.0), (cx - 0.085 * w, src.Y(v_top + 0.022)))
    add((CX + nh, ny + 1.0), (cx + 0.085 * w, src.Y(v_top + 0.022)))
    add((CX - 76.0, 139.0), (sh_l, src.Y(v_sh)))
    add((CX + 76.0, 139.0), (sh_r, src.Y(v_sh)))
    add((CX, y_chest), (cx, vy(0.22)))
    add((x_arm_l, y_arm), (bl + 0.055 * w, vy(0.34)))
    add((mirror(x_arm_l), y_arm), (br - 0.055 * w, vy(0.34)))
    add((x_side_l, y_side), (bl, vy(0.62)))
    add((mirror(x_side_l), y_side), (br, vy(0.62)))
    add((CX, y_belly), (cx, vy(0.62)))
    add((x_hem_l, hem_y), (bl, src.Y(v_hem)))
    add((mirror(x_hem_l), hem_y), (br, src.Y(v_hem)))
    add((CX, hem_y + p.get("hem_bow", 2.5)), (cx, src.Y(v_hem)))

    # --- sleeves ---
    y_end = p["sl_end"]
    if p["sleeve"] == "short":
        # armpit row: last row where the width exceeds body width noticeably
        body_w = br - bl
        v_arm = v_sh + 0.25
        for i in range(src.row(v_sh), src.row(v_hem)):
            if src.width[i] > body_w + 0.07 * w:
                v_arm = i / (h - 1)
        y_arm_s = src.Y(v_arm)
        x_arm_s = src.L(v_arm)
        # sleeve outer top (leftmost point)
        for side, sgn in (("L", -1.0), ("R", 1.0)):
            def sx(x):
                return x if side == "L" else mirror(x)
            # shoulder
            add((sx(CX - 74.0), 140.0), (sh_l if side == "L" else sh_r, src.Y(v_sh)))
            # sleeve outer top
            add((sx(arm_c(172.0, "L") - (p["sl_hw_top"] + 1.0)), 172.0),
                (src.x0 + 0.008 * w if side == "L" else src.x1 - 0.008 * w, y_left))
            # sleeve outer bottom
            add((sx(arm_c(y_end, "L") - p["sl_hw_cuff"]), y_end),
                (x_arm_s if side == "L" else mirror(x_arm_s), y_arm_s))
            # sleeve inner bottom
            add((sx(arm_c(y_end + 2.0, "L") + p["sl_hw_cuff"]), y_end + 2.0),
                ((bl + 0.012 * w) if side == "L" else (br - 0.012 * w), y_arm_s - 0.035 * h))
            # armpit
            add((sx(x_arm_l), y_arm), ((bl + 0.02 * w) if side == "L" else (br - 0.02 * w), y_arm_s))
    else:
        # long sleeve: sample the outer edge of the flat-lay sleeve from the mask
        cuff_l = lm["cuff_l"]
        cuff_r = lm["cuff_r"]
        v_cuff_out = v_left
        for side, sgn in (("L", -1.0), ("R", 1.0)):
            def sx(x):
                return x if side == "L" else mirror(x)
            # shoulder
            add((sx(CX - 74.0), 140.0), (sh_l if side == "L" else sh_r, src.Y(v_sh)))
            # outer edge samples between shoulder and cuff
            for k in (0.22, 0.45, 0.68, 0.88):
                vv = v_sh + k * (v_cuff_out - v_sh)
                yy = src.Y(vv)
                xx = src.L(vv) if side == "L" else src.R(vv)
                yd = 140.0 + k * (y_end - 140.0)
                hw = p["sl_hw_top"] + (p["sl_hw_mid"] - p["sl_hw_top"]) * min(1.0, k / 0.45)
                if k > 0.45:
                    hw = p["sl_hw_mid"] + (p["sl_hw_cuff"] - p["sl_hw_mid"]) * ((k - 0.45) / 0.55)
                add((sx(arm_c(yd, "L") - hw), yd), (xx, yy))
            # cuff outer corner
            cuff_x = (cuff_l[0] if side == "L" else cuff_r[1]) if (cuff_l if side == "L" else cuff_r) else (
                src.x0 if side == "L" else src.x1)
            cuff_in_x = (cuff_l[1] if side == "L" else cuff_r[0]) if (cuff_l if side == "L" else cuff_r) else (
                src.x0 + 0.11 * w if side == "L" else src.x1 - 0.11 * w)
            add((sx(arm_c(y_end, "L") - p["sl_hw_cuff"]), y_end), (cuff_x, src.Y(v_cuff_out)))
            # cuff inner corner
            add((sx(arm_c(y_end + p["cuff_angle"], "L") + p["sl_hw_cuff"]), y_end + p["cuff_angle"]),
                (cuff_in_x, src.Y(min(0.99, v_cuff_out + 0.035))))
            # inner sleeve mid
            v_mid = v_sh + 0.55 * (v_cuff_out - v_sh)
            yd_mid = 140.0 + 0.55 * (y_end - 140.0)
            hw_mid = p["sl_hw_top"] + (p["sl_hw_mid"] - p["sl_hw_top"]) * min(1.0, 0.55 / 0.45)
            s_in_x = (bl + 0.02 * w) if side == "L" else (br - 0.02 * w)
            s_in_x = s_in_x + (cuff_in_x - s_in_x) * 0.55
            add((sx(arm_c(yd_mid, "L") + hw_mid), yd_mid), (s_in_x, src.Y(v_mid)))
            # armpit
            add((sx(x_arm_l), y_arm), ((bl + 0.055 * w) if side == "L" else (br - 0.055 * w), vy(0.34)))
    return dest, srcp


def bottom_control_points(src: Source, meta: ItemMeta, p: dict):
    """Return (dest_pts, src_pts) for a bottom."""
    w, h = src.w, src.h
    cx = src.cx
    v_hem = 1.0
    # waistband corners
    wl = src.L(0.03)
    wr = src.R(0.03)
    # crotch: first row (below 15%) with two runs straddling cx
    v_crotch = 0.55
    crotch_l = crotch_r = None
    for i in range(int(0.12 * h), h):
        y = src.y0 + i
        xs = np.where(src.mask[y])[0]
        if len(xs) == 0:
            continue
        # find gap around cx
        left_xs = xs[xs < cx]
        right_xs = xs[xs > cx]
        if len(left_xs) and len(right_xs):
            gap_l, gap_r = left_xs.max(), right_xs.min()
            if gap_r - gap_l > 6:
                v_crotch = i / (h - 1)
                crotch_l, crotch_r = float(gap_l), float(gap_r)
                break
    if crotch_l is None:
        crotch_l, crotch_r = cx - 6, cx + 6
    # leg hems at the bottom
    rr = src.runs_at(0.985)
    if len(rr) >= 2:
        leg_l = rr[0]
        leg_r = rr[-1]
    else:
        leg_l = (src.x0, cx - 0.02 * w)
        leg_r = (cx + 0.02 * w, src.x1)
    # knee row (between crotch and hem)
    v_knee = v_crotch + 0.48 * (1.0 - v_crotch)
    rr_k = src.runs_at(v_knee)
    if len(rr_k) >= 2:
        knee_l = rr_k[0]
        knee_r = rr_k[-1]
    else:
        knee_l = (leg_l[0], cx - 0.02 * w)
        knee_r = (cx + 0.02 * w, leg_r[1])

    hem_y = p["hem_y"]
    waist_y = p["waist_y"]
    crotch_y = p["crotch_y"]
    ease_w, ease_h, ease_l = p["ease_waist"], p["ease_hip"], p["ease_leg"]
    flare = p.get("flare", 0.0)
    taper = p.get("taper", 0.0)

    def dside(y):
        if y <= 472:
            base = float(torso_l(y))
            t = np.clip((y - waist_y) / (410.0 - waist_y), 0.0, 1.0)
            e = ease_w + (ease_h - ease_w) * t
            return base - e
        base = float(leg_out_l(y))
        t = np.clip((y - crotch_y) / max(1.0, hem_y - crotch_y), 0.0, 1.0)
        return base - ease_l - flare * t + taper * t

    def dleg_in(y):
        base = float(leg_in_l(y))
        t = np.clip((y - crotch_y) / max(1.0, hem_y - crotch_y), 0.0, 1.0)
        return base + ease_l * 0.55 - taper * 0.9 * t

    dest, srcp = [], []

    def add(d, s):
        dest.append((float(d[0]), float(d[1])))
        srcp.append((float(s[0]), float(s[1])))

    # waistband
    add((CX - 56.0 - ease_w, waist_y + 2.0), (wl, src.Y(0.03)))
    add((CX + 56.0 + ease_w, waist_y + 2.0), (wr, src.Y(0.03)))
    add((CX, waist_y + 2.0), (cx, src.Y(0.03)))
    # hips
    y_hip = 410.0
    add((dside(y_hip), y_hip), (src.L(0.32), src.Y(0.32)))
    add((mirror(dside(y_hip)), y_hip), (src.R(0.32), src.Y(0.32)))
    add((CX, y_hip), (cx, src.Y(0.32)))
    # crotch
    add((CX - 1.0, crotch_y), (crotch_l, src.Y(v_crotch)))
    add((CX + 1.0, crotch_y), (crotch_r, src.Y(v_crotch)))
    # mid-thigh outer
    y_th = crotch_y + 0.35 * (hem_y - crotch_y)
    v_th = v_crotch + 0.35 * (1.0 - v_crotch)
    add((dside(y_th), y_th), (src.L(v_th), src.Y(v_th)))
    add((mirror(dside(y_th)), y_th), (src.R(v_th), src.Y(v_th)))
    # knee
    y_kn = crotch_y + 0.48 * (hem_y - crotch_y)
    add((dside(y_kn), y_kn), (knee_l[0], src.Y(v_knee)))
    add((dleg_in(y_kn), y_kn), (knee_l[1], src.Y(v_knee)))
    add((mirror(dleg_in(y_kn)), y_kn), (knee_r[0], src.Y(v_knee)))
    add((mirror(dside(y_kn)), y_kn), (knee_r[1], src.Y(v_knee)))
    # hem
    add((dside(hem_y), hem_y), (leg_l[0], src.Y(0.985)))
    add((dleg_in(hem_y), hem_y), (leg_l[1], src.Y(0.985)))
    add((mirror(dleg_in(hem_y)), hem_y), (leg_r[0], src.Y(0.985)))
    add((mirror(dside(hem_y)), hem_y), (leg_r[1], src.Y(0.985)))
    # inner thigh mid
    y_it = crotch_y + 0.25 * (hem_y - crotch_y)
    v_it = v_crotch + 0.25 * (1.0 - v_crotch)
    add((dleg_in(y_it), y_it), (crotch_l + 2.0, src.Y(v_it)))
    add((mirror(dleg_in(y_it)), y_it), (crotch_r - 2.0, src.Y(v_it)))
    return dest, srcp


def tie_control_points(src: Source, meta: ItemMeta, p: dict):
    """Return (dest_pts, src_pts) for a tie."""
    w, h = src.w, src.h
    cx = src.cx
    dest, srcp = [], []

    def add(d, s):
        dest.append((float(d[0]), float(d[1])))
        srcp.append((float(s[0]), float(s[1])))

    # source centreline x at v
    def scx(v):
        return (src.L(v) + src.R(v)) / 2.0

    # knot top / bottom, blade mid, tip
    add((CX, p["knot_y"]), (scx(0.01), src.Y(0.01)))
    add((CX - p["knot_w"] / 2.0, p["knot_y"] + 1.0), (src.L(0.01), src.Y(0.01)))
    add((CX + p["knot_w"] / 2.0, p["knot_y"] + 1.0), (src.R(0.01), src.Y(0.01)))
    add((CX, p["knot_y"] + p["knot_h"]), (scx(0.075), src.Y(0.075)))
    add((CX - p["knot_w"] * 0.36, p["knot_y"] + p["knot_h"]), (src.L(0.075), src.Y(0.075)))
    add((CX + p["knot_w"] * 0.36, p["knot_y"] + p["knot_h"]), (src.R(0.075), src.Y(0.075)))
    # blade samples
    for t in (0.25, 0.45, 0.65, 0.85):
        v = 0.08 + t * 0.90
        y = (p["knot_y"] + p["knot_h"]) + t * (p["tip_y"] - p["knot_y"] - p["knot_h"])
        c = CX + p["sway"] * math.sin(t * math.pi * 0.9) * (1 - 0.3 * t)
        if t < 0.42:
            hw = p["knot_w"] * 0.36 + (p["blade_w"] / 2.0 - p["knot_w"] * 0.36) * (t / 0.42) ** 0.8
        else:
            hw = (p["blade_w"] / 2.0) * (1 - (t - 0.42) / 0.58) ** 0.85
        add((c, y), (scx(v), src.Y(v)))
        add((c - hw, y), (src.L(v), src.Y(v)))
        add((c + hw, y), (src.R(v), src.Y(v)))
    # tip
    add((CX + p["sway"] * 0.7, p["tip_y"]), (scx(0.995), src.Y(0.995)))
    return dest, srcp


# ---------------------------------------------------------------------------
# Shading per garment kind
# ---------------------------------------------------------------------------

def shade_top(meta: ItemMeta, p: dict, x, y, masks, geom, lum=0.5):
    shade = global_light(x, y).copy()
    torso_m = masks["torso"]
    sl_l = masks["sleeve_l"]
    sl_r = masks["sleeve_r"]
    hood_m = masks.get("hood")
    all_m = masks["all"]
    hem_y = p["hem_y"]
    ease = p["ease_chest"]
    drape = p["drape"]
    flare = p.get("flare", 0.0)

    # torso cylinder
    xs_l = np.array([torso_side_x(float(yy), ease, drape, flare, hem_y) for yy in range(H)], np.float32)
    hw_t = (CX - xs_l)
    hw_t_y = np.interp(y[:, 0], np.arange(H), hw_t).astype(np.float32)[:, None]
    t_torso = (x - CX) / np.maximum(hw_t_y, 1.0)
    s_torso = cyl(t_torso, strength=0.12 + 0.12 * lum, dark_right=0.04 + 0.035 * lum,
                  hl=0.055 * (1.0 - 0.5 * lum), hl_pos=-0.35, hl_w=0.42)
    # vertical torso modulation: slightly darker at the waist, lighter at chest
    chest_hl = 0.03 * np.exp(-((y - 195.0) / 55.0) ** 2)
    waist_sh = -0.03 * np.exp(-((y - 312.0) / 26.0) ** 2)
    s_torso = s_torso + chest_hl + waist_sh

    # sleeves cylinder (follows the actual sleeve edges, not the bare arm)
    s_sl_l = np.ones_like(shade)
    s_sl_r = np.ones_like(shade)
    for side, out in (("L", s_sl_l), ("R", s_sl_r)):
        edges = [sleeve_edges(p, side, float(yy)) for yy in range(H)]
        c_arr = np.array([(e[0] + e[1]) / 2.0 for e in edges], np.float32)
        hw_arr = np.array([max(1.0, abs(e[1] - e[0]) / 2.0) for e in edges], np.float32)
        c_y = np.interp(y[:, 0], np.arange(H), c_arr).astype(np.float32)[:, None]
        hw_y = np.interp(y[:, 0], np.arange(H), hw_arr).astype(np.float32)[:, None]
        t_sl = (x - c_y) / np.maximum(hw_y, 1.0)
        out[:] = cyl(t_sl, strength=0.16 + 0.12 * lum, dark_right=0.05 + 0.03 * lum,
                     hl=0.06 * (1.0 - 0.5 * lum), hl_pos=-0.3, hl_w=0.42)

    # hood radial shading
    s_hood = None
    if hood_m is not None:
        h = p["hood"]
        cy = h.get("cy", 112.0)
        dx = (x - CX) / h.get("rx", 44.0)
        dy = (y - cy) / 26.0
        r = np.sqrt(dx * dx + dy * dy)
        s_hood = 1.0 + 0.07 * np.exp(-((r - 0.75) / 0.35) ** 2) - 0.16 * np.clip(r, 0, 1.4) ** 2 - 0.05 * np.clip(dx, 0, 1)

    # blend the part shading with smooth weights so the sleeve/torso join has no seam
    w_sum = torso_m + sl_l + sl_r
    s_comb = torso_m * s_torso + sl_l * s_sl_l + sl_r * s_sl_r
    if hood_m is not None and s_hood is not None:
        w_sum = w_sum + hood_m
        s_comb = s_comb + hood_m * s_hood
    s_comb = s_comb / np.maximum(w_sum, 1e-4)
    shade *= 1.0 + all_m * (s_comb - 1.0)

    # edge AO
    shade *= edge_ao(all_m, x, y, sigma=5.0, strength=0.18)

    # ---- folds ----
    dark_strokes = []
    light_strokes = []
    # armpit tension folds
    for sgn in (-1.0, 1.0):
        ax = CX + sgn * (CX - torso_side_x(212.0, ease, drape, flare, hem_y) - 2.0)
        dark_strokes.append((curve((ax, 214.0), (CX + sgn * 44.0, 232.0), (CX + sgn * 14.0, 244.0)), 2.6, 0.075))
        light_strokes.append((curve((ax, 209.0), (CX + sgn * 44.0, 227.0), (CX + sgn * 14.0, 239.0)), 2.4, 0.04))
    # waist / hem horizontal folds
    n_folds = 3 if not p["layer"] else 2
    for k in range(n_folds):
        yf = hem_y - 12.0 - k * 15.0
        xl = torso_side_x(yf, ease, drape, flare, hem_y) + 5.0
        xr = mirror(xl)
        bow = 3.0 + k * 1.2
        pts = curve((xl, yf), (CX, yf + bow * 2.0), (xr, yf))
        dark_strokes.append((pts, 3.0, 0.065 + 0.012 * k))
        light_strokes.append((curve((xl + 4, yf - 5.0), (CX, yf + bow * 2.0 - 5.0), (xr - 4, yf - 5.0)), 3.0, 0.035))
    # vertical drape folds
    drape_k = 0.7 + 0.6 * drape
    for xo, amp in ((-40.0, 0.045), (-15.0, 0.035), (17.0, 0.035), (41.0, 0.045)):
        y0 = 228.0
        y1 = hem_y - 8.0
        pts = []
        for i in range(13):
            t = i / 12.0
            yy = y0 + (y1 - y0) * t
            xx = CX + xo + 2.2 * math.sin(t * math.pi * 2.0 + xo * 0.1)
            pts.append((xx, yy))
        dark_strokes.append((pts, 4.0, amp * drape_k))
        light_strokes.append(([(px - 4.5, py) for px, py in pts], 3.6, amp * 0.62 * drape_k))
    # side waist creases
    for sgn in (-1.0, 1.0):
        xs0 = CX + sgn * (CX - torso_side_x(286.0, ease, drape, flare, hem_y) - 4.0)
        dark_strokes.append((curve((xs0, 284.0), (xs0 - sgn * 12.0, 300.0), (xs0 - sgn * 20.0, 312.0)), 2.4, 0.06))
    # sleeve folds (elbow + forearm)
    if p["sleeve"] == "long":
        y_end = p["sl_end"]
        rolled = p.get("rolled", False)
        for side in ("L", "R"):
            for yf, amp in ((292.0, 0.085), (304.0, 0.10), (316.0, 0.075), (372.0, 0.06), (384.0, 0.07)):
                if yf > y_end - (34 if rolled else 12):
                    continue
                c = arm_c(yf, side)
                hw = arm_hw(yf) + 4.0
                pts = curve((c - hw, yf + 3.0), (c, yf - 2.0), (c + hw, yf - 1.0))
                dark_strokes.append((pts, 2.4, amp))
                light_strokes.append(([(px, py - 4.0) for px, py in pts], 2.2, amp * 0.5))
            if rolled:
                c = arm_c(y_end, side)
                hw = p["sl_hw_cuff"] + 4.0
                # rolled cuff band: shadow at the top, highlight across the roll, dark lower edge
                dark_strokes.append((curve((c - hw, y_end - 17.0), (c, y_end - 15.0), (c + hw, y_end - 17.0)), 3.2, 0.16))
                light_strokes.append((curve((c - hw + 2.0, y_end - 10.0), (c, y_end - 8.0), (c + hw - 2.0, y_end - 10.0)), 4.2, 0.10))
                dark_strokes.append((curve((c - hw, y_end - 2.0), (c, y_end), (c + hw, y_end - 2.0)), 3.0, 0.14))
                for off in (-0.45, 0.0, 0.45):
                    xx = c + off * hw
                    dark_strokes.append(([(xx, y_end - 14.0), (xx + 1.0, y_end - 3.0)], 1.8, 0.07))
                # bunching fold just above the roll
                dark_strokes.append((curve((c - hw + 1.0, y_end - 26.0), (c, y_end - 22.0), (c + hw - 1.0, y_end - 26.0)), 2.6, 0.09))
                light_strokes.append((curve((c - hw + 3.0, y_end - 31.0), (c, y_end - 27.0), (c + hw - 3.0, y_end - 31.0)), 2.4, 0.045))
            else:
                # cuff shadow band
                c = arm_c(y_end - 5.0, side)
                dark_strokes.append(([(c - 18.0, y_end - 5.0), (c + 18.0, y_end - 5.0)], 5.0, 0.07))
    else:
        # short sleeve: hem shadow + shoulder fold
        y_end = p["sl_end"]
        for side in ("L", "R"):
            c = arm_c(y_end - 4.0, side)
            dark_strokes.append(([(c - 26.0, y_end - 4.0), (c + 26.0, y_end - 4.0)], 5.0, 0.07))
            c2 = arm_c(196.0, side)
            dark_strokes.append((curve((c2 - 22.0, 188.0), (c2, 198.0), (c2 + 22.0, 192.0)), 2.6, 0.055))

    # neck shadow
    dark_strokes.append((curve((CX - 30.0, 122.0), (CX, 132.0), (CX + 30.0, 122.0)), 6.0, 0.09))

    # puffer quilting
    if p.get("quilt"):
        step = 23.0
        yq = 150.0
        while yq < hem_y - 6:
            xl = torso_side_x(yq, ease, drape, flare, hem_y) + 2.0
            xr = mirror(xl)
            pts = curve((xl, yq), (CX, yq + 5.0), (xr, yq))
            dark_strokes.append((pts, 2.6, 0.17))
            light_strokes.append((curve((xl + 6, yq + 11.0), (CX, yq + 16.0), (xr - 6, yq + 11.0)), 7.0, 0.085))
            yq += step
        for side in ("L", "R"):
            yq = 160.0
            sl_limit = p["sl_end"] - (20 if p.get("rolled") else 8)
            while yq < sl_limit:
                c = arm_c(yq, side)
                hw = arm_hw(yq) + 9.0
                pts = curve((c - hw, yq + 2.0), (c, yq - 2.0), (c + hw, yq + 1.0))
                dark_strokes.append((pts, 2.4, 0.16))
                light_strokes.append(([(px, py + 10.0) for px, py in pts], 6.0, 0.08))
                yq += 21.0
        if hood_m is not None:
            for yy in (100.0, 118.0):
                dark_strokes.append((curve((CX - 40.0, yy), (CX, yy + 5.0), (CX + 40.0, yy)), 2.4, 0.14))

    # collar / placket details
    neck = p["neck"]
    if neck == "collar":
        # collar band around the neck
        dark_strokes.append((curve((CX - 25.0, 109.0), (CX, 116.0), (CX + 25.0, 109.0)), 3.2, 0.08))
        light_strokes.append((curve((CX - 23.0, 105.0), (CX, 111.0), (CX + 23.0, 105.0)), 2.6, 0.05))
        # folded shirt collar wings lying on the upper chest
        for sgn in (-1.0, 1.0):
            def mx(px):
                return CX + sgn * px
            # shadow cast under the wing
            dark_strokes.append((curve((mx(32.0), 126.0), (mx(18.0), 154.0), (mx(2.0), 136.0)), 7.0, 0.09))
            # wing outline
            wing = [(mx(27.0), 107.0), (mx(4.0), 123.0), (mx(13.0), 149.0), (mx(32.0), 126.0), (mx(27.0), 107.0)]
            dark_strokes.append((wing, 3.0, 0.13))
            # highlight on the collar fold
            light_strokes.append(([(mx(25.0), 110.0), (mx(8.0), 123.0), (mx(15.0), 144.0)], 4.5, 0.06))
        # placket
        dark_strokes.append(([(CX, 126.0), (CX, hem_y - 6.0)], 2.0, 0.05))
        light_strokes.append(([(CX - 2.8, 128.0), (CX - 2.8, hem_y - 8.0)], 2.0, 0.03))
    elif neck == "polo":
        for sgn in (-1.0, 1.0):
            def mx(px):
                return CX + sgn * px
            wing = [(mx(21.0), 106.0), (mx(4.0), 119.0), (mx(9.0), 134.0), (mx(23.0), 119.0), (mx(21.0), 106.0)]
            dark_strokes.append((wing, 2.2, 0.08))
            dark_strokes.append((curve((mx(23.0), 121.0), (mx(12.0), 139.0), (mx(2.0), 128.0)), 4.0, 0.06))
            light_strokes.append(([(mx(19.0), 109.0), (mx(7.0), 119.0), (mx(10.0), 131.0)], 2.8, 0.04))
        dark_strokes.append(([(CX, 124.0), (CX, 152.0)], 2.0, 0.05))
    elif neck in ("zip", "stand"):
        # stand collar band + zip line
        dark_strokes.append((curve((CX - 22.0, 113.0), (CX, 121.0), (CX + 22.0, 113.0)), 3.0, 0.08))
        light_strokes.append((curve((CX - 20.0, 108.0), (CX, 115.0), (CX + 20.0, 108.0)), 2.6, 0.04))
        dark_strokes.append(([(CX, 118.0), (CX, 156.0)], 2.2, 0.06))
        light_strokes.append(([(CX - 2.5, 120.0), (CX - 2.5, 154.0)], 1.8, 0.03))
    elif neck == "henley":
        dark_strokes.append(([(CX, 124.0), (CX, 156.0)], 2.2, 0.06))
        light_strokes.append(([(CX - 2.5, 126.0), (CX - 2.5, 154.0)], 1.8, 0.03))
        for yy in (134.0, 146.0):
            dark_strokes.append(([(CX - 1.5, yy), (CX + 1.5, yy)], 2.6, 0.08))
    # hood inner shadow + drawstrings
    if hood_m is not None:
        h = p["hood"]
        hrx = h.get("hole_rx", 24.0)
        htop = h.get("hole_top", 92.0)
        hbot = h.get("hole_bottom", h.get("bottom", 138.0))
        # dark inner edge around the hood opening
        ring = [(CX - hrx, hbot), (CX - hrx, 112.0), (CX - hrx + 4.0, htop + 6.0), (CX - 8.0, htop), (CX + 8.0, htop),
                (CX + hrx - 4.0, htop + 6.0), (CX + hrx, 112.0), (CX + hrx, hbot)]
        dark_strokes.append((ring, 5.0, 0.16))
        # highlight along the outer top-left of the hood
        light_strokes.append((curve((CX - h.get("rx", 44.0) + 6.0, 128.0), (CX - h.get("rx", 44.0) + 10.0, h.get("top", 84.0) + 8.0), (CX - 6.0, h.get("top", 84.0) + 7.0)), 4.0, 0.07))
        if meta.subcategory == "hoodie" or (meta.subcategory == "jacket" and meta.neckline == "hood"):
            # drawstrings hanging from the collar
            for sgn in (-1.0, 1.0):
                cord = [(CX + sgn * 7.0, 130.0), (CX + sgn * 8.5, 150.0), (CX + sgn * 8.0, 172.0)]
                dark_strokes.append(([(px + 2.0, py + 1.5) for px, py in cord], 2.6, 0.10))
                light_strokes.append((cord, 2.4, 0.11))

    # tucked hem: crisp shadow where the fabric disappears into the waistband
    if p.get("tucked"):
        xl = torso_side_x(hem_y - 3.0, ease, drape, flare, hem_y) + 4.0
        xr = mirror(xl)
        dark_strokes.append((curve((xl, hem_y - 3.0), (CX, hem_y + 0.5), (xr, hem_y - 3.0)), 4.0, 0.13))
        light_strokes.append((curve((xl + 6.0, hem_y - 10.0), (CX, hem_y - 6.0), (xr - 6.0, hem_y - 10.0)), 4.5, 0.055))

    # open front: zipper tape / placket edge shading along the opening
    if p.get("open"):
        top_y = p["open_top_y"]
        bottom_y = p["open_bottom_y"]
        style = p.get("open_style", "zip")
        ys = np.arange(top_y + 2.0, bottom_y - 2.0, 4.0)
        for sgn in (-1.0, 1.0):
            edge = [(CX + sgn * (opening_hw_at(p, float(yy)) + 2.5), float(yy)) for yy in ys]
            dark_strokes.append((edge, 3.0, 0.17))
            hl = [(CX + sgn * (opening_hw_at(p, float(yy)) + 6.0), float(yy)) for yy in ys]
            light_strokes.append((hl, 2.4, 0.065))
            if style == "zip":
                for yy in np.arange(top_y + 8.0, bottom_y - 6.0, 7.0):
                    w = opening_hw_at(p, float(yy))
                    dark_strokes.append(([(CX + sgn * (w + 1.2), float(yy)), (CX + sgn * (w + 4.6), float(yy))], 1.8, 0.15))
            else:
                pl = [(CX + sgn * (opening_hw_at(p, float(yy)) + 5.0), float(yy)) for yy in ys]
                dark_strokes.append((pl, 2.0, 0.10))
        if p.get("open_mode", "wedge") == "v":
            # zip stop / pull at the bottom of the quarter-zip opening
            dark_strokes.append(([(CX - 3.0, bottom_y - 2.0), (CX + 3.0, bottom_y - 2.0)], 3.0, 0.22))
            light_strokes.append(([(CX - 2.0, bottom_y + 2.0), (CX + 2.0, bottom_y + 2.0)], 2.4, 0.10))

    detail = p.get("detail_gain", 0.62)
    dark_scale = (0.55 + 0.85 * lum) * detail
    light_scale = (1.15 - 0.40 * lum) * detail
    fd = strokes_layer(dark_strokes, blur=2.0) * dark_scale
    fl = strokes_layer(light_strokes, blur=2.2) * light_scale
    shade *= (1.0 - np.clip(fd, 0, 0.55)) * (1.0 + np.clip(fl, 0, 0.28))
    return shade


def shade_bottom(meta: ItemMeta, p: dict, x, y, masks, geom, lum=0.5):
    shade = global_light(x, y).copy()
    hem_y = p["hem_y"]
    crotch_y = p["crotch_y"]
    ease_l = p["ease_leg"]
    flare = p.get("flare", 0.0)
    taper = p.get("taper", 0.0)
    gap_flare = p.get("gap_flare", 0.0)
    shorts = p.get("shorts", False)

    # leg cylinders (follow the actual leg polygon edges)
    s_leg_l = np.ones_like(shade)
    s_leg_r = np.ones_like(shade)
    for side, out in (("L", s_leg_l), ("R", s_leg_r)):
        edges = [leg_edges(p, float(yy)) for yy in range(H)]
        c_arr = np.array([(e[0] + e[1]) / 2.0 for e in edges], np.float32)
        hw_arr = np.array([max(1.0, (e[1] - e[0]) / 2.0) for e in edges], np.float32)
        if side == "R":
            c_arr = 2.0 * CX - c_arr
        c_y = np.interp(y[:, 0], np.arange(H), c_arr).astype(np.float32)[:, None]
        hw_y = np.interp(y[:, 0], np.arange(H), hw_arr).astype(np.float32)[:, None]
        t_leg = (x - c_y) / hw_y
        out[:] = cyl(t_leg, strength=0.14 + 0.09 * lum, dark_right=0.045 + 0.03 * lum,
                     hl=0.055 * (1.0 - 0.5 * lum), hl_pos=-0.32, hl_w=0.42)

    # hip block cylinder (above crotch)
    hip_m = masks.get("hip")
    s_hip = np.ones_like(shade)
    if hip_m is not None:
        t_hip = (x - CX) / 78.0
        s_hip = cyl(t_hip, strength=0.11, dark_right=0.035, hl=0.035, hl_pos=-0.35, hl_w=0.45)

    leg_l = masks["leg_l"]
    leg_r = masks["leg_r"]
    w_sum = leg_l + leg_r + (hip_m if hip_m is not None else 0.0)
    s_comb = leg_l * s_leg_l + leg_r * s_leg_r + (hip_m * s_hip if hip_m is not None else 0.0)
    s_comb = s_comb / np.maximum(w_sum, 1e-4)
    shade *= 1.0 + masks["all"] * (s_comb - 1.0)

    shade *= edge_ao(masks["all"], x, y, sigma=4.5, strength=0.18)

    dark_strokes = []
    light_strokes = []
    # crotch whiskers
    for sgn in (-1.0, 1.0):
        for dy, dx in ((14.0, 26.0), (26.0, 34.0), (38.0, 42.0)):
            dark_strokes.append((curve((CX + sgn * 2.0, crotch_y - 2.0), (CX + sgn * dx * 0.55, crotch_y - dy * 0.4), (CX + sgn * dx, crotch_y - dy)), 2.4, 0.075))
            light_strokes.append((curve((CX + sgn * 2.0, crotch_y - 7.0), (CX + sgn * dx * 0.55, crotch_y - dy * 0.4 - 5.0), (CX + sgn * dx, crotch_y - dy - 5.0)), 2.2, 0.035))
    # fly seam
    dark_strokes.append(([(CX, p["waist_y"] + 10.0), (CX, crotch_y - 4.0)], 2.0, 0.055))
    light_strokes.append(([(CX - 3.0, p["waist_y"] + 12.0), (CX - 3.0, crotch_y - 8.0)], 2.0, 0.03))

    if shorts:
        # hem folds
        for k in range(2):
            yf = hem_y - 12.0 - k * 14.0
            for side in ("L", "R"):
                xo = float(leg_out_l(min(472.0, yf))) - ease_l
                xi = float(leg_in_l(min(472.0, yf))) + ease_l * 0.55
                if side == "R":
                    xo, xi = mirror(xi), mirror(xo)
                pts = curve((xo + 5.0, yf), ((xo + xi) / 2.0, yf + 4.0), (xi - 5.0, yf))
                dark_strokes.append((pts, 2.8, 0.07))
                light_strokes.append(([(px, py - 5.0) for px, py in pts], 2.6, 0.035))
    else:
        # knee folds
        for side in ("L", "R"):
            for yf, amp in ((566.0, 0.075), (578.0, 0.09), (590.0, 0.07)):
                xo = float(leg_out_l(yf)) - ease_l
                xi = float(leg_in_l(yf)) + ease_l * 0.55
                if side == "R":
                    xo, xi = mirror(xi), mirror(xo)
                pts = curve((xo + 4.0, yf + 2.0), ((xo + xi) / 2.0, yf - 2.0), (xi - 4.0, yf + 1.0))
                dark_strokes.append((pts, 2.6, amp))
                light_strokes.append(([(px, py - 4.5) for px, py in pts], 2.4, amp * 0.5))
        # ankle stacking folds
        for side in ("L", "R"):
            for yf, amp in ((668.0, 0.08), (680.0, 0.10), (691.0, 0.085)):
                if yf > hem_y - 5:
                    continue
                xo = float(leg_out_l(yf)) - ease_l - flare * 0.8 + taper * 0.8
                xi = float(leg_in_l(yf)) + ease_l * 0.55 - taper * 0.7
                if side == "R":
                    xo, xi = mirror(xi), mirror(xo)
                pts = curve((xo + 4.0, yf + 2.0), ((xo + xi) / 2.0, yf - 2.0), (xi - 4.0, yf + 1.0))
                dark_strokes.append((pts, 2.8, amp))
                light_strokes.append(([(px, py - 4.5) for px, py in pts], 2.6, amp * 0.5))
        # vertical drape folds down each leg
        for side in ("L", "R"):
            for off, amp in ((-0.35, 0.04), (0.3, 0.04)):
                pts = []
                for i in range(11):
                    t = i / 10.0
                    yy = crotch_y + 20.0 + t * (hem_y - crotch_y - 34.0)
                    xo = float(leg_out_l(yy)) - ease_l - flare * t + taper * t
                    xi = float(leg_in_l(yy)) + ease_l * 0.55 - taper * 0.9 * t
                    c = (xo + xi) / 2.0 + off * (xi - xo) / 2.0
                    if side == "R":
                        c = mirror(c)
                    pts.append((c + 1.6 * math.sin(t * math.pi * 2.0 + off * 5.0), yy))
                dark_strokes.append((pts, 3.6, amp))
                light_strokes.append(([(px - 4.0, py) for px, py in pts], 3.2, amp * 0.55))
        # pressed crease for formal trousers
        if p.get("crease"):
            for side in ("L", "R"):
                pts = []
                for i in range(11):
                    t = i / 10.0
                    yy = crotch_y + 24.0 + t * (hem_y - crotch_y - 40.0)
                    xo = float(leg_out_l(yy)) - ease_l - flare * t + taper * t
                    xi = float(leg_in_l(yy)) + ease_l * 0.55 - taper * 0.9 * t
                    c = (xo + xi) / 2.0
                    if side == "R":
                        c = mirror(c)
                    pts.append((c, yy))
                light_strokes.append(([(px - 2.0, py) for px, py in pts], 2.6, 0.055))
                dark_strokes.append(([(px + 2.5, py) for px, py in pts], 2.2, 0.05))
    # waistband shadow (under the top hem)
    dark_strokes.append(([(CX - 70.0, p["waist_y"] + 6.0), (CX + 70.0, p["waist_y"] + 6.0)], 8.0, 0.08))

    detail = p.get("detail_gain", 0.62)
    dark_scale = (0.55 + 0.85 * lum) * detail
    light_scale = (1.15 - 0.40 * lum) * detail
    fd = strokes_layer(dark_strokes, blur=2.0) * dark_scale
    fl = strokes_layer(light_strokes, blur=2.2) * light_scale
    shade *= (1.0 - np.clip(fd, 0, 0.55)) * (1.0 + np.clip(fl, 0, 0.28))
    return shade


def shade_tie(meta: ItemMeta, p: dict, x, y, masks, geom):
    shade = global_light(x, y).copy()
    blade = masks["blade"]
    knot = masks["knot"]
    # cylindrical across the blade
    t = (x - CX) / (p["blade_w"] / 2.0 + 1.0)
    s = cyl(t, strength=0.16, dark_right=0.06, hl=0.07, hl_pos=-0.3, hl_w=0.45)
    # knot: slight dome
    kt = (x - CX) / (p["knot_w"] / 2.0)
    sk = 1.0 - 0.10 * kt * kt + 0.05 * np.exp(-((kt + 0.25) / 0.4) ** 2)
    w_sum = blade + knot
    s_comb = (blade * s + knot * sk) / np.maximum(w_sum, 1e-4)
    shade *= 1.0 + masks["all"] * (s_comb - 1.0)
    shade *= edge_ao(masks["all"], x, y, sigma=2.6, strength=0.20)
    dark_strokes = []
    light_strokes = []
    # dimple under the knot
    yk = p["knot_y"] + p["knot_h"]
    dark_strokes.append(([(CX, yk - 1.0), (CX + 0.5, yk + 20.0)], 2.4, 0.16))
    light_strokes.append(([(CX - 4.0, yk + 2.0), (CX - 3.5, yk + 20.0)], 2.2, 0.07))
    light_strokes.append(([(CX + 4.0, yk + 2.0), (CX + 4.5, yk + 18.0)], 2.0, 0.05))
    # knot shadow on blade
    dark_strokes.append(([(CX - 9.0, yk + 2.0), (CX + 9.0, yk + 2.0)], 4.0, 0.14))
    fd = strokes_layer(dark_strokes, blur=1.6)
    fl = strokes_layer(light_strokes, blur=1.8)
    shade *= (1.0 - np.clip(fd, 0, 0.6)) * (1.0 + np.clip(fl, 0, 0.3))
    return shade


# ---------------------------------------------------------------------------
# Sprite composition
# ---------------------------------------------------------------------------

def compose_sprite(rgb, alpha, shadow_soft=(4.0, 5.0, 6.0, 0.26), shadow_contact=(1.5, 2.0, 2.0, 0.22),
                   shadow_colour=(0.15, 0.10, 0.055)):
    """Combine shaded garment RGB + alpha with baked drop shadows; return 600x750 RGBA PIL image."""
    a = np.clip(alpha, 0.0, 1.0)
    # shadows at 2x
    def sh_layer(dx, dy, sigma, strength):
        shifted = ndimage.shift(a, (dy * SS, dx * SS), order=1, mode="constant", cval=0.0)
        return ndimage.gaussian_filter(shifted, sigma * SS) * strength

    s1 = sh_layer(*shadow_soft)
    s2 = sh_layer(*shadow_contact)
    shadow = 1.0 - (1.0 - np.clip(s1, 0, 1)) * (1.0 - np.clip(s2, 0, 1))
    shadow = np.clip(shadow, 0.0, 0.85)
    out_a = a + shadow * (1.0 - a)
    sc = np.array(shadow_colour, np.float32)[None, None, :]
    num = rgb * a[:, :, None] + sc * (shadow * (1.0 - a))[:, :, None]
    out_rgb = num / np.maximum(out_a[:, :, None], 1e-6)
    out_rgb = np.clip(out_rgb, 0.0, 1.0)
    rgba = np.concatenate([out_rgb, out_a[:, :, None]], axis=2)
    # downsample to 600x750
    im = Image.fromarray((rgba * 255.0 + 0.5).astype(np.uint8), "RGBA")
    im = im.resize((W, H), Image.Resampling.LANCZOS)
    return im


def add_micro_texture(shade, x, y, amount=0.012, seed=1):
    rng = np.random.default_rng(seed)
    noise = rng.normal(0.0, 1.0, (HH // 2, WW // 2)).astype(np.float32)
    noise = ndimage.zoom(noise, 2.0, order=1)
    noise = ndimage.gaussian_filter(noise, 0.8)
    return shade * (1.0 + amount * noise)


# ---------------------------------------------------------------------------
# Item generation
# ---------------------------------------------------------------------------

def hood_textures(src: Source, meta: ItemMeta, p: dict, x, y):
    """Outer hood fabric (from the flat-lay chest) and lining (from the source hood opening)."""
    lm = detect_top_landmarks(src, meta)
    y_sh = src.Y(lm["v_sh"])
    hood_sx = src.cx + (x - CX) * 0.95
    hood_sy = y_sh + 0.07 * src.h + (y - 112.0) * 0.95
    coords = np.stack([hood_sy, hood_sx], axis=0)
    outer = np.empty((HH, WW, 3), np.float32)
    for c in range(3):
        outer[:, :, c] = ndimage.map_coordinates(src.padded[:, :, c], coords, order=3, mode="nearest")
    band = src.mask[src.y0:int(round(y_sh)) + 1]
    ys, xs = np.where(band)
    if len(xs) == 0:
        return outer, outer
    hx0, hx1 = float(xs.min()), float(xs.max())
    hy0, hy1 = float(src.y0), y_sh
    hcx = (hx0 + hx1) / 2.0
    hcy = hy0 + 0.48 * (hy1 - hy0)
    hw = max(1.0, hx1 - hx0)
    hh = max(1.0, hy1 - hy0)
    lx = hcx + (x - CX) * (hw * 0.26 / 30.0)
    ly = hcy + (y - 112.0) * (hh * 0.26 / 30.0)
    lcoords = np.stack([ly, lx], axis=0)
    lining = np.empty((HH, WW, 3), np.float32)
    for c in range(3):
        lining[:, :, c] = ndimage.map_coordinates(src.padded[:, :, c], lcoords, order=3, mode="nearest")
    return outer, lining


def torso_edge_x(p: dict, y: float) -> float:
    """Left edge of the torso polygon at row y (shoulder slope above y=143)."""
    if y <= 143.0:
        return min(float(torso_l(y)) - p["ease_sh"], CX - p["neck_half"])
    return torso_side_x(y, p["ease_chest"], p["drape"], p.get("flare", 0.0), p["hem_y"])


def _sample_padded(src: Source, sx, sy):
    """Cubic sample of the colour-padded source at 2x dest resolution."""
    coords = np.stack([sy, sx], axis=0)
    out = np.empty((HH, WW, 3), np.float32)
    for c in range(3):
        out[:, :, c] = ndimage.map_coordinates(src.padded[:, :, c], coords, order=3, mode="nearest")
    return out


def analyze_striped_tee(src: Source) -> dict:
    """Landmarks for a flat-lay striped short-sleeve tee (item 04).

    The flat-lay sleeves are angled and the hem is slightly tilted, so the TPS
    warp folds the fine horizontal stripes into blobs.  These landmarks drive a
    clean row-wise body mapping (and body-fabric sampling for the sleeves).
    """
    a = src.mask
    ys, xs = np.where(a)
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
    w = x1 - x0 + 1
    cx = (x0 + x1) / 2.0
    y_sh = y0
    for y in range(y0, y1 + 1):
        r = np.where(a[y])[0]
        if len(r) and r.max() - r.min() + 1 >= 0.5 * w:
            y_sh = y
            break
    # safe hem row: lowest row still inside the body across its width
    bottoms = []
    for x in range(int(cx - 0.25 * w), int(cx + 0.25 * w)):
        col = np.where(a[:, x])[0]
        if len(col):
            bottoms.append(int(col.max()))
    y_hem = int(min(bottoms) - 2) if bottoms else y1
    # first row where the sleeves separate from the body (3 runs)
    y_sep = None
    sep_runs = None
    for y in range(y_sh, y_hem):
        xs_ = np.where(a[y])[0]
        if len(xs_) == 0:
            continue
        runs = []
        s = pr = xs_[0]
        for x in xs_[1:]:
            if x > pr + 1:
                runs.append((int(s), int(pr)))
                s = x
            pr = x
        runs.append((int(s), int(pr)))
        if len(runs) >= 3 and runs[0][1] < runs[1][0] <= cx <= runs[1][1] and runs[2][0] > runs[1][1]:
            y_sep = y
            sep_runs = runs
            break
    if y_sep is None:
        y_sep = y_hem
        sep_runs = [(x0, x0), (x0, x1), (x1, x1)]
    # body edges per row: actual body run below y_sep, linear shoulder->body above
    body_l = np.full(src.h, np.nan, np.float32)
    body_r = np.full(src.h, np.nan, np.float32)
    for i in range(src.h):
        y = src.y0 + i
        if y < y_sep:
            continue
        xs_ = np.where(a[y])[0]
        if len(xs_) == 0:
            continue
        runs = []
        s = pr = xs_[0]
        for x in xs_[1:]:
            if x > pr + 1:
                runs.append((int(s), int(pr)))
                s = x
            pr = x
        runs.append((int(s), int(pr)))
        mid = [r for r in runs if r[0] <= cx <= r[1]]
        if mid:
            body_l[i], body_r[i] = mid[0]
    xs_sh = np.where(a[y_sh])[0]
    sh_l, sh_r = float(xs_sh.min()), float(xs_sh.max())
    i_sep = y_sep - src.y0
    bl_sep, br_sep = float(body_l[i_sep]), float(body_r[i_sep])
    for y in range(y_sh, y_sep):
        i = y - src.y0
        t = (y - y_sh) / max(1.0, y_sep - y_sh)
        body_l[i] = sh_l + (bl_sep - sh_l) * t
        body_r[i] = sh_r + (br_sep - sh_r) * t
    valid = np.where(~np.isnan(body_l))[0]
    for i in range(src.h):
        if np.isnan(body_l[i]):
            j = valid[np.argmin(np.abs(valid - i))]
            body_l[i], body_r[i] = body_l[j], body_r[j]
    return dict(cx=cx, y_sh=y_sh, y_hem=y_hem, body_l=body_l, body_r=body_r)


def striped_tee_texture(src: Source, p: dict, info: dict, x, y, d_torso, d_sl_l, d_sl_r):
    """Clean horizontal-stripe texture for item 04: row-wise body mapping + collar band."""
    y_top = p["neck_y"]
    hem_y = p["hem_y"]
    v = np.clip((y - y_top) / max(1.0, hem_y - y_top), 0.0, 1.0)
    src_y = info["y_sh"] + v * (info["y_hem"] - info["y_sh"])
    ys_rows = np.arange(H, dtype=np.float32)
    lx = np.array([torso_edge_x(p, float(yy)) for yy in ys_rows], np.float32)
    lx_y = np.interp(y[:, 0], ys_rows, lx).astype(np.float32)[:, None]
    rx_y = 2.0 * CX - lx_y
    u = np.clip((x - lx_y) / np.maximum(rx_y - lx_y, 1.0), 0.0, 1.0)
    iy = np.clip(np.round(src_y).astype(np.int32) - src.y0, 0, src.h - 1)
    bl = info["body_l"][iy]
    br = info["body_r"][iy]
    sx = bl + u * (br - bl)
    tex = _sample_padded(src, sx, src_y)
    # sleeves: sample the same body fabric at the same height so the horizontal
    # stripes continue cleanly across the torso and sleeves
    for side, off, d_sl in (("L", -150.0, d_sl_l), ("R", 150.0, d_sl_r)):
        sx_s = info["cx"] + off + (x - CX)
        tex_sl = _sample_padded(src, sx_s, src_y)
        a_sl = sdf_to_alpha(d_sl)
        tex = tex * (1.0 - a_sl[:, :, None]) + tex_sl * a_sl[:, :, None]
    # olive ribbed Henley collar band along the neckline edge
    pts = neckline_points(p["neck"], p["neck_half"], p["neck_y"], p["neck_dip"])
    img = Image.new("L", (WW, HH), 0)
    ImageDraw.Draw(img).line([(px * SS, py * SS) for px, py in pts], fill=255, width=1)
    line = np.asarray(img, np.float32) / 255.0
    dist = ndimage.distance_transform_edt(line < 0.5).astype(np.float32) / SS
    band_w = 4.2
    band = np.clip((band_w - dist) / 1.2, 0.0, 1.0)
    band = band * band * (3.0 - 2.0 * band) * np.clip(d_torso + 0.5, 0.0, 1.0)
    rib = 0.94 + 0.06 * np.sin(x * (2.0 * math.pi / 2.4))
    col = np.array([0.37, 0.37, 0.27], np.float32)[None, None, :] * rib[:, :, None]
    edge = np.clip((dist - (band_w - 1.2)) / 1.2, 0.0, 1.0)
    col = col * (1.0 - 0.18 * edge[:, :, None])
    tex = tex * (1.0 - band[:, :, None]) + col * band[:, :, None]
    return tex


def generate_top(meta: ItemMeta, src: Source, variant: str = ""):
    p = apply_variant(top_params(meta), meta, variant)
    d_torso = mask_to_sdf(rasterize_bin([torso_polygon(p)]))
    if p.get("open"):
        d_open = mask_to_sdf(rasterize_bin([opening_polygon(p)]))
        d_torso = smin(d_torso, -d_open, 5.0)
    d_sl_l = mask_to_sdf(rasterize_bin([sleeve_polygon(p, "L")]))
    d_sl_r = mask_to_sdf(rasterize_bin([sleeve_polygon(p, "R")]))
    d_hood_outer = d_hood_hole = d_hood_ring = None
    if p["hood"] is not None:
        outer, inner = hood_polygons(p)
        d_hood_outer = mask_to_sdf(rasterize_bin([outer]))
        d_hood_hole = mask_to_sdf(rasterize_bin([inner]))
        d_hood_ring = np.minimum(d_hood_outer, -d_hood_hole)
    k_sl = p.get("k_sleeve", 26.0)
    d = smax(d_torso, d_sl_l, k_sl)
    d = smax(d, d_sl_r, k_sl)
    if d_hood_ring is not None:
        d = smax(d, d_hood_ring, 10.0)
    d = round_sdf(d, p.get("round_sigma", 2.6))
    all_m = sdf_to_alpha(d)
    # smooth part weights for shading so the sleeve/torso join has no seam
    wb = 5.0 * SS
    w_t = ndimage.gaussian_filter(sdf_to_alpha(d_torso), wb)
    w_l = ndimage.gaussian_filter(sdf_to_alpha(d_sl_l), wb)
    w_r = ndimage.gaussian_filter(sdf_to_alpha(d_sl_r), wb)
    w_h = ndimage.gaussian_filter(sdf_to_alpha(d_hood_ring), wb) if d_hood_ring is not None else None
    masks = dict(torso=w_t, sleeve_l=w_l, sleeve_r=w_r, hood=w_h, all=all_m)

    x, y = make_grid()
    dest, srcp = top_control_points(src, meta, p)
    mapx, mapy = tps_mapping(dest, srcp)
    tex = sample_source(src, mapx, mapy)

    if d_hood_ring is not None:
        hood_outer_tex, hood_lining_tex = hood_textures(src, meta, p, x, y)
        # radial coordinate across the hood ring: 0 at the neck hole, 1 at the outer edge
        a = np.clip(-d_hood_hole, 0.0, None)
        b = np.clip(d_hood_outer, 0.0, None)
        t_ring = a / np.maximum(a + b, 1e-3)
        w_lin = np.clip((0.55 - t_ring) / 0.30, 0.0, 1.0)
        w_lin = w_lin * w_lin * (3.0 - 2.0 * w_lin)
        hood_tex = hood_outer_tex * (1.0 - w_lin[:, :, None]) + hood_lining_tex * w_lin[:, :, None]
        ring_w = sdf_to_alpha(d_hood_ring)
        tex = tex * (1.0 - ring_w[:, :, None]) + hood_tex * ring_w[:, :, None]

    lum = float(np.clip(src.median_colour().mean(), 0.0, 1.0))
    shade = shade_top(meta, p, x, y, masks, None, lum=lum)
    shade = add_micro_texture(shade, x, y, 0.004, seed=zlib.crc32(meta.id.encode()) % 1000)
    k_shade = p.get("shade_gain", 1.0)
    rgb = tex * (1.0 + k_shade * (shade[:, :, None] - 1.0))
    if lum > 0.5:
        k = (lum - 0.5) / 0.5
        tint = 1.0 + (1.0 - np.clip(shade, 0.0, 1.2))[:, :, None] * np.array([-0.05, 0.0, 0.065], np.float32) * k
        rgb = rgb * tint
    rgb = np.clip(rgb, 0.0, 1.0)
    if p.get("tucked"):
        # tucked hem sits in the waistband: keep only a tight contact shadow
        return compose_sprite(rgb, all_m, shadow_soft=(2.0, 2.0, 3.0, 0.16), shadow_contact=(1.0, 1.0, 1.5, 0.14))
    return compose_sprite(rgb, all_m)


def generate_bottom(meta: ItemMeta, src: Source):
    p = bottom_params(meta)
    d_hip = mask_to_sdf(rasterize_bin([bottom_polygons(p)]))
    d_leg_l = mask_to_sdf(rasterize_bin([leg_polygon(p, "L")]))
    d_leg_r = mask_to_sdf(rasterize_bin([leg_polygon(p, "R")]))
    k_leg = p.get("k_leg", 8.0)
    d = smax(d_hip, d_leg_l, k_leg)
    d = smax(d, d_leg_r, k_leg)
    d = round_sdf(d, p.get("round_sigma", 2.2))
    all_m = sdf_to_alpha(d)
    # hip weight only above the crotch (for shading)
    yy = (np.arange(HH, dtype=np.float32) + 0.5) / SS
    wb = 4.0 * SS
    hip_w = ndimage.gaussian_filter(sdf_to_alpha(d_hip), wb) * (yy[:, None] < p["crotch_y"] + 4.0)
    leg_l_w = ndimage.gaussian_filter(sdf_to_alpha(d_leg_l), wb)
    leg_r_w = ndimage.gaussian_filter(sdf_to_alpha(d_leg_r), wb)
    masks = dict(hip=hip_w, leg_l=leg_l_w, leg_r=leg_r_w, all=all_m)

    dest, srcp = bottom_control_points(src, meta, p)
    mapx, mapy = tps_mapping(dest, srcp)
    tex = sample_source(src, mapx, mapy)
    x, y = make_grid()
    lum = float(np.clip(src.median_colour().mean(), 0.0, 1.0))
    shade = shade_bottom(meta, p, x, y, masks, None, lum=lum)
    shade = add_micro_texture(shade, x, y, 0.004, seed=zlib.crc32(meta.id.encode()) % 1000)
    k_shade = p.get("shade_gain", 1.0)
    rgb = tex * (1.0 + k_shade * (shade[:, :, None] - 1.0))
    if lum > 0.5:
        k = (lum - 0.5) / 0.5
        tint = 1.0 + (1.0 - np.clip(shade, 0.0, 1.2))[:, :, None] * np.array([-0.05, 0.0, 0.065], np.float32) * k
        rgb = rgb * tint
    rgb = np.clip(rgb, 0.0, 1.0)
    return compose_sprite(rgb, all_m)


def generate_tie(meta: ItemMeta, src: Source | None):
    p = tie_params(meta)
    knot_poly, blade_poly = tie_polygons(p)
    d_knot = mask_to_sdf(rasterize_bin([knot_poly]))
    d_blade = mask_to_sdf(rasterize_bin([blade_poly]))
    d = smax(d_knot, d_blade, 3.0)
    d = round_sdf(d, 1.2)
    all_m = sdf_to_alpha(d)
    wb = 2.0 * SS
    knot = ndimage.gaussian_filter(sdf_to_alpha(d_knot), wb)
    blade = ndimage.gaussian_filter(sdf_to_alpha(d_blade), wb)
    masks = dict(knot=knot, blade=blade, all=all_m)
    x, y = make_grid()
    if src is not None:
        dest, srcp = tie_control_points(src, meta, p)
        mapx, mapy = tps_mapping(dest, srcp)
        tex = sample_source(src, mapx, mapy)
    else:
        # procedural fallback: dark tie with diagonal stripes
        base = np.array([0.085, 0.085, 0.10], np.float32)
        stripe = np.array([0.85, 0.62, 0.78], np.float32)
        stripe2 = np.array([0.72, 0.55, 0.82], np.float32)
        tex = np.empty((HH, WW, 3), np.float32)
        tex[:] = base
        # diagonal stripes: period ~ 26px, slope -1
        phase = (x + y) / 26.0
        band = np.abs((phase % 1.0) - 0.5)
        m1 = band < 0.085
        m2 = (band > 0.16) & (band < 0.20)
        tex[m1] = stripe
        tex[m2] = stripe2
    shade = shade_tie(meta, p, x, y, masks, None)
    shade = add_micro_texture(shade, x, y, 0.004, seed=zlib.crc32(meta.id.encode()) % 1000)
    rgb = np.clip(tex * shade[:, :, None], 0.0, 1.0)
    return compose_sprite(rgb, all_m, shadow_soft=(2.5, 3.0, 3.5, 0.30), shadow_contact=(1.0, 1.5, 1.5, 0.25))


def generate_item(meta: ItemMeta, save=True, variant: str = "", src: Source | None = None):
    if src is None:
        src = Source(meta.image_path) if meta.image_path else None
    if meta.category == "accessory":
        im = generate_tie(meta, src)
    elif meta.category == "bottom":
        im = generate_bottom(meta, src)
    else:
        im = generate_top(meta, src, variant=variant)
    if save:
        os.makedirs(WORN_DIR, exist_ok=True)
        name = f"{meta.id}.png" if not variant else f"{meta.id}--{variant.replace('+', '-')}.png"
        out = os.path.join(WORN_DIR, name)
        im.save(out, optimize=True)
    return im


# ---------------------------------------------------------------------------
# Contact sheets & outfit previews
# ---------------------------------------------------------------------------

def make_contact_sheet(items, sprites, out_path, cols=9, cell=(200, 250)):
    rows = (len(items) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell[0], rows * cell[1]), (236, 228, 214))
    d = ImageDraw.Draw(sheet)
    for i, meta in enumerate(items):
        im = sprites[meta.id].resize(cell, Image.Resampling.LANCZOS)
        ox = (i % cols) * cell[0]
        oy = (i // cols) * cell[1]
        sheet.paste(im, (ox, oy), im)
        d.text((ox + 6, oy + cell[1] - 16), f"{meta.id} {meta.subcategory}", fill=(40, 30, 20))
    sheet.save(out_path)


def _load_figure():
    """Render figure.svg to a 600x750 RGBA image via rsvg-convert, or None."""
    try:
        import subprocess
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            out = os.path.join(td, "figure.png")
            subprocess.run(
                ["rsvg-convert", "-w", str(W), "-h", str(H), FIGURE_SVG, "-o", out],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            return Image.open(out).convert("RGBA").copy()
    except Exception:
        return None


def _composite_on_figure(sprite, figure, bg=(236, 228, 214)):
    comp = Image.new("RGBA", (W, H), bg + (255,))
    if figure is not None:
        comp.alpha_composite(figure)
    comp.alpha_composite(sprite.convert("RGBA"))
    return comp.convert("RGB")


def make_variants_sheet(items, base_sprites, variant_sprites, out_path, before_dir=None, cell=(120, 150)):
    """Contact sheet: base vs rolled/tucked/open variants, grouped by garment kind."""
    from PIL import ImageFont

    def font(size, bold=False):
        candidates = (
            "/usr/share/fonts/noto/NotoSans-Bold.ttf" if bold else "/usr/share/fonts/noto/NotoSans-Regular.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        )
        for path in candidates:
            if os.path.exists(path):
                return ImageFont.truetype(path, size)
        return ImageFont.load_default()

    f_title = font(18, True)
    f_cap = font(11)

    def get_base(meta):
        if meta.id in base_sprites:
            return base_sprites[meta.id]
        path = os.path.join(WORN_DIR, f"{meta.id}.png")
        return Image.open(path).convert("RGBA") if os.path.exists(path) else None

    def get_var(meta, variant):
        im = variant_sprites.get((meta.id, variant))
        if im is not None:
            return im
        path = os.path.join(WORN_DIR, f"{meta.id}--{variant.replace('+', '-')}.png")
        return Image.open(path).convert("RGBA") if os.path.exists(path) else None

    blocks = []

    tops_rt = [
        m for m in items
        if m.category == "top" and "rolled" in variant_features(m)
        and "tucked" in variant_features(m) and "open" not in variant_features(m)
    ]
    rows = []
    for m in tops_rt:
        row = [(f"{m.id} base", get_base(m))]
        for v in ("rolled", "tucked", "rolled+tucked"):
            row.append((f"{m.id} {v.replace('+', '-')}", get_var(m, v)))
        rows.append(row)
    if rows:
        blocks.append(("Tops — base / rolled / tucked / rolled-tucked", rows))

    tees = [m for m in items if m.category == "top" and variant_features(m) == ["tucked"]]
    rows = []
    for m in tees:
        rows.append([(f"{m.id} base", get_base(m)), (f"{m.id} tucked", get_var(m, "tucked"))])
    if rows:
        blocks.append(("T-shirts — base / tucked", rows))

    zip_layers = [m for m in items if m.category == "layer" and "open" in variant_features(m)]
    rows = []
    for m in zip_layers:
        row = [(f"{m.id} base", get_base(m))]
        for v in ("open", "rolled", "rolled+open"):
            row.append((f"{m.id} {v.replace('+', '-')}", get_var(m, v)))
        rows.append(row)
    if rows:
        blocks.append(("Zip layers — base / open / rolled / rolled-open", rows))

    other_layers = [m for m in items if m.category == "layer" and "open" not in variant_features(m)]
    rows = []
    for m in other_layers:
        row = [(f"{m.id} base", get_base(m))]
        for v in variants_for(m):
            row.append((f"{m.id} {v.replace('+', '-')}", get_var(m, v)))
        rows.append(row)
    if rows:
        blocks.append(("Other layers — base / rolled", rows))

    if not blocks:
        return

    pad = 16
    title_h = 30
    cap_h = 16
    max_cols = max(len(r) for _, rows in blocks for r in rows)
    sheet_w = pad * 2 + max_cols * cell[0]
    total_h = pad
    for _, rows in blocks:
        total_h += title_h + len(rows) * (cell[1] + cap_h) + 10
    total_h += pad
    sheet = Image.new("RGB", (sheet_w, total_h), (236, 228, 214))
    d = ImageDraw.Draw(sheet)
    y = pad
    for title, rows in blocks:
        d.text((pad, y), title, fill=(40, 30, 20), font=f_title)
        y += title_h
        for row in rows:
            for ci, (cap, im) in enumerate(row):
                x = pad + ci * cell[0]
                if im is not None:
                    thumb = im.resize(cell, Image.Resampling.LANCZOS)
                    if thumb.mode == "RGBA":
                        sheet.paste(thumb, (x, y), thumb)
                    else:
                        sheet.paste(thumb.convert("RGB"), (x, y))
                d.text((x + 3, y + cell[1] + 1), cap, fill=(60, 48, 36), font=f_cap)
            y += cell[1] + cap_h
        y += 10
    sheet.save(out_path, optimize=True)


def _render_job(job):
    """Render all requested sprites for one item (loads the flat-lay once)."""
    meta, variants, save = job
    src = Source(meta.image_path) if meta.image_path else None
    done = []
    for variant in variants:
        generate_item(meta, save=save, variant=variant, src=src)
        done.append((meta.id, variant))
    return done


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="", help="comma-separated item ids to regenerate")
    ap.add_argument("--no-sheets", action="store_true", help="skip the contact sheets")
    ap.add_argument("--dry-run", action="store_true", help="render without writing PNGs")
    ap.add_argument("--no-variants", action="store_true", help="skip rolled/tucked/open variant sprites")
    ap.add_argument("--variants-only", action="store_true", help="only regenerate variant sprites (keep base PNGs)")
    ap.add_argument("--sheets-only", action="store_true", help="rebuild the contact sheets from the PNGs on disk")
    ap.add_argument("--before-dir", default="", help="directory of old sprites for the bottom-gap before/after sheet")
    ap.add_argument("--jobs", type=int, default=0, help="parallel worker processes (0 = auto)")
    args = ap.parse_args()
    items = load_items()
    only = set(x.strip() for x in args.only.split(",") if x.strip())
    if only:
        items = [it for it in items if it.id in only]
    sprites = {}
    variant_sprites = {}
    if not args.sheets_only:
        jobs = []
        for meta in items:
            variants = []
            if not args.variants_only:
                variants.append("")
            if not args.no_variants:
                variants.extend(variants_for(meta))
            if variants:
                jobs.append((meta, variants, not args.dry_run))
        n_jobs = args.jobs if args.jobs > 0 else min(6, os.cpu_count() or 1)
        if args.dry_run or n_jobs <= 1:
            for meta, variants, save in jobs:
                src = Source(meta.image_path) if meta.image_path else None
                for variant in variants:
                    im = generate_item(meta, save=save, variant=variant, src=src)
                    if not variant:
                        sprites[meta.id] = im
                    else:
                        variant_sprites[(meta.id, variant)] = im
                    print(f"generated {meta.id} {meta.subcategory}" + (f" [{variant}]" if variant else ""), flush=True)
        else:
            import multiprocessing as mp
            ctx = mp.get_context("fork")
            with ctx.Pool(processes=n_jobs) as pool:
                for done in pool.imap_unordered(_render_job, jobs):
                    for iid, variant in done:
                        print(f"generated {iid}" + (f" [{variant}]" if variant else ""), flush=True)
    if not args.no_sheets and not only and not args.dry_run:
        os.makedirs(os.path.join(ROOT, "docs"), exist_ok=True)
        if not args.variants_only:
            base_for_sheet = {}
            for meta in items:
                path = os.path.join(WORN_DIR, f"{meta.id}.png")
                if os.path.exists(path):
                    base_for_sheet[meta.id] = Image.open(path).convert("RGBA")
            make_contact_sheet(items, base_for_sheet, os.path.join(ROOT, "docs", "worn-contact-sheet.png"))
        if not args.no_variants:
            make_variants_sheet(
                items, {}, {},
                os.path.join(ROOT, "docs", "worn-variants-contact-sheet.png"),
                before_dir=args.before_dir or None,
            )


if __name__ == "__main__":
    main()
