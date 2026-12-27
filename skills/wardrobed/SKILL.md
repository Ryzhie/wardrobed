---
name: wardrobed
description: Use Wardrobed's deterministic outfit engine to list wardrobe items, suggest outfits, score or explain a look, and plan a week. Use when asked what to wear, whether an outfit works, what is in the wardrobe, or to plan outfits for the week.
---

# Wardrobed

Wardrobed is a deterministic, rule-based outfit engine for the 18-piece public demo wardrobe (18 physical pieces, 2 ties). No AI, no network, no paid APIs — the same inputs always give the same output. It is exposed three ways: a CLI, an MCP server, and a read-only HTTP API.

The demo wardrobe is procedural and data-free: 6 tops, 6 bottoms, 4 layers and 2 ties, with constraint packs that model different dress codes. The engine also ships a small pretrained learning profile so a fresh run already looks styled.

## When to use it

- "What should I wear at home / to school / out today?" → `suggest` or `wardrobed_suggest_outfits`.
- "Does this outfit work? Why?" → `score` / `explain` or `wardrobed_score_outfit` / `wardrobed_explain_outfit`.
- "Plan my week." → `plan` or `wardrobed_plan_week`.
- "What layers / tops / ties do I have that are clean?" → `items` or `wardrobed_list_items`.
- Any question about colour pairing, dress code, constraint packs, warmth, layers, freshness or the five-check scorecard.

Do not use it for shopping, photos, weather forecasts or anything that writes to the wardrobe — the tools are read-only.

## Concepts

| Field | Values | Meaning |
| --- | --- | --- |
| `slot` | `home`, `dress`, `out` | `home` = casual pool; `dress` = dress-code slot (At school with the School uniform pack, Smart casual with the Smart casual pack, or no dress picks when both dress packs are off); `out` = weekend casual pool. |
| `dayType` | `formal`, `smart`, `weekend` | `formal` = Mon/Tue with the School uniform pack (white shirt + formal trousers + tie); `smart` = Wed–Fri with the School uniform pack (smart trousers + collared shirt/jumper); `weekend` = home/out. |
| `weather` | `cold`, `mild`, `warm` | Drives warmth, layers and inner-layer choice. |
| `category` | `top`, `bottom`, `layer`, `accessory` | Wardrobe categories. |
| `inner` | `thermal`, `vest` | Hidden inner layer under the top (manual scoring only). |
| `packs` | `uniform`, `smart`, `casual` | Constraint packs to enable. Defaults to all three (same as the app); pass a subset or none. |
| item ids | `"01"`…`"18"` | Strings, not numbers. |

### Constraint packs

| Pack id | Name | Scope | What it governs |
| --- | --- | --- | --- |
| `uniform` | School uniform | Weekday dress-code slot | Formal and smart-casual day rules, ties on formal days, tie rules, uniform-safe pieces only, uniform layer rules, and the weekday schedule (Mon/Tue formal, Wed–Fri smart) |
| `smart` | Smart casual | Weekday dress-code slot (when `uniform` is off) | Smart tops, smart bottoms and smart layers; no ties; Mon–Fri smart, weekends off |
| `casual` | Casual | Home & out | No shirt with shorts, no layers over shorts, no joggers with smart tops, no hoodies with trousers, warmth cap, no ties at home or out, optional no-shorts-in-cold |

A rule is active when **any enabled pack** turns it on. The dress-code slot is governed by the highest-priority enabled dress pack (`uniform` → `smart` → none). Turn both dress packs off and every day becomes a weekend day with home + out looks; `slot: "dress"` then returns no suggestions (manual scoring still works and warns that no dress-code pack is active).

## Five-check scorecard

Every outfit is scored 1–5 on five checks. Total is out of 25; **Pass** when every check is 4 or above. The overall outfit score is 0–99.

| # | Check | What it measures |
| --- | --- | --- |
| 1 | Colour | Curated colour pair + colour theory + pattern balance |
| 2 | Style | Silhouette/fabric affinity + slot fit |
| 3 | Weather | Warmth fit + layer fit + accessory fit, normalised by weather mode |
| 4 | Freshness | How recently worn + re-wear bonus − rotation penalty |
| 5 | Layers | Layer harmony + weather fit, or inner-layer / no-layer suitability |

`warnings` are style or dress-code mismatches (the outfit still scores). `errors` mean the outfit could not be built (missing/invalid piece, duplicate, laundry item, layer-sanity violation, more than 2 layers).

## CLI

Run from the repo root (or `npm link` once to get `wardrobed` on PATH):

```bash
node bin/wardrobed.mjs <command> [options] [--json]
npm run cli -- <command> [options] [--json]
```

Every command supports `--json` for machine output; the default is human-readable text.

| Command | What it does |
| --- | --- |
| `items [--category top\|bottom\|layer\|accessory] [--clean] [--laundry id,id] [--detail summary\|full]` | List the 18-piece demo wardrobe (id, name, category, colour, warmth, contexts). |
| `suggest --slot home\|dress\|out --day-type formal\|smart\|weekend --weather cold\|mild\|warm [--limit 1-24] [--laundry id,id] [--packs id,id] [--no-packs] [--detail summary\|full]` | Top outfits with score, five-check scorecard, pieces and reasons. |
| `score --top <id> --bottom <id> [--layer <id> ...] [--accessory <id>] [--inner thermal\|vest] --slot ... --day-type ... --weather ... [--packs id,id] [--no-packs]` | `buildCustomOutfit` result: score, checks, warnings, errors, reasons. |
| `explain --top <id> --bottom <id> ...` (same flags as `score`) | Plain-English reasons + five-check breakdown (what each check measures and why it scored that way). |
| `plan [--weather cold\|mild\|warm] [--days 1-7] [--start YYYY-MM-DD] [--packs id,id] [--no-packs]` | Week plan: 7 days = 14 slots (home + dress on weekdays, home + out on weekends). |
| `mcp` | Start the MCP server over stdio. |
| `help [command]`, `--version` | Help and version. |

`--layer` is repeatable (`--layer 06 --layer 08`) or comma-separated (`--layer 06,08`); layers are auto-ordered inner-to-outer. `--laundry` takes comma-separated ids. `--packs` takes comma-separated pack ids (`uniform`, `smart`, `casual`); `--no-packs` disables every pack (same as `--packs none`). Defaults to all three packs enabled, same as the app.

### Examples

```bash
# What to wear to school on a formal cold day (default packs)
node bin/wardrobed.mjs suggest --slot dress --day-type formal --weather cold --limit 3

# Score a manual look (white shirt, navy trousers, navy puffer, navy tie)
node bin/wardrobed.mjs score --top 04 --bottom 15 --layer 18 --accessory 16 \
  --slot dress --day-type formal --weather cold --json

# Explain why a look works, with the five-check breakdown
node bin/wardrobed.mjs explain --top 04 --bottom 15 --layer 18 --accessory 16 \
  --slot dress --day-type formal --weather cold

# Plan next week starting Monday 28 Dec 2026, cold weather
node bin/wardrobed.mjs plan --weather cold --days 7 --start 2026-12-28 --json

# Smart casual only: turn the School uniform pack off
node bin/wardrobed.mjs suggest --slot dress --day-type formal --weather cold --packs smart

# No constraint packs: every day is a weekend day
node bin/wardrobed.mjs plan --weather cold --days 7 --start 2026-12-28 --no-packs

# Clean layers only, when 12 and 04 are in the wash
node bin/wardrobed.mjs items --category layer --clean --laundry 12,04
```

Exit codes: `0` success (including `score` results with `errors` — check `valid`), `2` invalid usage/input, `1` unexpected failure. With `--json`, errors print `{"error": "...", "details": [...]}` on stdout and the message on stderr.

## MCP server

```bash
node mcp/server.mjs        # or: node bin/wardrobed.mjs mcp
```

Client config (Claude Desktop, Cursor, or any MCP stdio client):

```json
{
  "mcpServers": {
    "wardrobed": {
      "command": "node",
      "args": ["/absolute/path/to/wardrobed-public/mcp/server.mjs"]
    }
  }
}
```

Tools (all read-only, compact JSON by default, `detail: "full"` on demand):

| Tool | Inputs | Returns |
| --- | --- | --- |
| `wardrobed_list_items` | `category?`, `clean?`, `laundry?`, `detail?` | `{count, total, physicalPieces, filters, items}` |
| `wardrobed_suggest_outfits` | `slot`, `dayType`, `weather`, `limit?`, `laundry?`, `packs?`, `detail?` | `{query, count, outfits}` with score, checks, pieces, reasons |
| `wardrobed_score_outfit` | `top`, `bottom`, `layers?`, `accessory?`, `inner?`, `slot`, `dayType`, `weather`, `laundry?`, `packs?`, `detail?` | `{valid, score, total, pass, checks, pieces, reasons, warnings, errors, outfit}` |
| `wardrobed_plan_week` | `weather?`, `days?`, `start?`, `laundry?`, `packs?`, `detail?` | `{query, weather, dayCount, slotCount, plannedCount, missing, days}` |
| `wardrobed_explain_outfit` | same as `wardrobed_score_outfit` | `{valid, score, total, pass, checks: [{key, label, score, verdict, measures, explanation}], reasons, warnings, errors, outfit}` |

`packs` is an array of pack ids (`"uniform"`, `"smart"`, `"casual"`). Omit it for all three enabled; pass `[]` for none.

Example tool call:

```json
{
  "name": "wardrobed_suggest_outfits",
  "arguments": { "slot": "dress", "dayType": "formal", "weather": "cold", "limit": 3, "packs": ["uniform", "casual"] }
}
```

Summary outfit shape (token-efficient):

```json
{
  "rank": 1,
  "id": "dress-formal-04-15-18-16",
  "title": "White shirt + Navy trousers + Navy puffer + Navy tie",
  "score": 99,
  "total": 22,
  "pass": true,
  "checks": { "colour": 5, "style": 4, "weather": 4, "freshness": 4, "layers": 5 },
  "pieces": [
    { "id": "04", "name": "White shirt", "role": "top" },
    { "id": "15", "name": "Navy trousers", "role": "bottom" },
    { "id": "18", "name": "Navy puffer", "role": "layer" },
    { "id": "16", "name": "Navy tie", "role": "accessory" }
  ],
  "reasons": ["Matches the formal dress code: formal trousers, a collared shirt and a tie."]
}
```

## HTTP API

Vercel serverless functions under `api/` (read-only, CORS `*`, GET query params or POST JSON body):

| Endpoint | Params |
| --- | --- |
| `GET /api` | Endpoint index + engine info (including pack ids) |
| `GET /api/items` | `category`, `clean`, `laundry`, `detail` |
| `GET /api/suggest` | `slot`, `dayType`, `weather`, `limit`, `laundry`, `packs`, `detail` |
| `GET /api/score` | `top`, `bottom`, `layers`, `accessory`, `inner`, `slot`, `dayType`, `weather`, `laundry`, `packs`, `detail` |
| `GET /api/explain` | Same as `/api/score` |
| `GET /api/plan` | `weather`, `days`, `start`, `laundry`, `packs`, `detail` |

`packs` is a comma-separated list of pack ids (`uniform,smart,casual`), `none`, or an array in a POST body. Omit it for all packs enabled.

```bash
curl "http://127.0.0.1:5180/api/suggest?slot=dress&dayType=formal&weather=cold&limit=2"
curl "http://127.0.0.1:5180/api/suggest?slot=dress&dayType=formal&weather=cold&packs=smart"
curl -X POST http://127.0.0.1:5180/api/score \
  -H 'content-type: application/json' \
  -d '{"top":"04","bottom":"15","layers":["18"],"accessory":"16","slot":"dress","dayType":"formal","weather":"cold"}'
```

Errors return `{"error": "...", "details": [...]}` with status 400 (validation), 405 (method) or 500.

## Notes

- The engine is bundled into `dist-engine/wardrobed-engine.mjs` by `npm run build:engine` (also run by `npm run build` and `postinstall`); the CLI and MCP server rebuild it automatically if it is missing.
- `plan` accepts 1–7 days; 7 days = 14 slots. `start` defaults to today in Europe/London.
- `suggest` and `score` are date-independent when no wear history is supplied; `plan` depends on `start` for weekday types.
- Full docs: `docs/cli.md` and `docs/mcp.md`.
