#!/usr/bin/env python3
"""Convert wardrobe and worn-on-mannequin PNGs to optimized WebP.

Outputs (original PNGs are never modified):
  src/assets/wardrobe-opt/<stem>.webp          wardrobe flat-lays, max 900px long side, q82
  src/assets/worn-opt/<stem>.webp              full 600x750 worn sprites, q84
  src/assets/worn-opt/compact/<stem>.webp      300x375 worn sprites for compact cards, q80

The script is idempotent and rerunnable. A small .manifest.json in each output
directory records the source PNG hash and encoding parameters, so unchanged
sources are skipped even if file mtimes change (for example after copying the
outputs between checkouts), while changed or new PNGs are re-encoded and stale
WebP files whose source PNG disappeared are removed. Run it after
scripts/make_worn_sprites.py regenerates sprites:

    python3 scripts/optimize_images.py
    python3 scripts/optimize_images.py --only worn --force
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
WARDROBE_SRC = ROOT / "src/assets/wardrobe"
WARDROBE_OUT = ROOT / "src/assets/wardrobe-opt"
WORN_SRC = ROOT / "src/assets/worn"
WORN_OUT = ROOT / "src/assets/worn-opt"
WORN_COMPACT_OUT = WORN_OUT / "compact"
MANIFEST_NAME = ".manifest.json"

DEFAULTS = {
    "wardrobe": {"max_side": 900, "quality": 82},
    "worn": {"max_side": None, "quality": 84},
    "compact": {"max_side": 300, "quality": 80},
}


def human(n: int) -> str:
    if n >= 1024 * 1024:
        return f"{n / (1024 * 1024):.2f} MB"
    if n >= 1024:
        return f"{n / 1024:.1f} KB"
    return f"{n} B"


def file_hash(path: Path) -> str:
    digest = hashlib.sha1()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def load_manifest(path: Path) -> dict:
    try:
        data = json.loads(path.read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_manifest(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n")
    os.replace(tmp, path)


def convert_one(task: tuple[str, str, int | None, int, int]) -> dict:
    src_s, dst_s, max_side, quality, method = task
    src = Path(src_s)
    dst = Path(dst_s)
    with Image.open(src) as im:
        if im.mode != "RGBA":
            im = im.convert("RGBA")
        if max_side and max(im.size) > max_side:
            ratio = max_side / max(im.size)
            size = (max(1, round(im.width * ratio)), max(1, round(im.height * ratio)))
            im = im.resize(size, Image.LANCZOS)
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_name(dst.name + ".tmp")
        im.save(tmp, "WEBP", quality=quality, method=method)
    os.replace(tmp, dst)
    return {"src": src_s, "dst": dst_s, "before": src.stat().st_size, "after": dst.stat().st_size}


def plan_group(group: str, args: argparse.Namespace, hashes: dict[str, str]) -> tuple[list[tuple], list[dict], dict, Path]:
    """Return (tasks, skipped_results, manifest_entries, manifest_path)."""
    tasks: list[tuple] = []
    skipped: list[dict] = []
    entries: dict[str, dict] = {}

    def consider(src: Path, dst: Path, cfg_key: str, quality: int) -> None:
        cfg = DEFAULTS[cfg_key]
        max_side = cfg["max_side"]
        src_hash = hashes.setdefault(str(src), file_hash(src))
        key = str(dst.relative_to(WARDROBE_OUT if group == "wardrobe" else WORN_OUT))
        entry = {
            "src": str(src.relative_to(ROOT)),
            "hash": src_hash,
            "maxSide": max_side,
            "quality": quality,
            "method": args.method,
        }
        entries[key] = entry
        prev = manifest.get(key)
        unchanged = (
            not args.force
            and dst.exists()
            and dst.stat().st_size > 0
            and prev is not None
            and all(prev.get(k) == entry[k] for k in ("hash", "maxSide", "quality", "method"))
        )
        if unchanged:
            skipped.append({"src": str(src), "dst": str(dst), "before": src.stat().st_size, "after": dst.stat().st_size})
        else:
            tasks.append((str(src), str(dst), max_side, quality, args.method))

    if group == "wardrobe":
        manifest_path = WARDROBE_OUT / MANIFEST_NAME
        manifest = load_manifest(manifest_path)
        q = args.quality if args.quality is not None else DEFAULTS["wardrobe"]["quality"]
        for p in sorted(WARDROBE_SRC.glob("*.png")):
            consider(p, WARDROBE_OUT / f"{p.stem}.webp", "wardrobe", q)
    else:
        manifest_path = WORN_OUT / MANIFEST_NAME
        manifest = load_manifest(manifest_path)
        full_q = args.quality if args.quality is not None else DEFAULTS["worn"]["quality"]
        compact_q = args.quality if args.quality is not None else DEFAULTS["compact"]["quality"]
        for p in sorted(WORN_SRC.glob("*.png")):
            consider(p, WORN_OUT / f"{p.stem}.webp", "worn", full_q)
            consider(p, WORN_COMPACT_OUT / f"{p.stem}.webp", "compact", compact_q)
    return tasks, skipped, entries, manifest_path


def prune_stale(src_dir: Path, out_dirs: list[Path]) -> list[str]:
    expected = {f"{p.stem}.webp" for p in src_dir.glob("*.png")}
    removed: list[str] = []
    for out_dir in out_dirs:
        if not out_dir.exists():
            continue
        for f in sorted(out_dir.iterdir()):
            if not f.is_file():
                continue
            if f.name.endswith(".tmp") or (f.suffix == ".webp" and f.name not in expected):
                f.unlink()
                removed.append(str(f.relative_to(ROOT)))
    return removed


def run_group(group: str, args: argparse.Namespace, pool: ProcessPoolExecutor, hashes: dict[str, str]) -> dict:
    tasks, skipped, entries, manifest_path = plan_group(group, args, hashes)
    total = len(tasks) + len(skipped)
    if total == 0:
        print(f"[{group}] no source PNGs found")
        return {"before": 0, "after": 0, "converted": 0, "skipped": 0, "files": 0}
    t0 = time.time()
    results = list(skipped)
    done = 0
    for res in pool.map(convert_one, tasks, chunksize=1):
        results.append(res)
        done += 1
        if done % 25 == 0 or done == len(tasks):
            print(f"[{group}] converted {done}/{len(tasks)}", flush=True)
    converted = len(results) - len(skipped)
    before = sum(r["before"] for r in results)
    after = sum(r["after"] for r in results)
    if group == "wardrobe":
        removed = prune_stale(WARDROBE_SRC, [WARDROBE_OUT])
    else:
        removed = prune_stale(WORN_SRC, [WORN_OUT, WORN_COMPACT_OUT])
    save_manifest(manifest_path, entries)
    pct = (1 - after / before) * 100 if before else 0
    print(
        f"[{group}] {len(results)} outputs ({converted} converted, {len(skipped)} skipped) "
        f"{human(before)} -> {human(after)} ({pct:.1f}% smaller) in {time.time() - t0:.1f}s"
    )
    if removed:
        print(f"[{group}] removed {len(removed)} stale file(s): {', '.join(removed[:8])}"
              + (" ..." if len(removed) > 8 else ""))
    return {"before": before, "after": after, "converted": converted, "skipped": len(skipped), "files": len(results)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--only", choices=["wardrobe", "worn"], help="only optimize one asset group")
    parser.add_argument("--force", action="store_true", help="re-encode even when the WebP matches the manifest")
    parser.add_argument("--method", type=int, default=6, choices=range(0, 7), help="WebP encoder method (default 6)")
    parser.add_argument("--quality", type=int, default=None, help="override quality for every output")
    parser.add_argument("--jobs", type=int, default=min(8, os.cpu_count() or 1), help="parallel workers")
    args = parser.parse_args()

    groups = [args.only] if args.only else ["wardrobe", "worn"]
    for src in (WARDROBE_SRC, WORN_SRC):
        if not src.exists():
            print(f"error: missing source directory {src}", file=sys.stderr)
            return 1

    hashes: dict[str, str] = {}
    summary = {}
    with ProcessPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        for group in groups:
            summary[group] = run_group(group, args, pool, hashes)

    total_before = sum(s["before"] for s in summary.values())
    total_after = sum(s["after"] for s in summary.values())
    total_files = sum(s["files"] for s in summary.values())
    pct = (1 - total_after / total_before) * 100 if total_before else 0
    print(
        f"TOTAL: {total_files} WebP outputs, {human(total_before)} PNG -> {human(total_after)} WebP "
        f"({pct:.1f}% smaller)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
