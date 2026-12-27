# Wardrobed CLI

`wardrobed` puts the deterministic outfit engine in the terminal. It is read-only, needs no AI or network, and returns the same result for the same inputs every time. Every command prints human-readable text by default and JSON with `--json`.

It runs over the public demo's 18-piece procedural wardrobe and its constraint packs (`uniform`, `smart`, `casual`), with the same pretrained priors as the app.

## Install and run

```bash
npm install            # also builds dist-engine/wardrobed-engine.mjs via postinstall
npm run build:engine   # rebuild the engine bundle on demand
```

Run it without installing globally:

```bash
node bin/wardrobed.mjs <command> [options]
npm run cli -- <command> [options]
```

Or link the `wardrobed` binary once:

```bash
npm link
wardrobed --version
```

The CLI imports the bundled engine from `dist-engine/wardrobed-engine.mjs`. If the bundle is missing, the CLI builds it automatically before running.

## Commands

### `items`

List the demo wardrobe: id, name, category, colour, warmth and contexts (plus subcategory, uniform-safe roles, smart-casual flag and formality in the summary).

```bash
wardrobed items
wardrobed items --category layer
wardrobed items --clean --laundry 12,04
wardrobed items --category accessory --detail full --json
```

| Option | Description |
| --- | --- |
| `--category top\|bottom\|layer\|accessory` | Filter by category. |
| `--clean` | Exclude items listed in `--laundry`. |
| `--laundry <id,id>` | Item ids currently in laundry (comma-separated). |
| `--detail summary\|full` | `summary` (default) or full metadata (`note`, `tags`, `fit`, `fabric`, `pattern`, `style`, `neckline`, `quantity`, `useType`, `condition`, …). |
| `--json` | Machine-readable output. |

### `suggest`

Top outfits from the engine for a slot, day type and weather, with score, five-check scorecard, pieces and plain-English reasons.

```bash
wardrobed suggest --slot dress --day-type formal --weather cold
wardrobed suggest --slot home --day-type weekend --weather mild --limit 5 --json
wardrobed suggest --slot dress --day-type formal --weather cold --packs smart
```

| Option | Description |
| --- | --- |
| `--slot home\|dress\|out` | Required. `home` = casual pool, `dress` = dress-code slot, `out` = weekend casual pool. |
| `--day-type formal\|smart\|weekend` | Required. `formal` = Mon/Tue with the School uniform pack, `smart` = Wed–Fri with the School uniform pack, `weekend` = home/out. |
| `--weather cold\|mild\|warm` | Required. |
| `--limit <1-24>` | Number of outfits (default 3). |
| `--laundry <id,id>` | Item ids currently in laundry. |
| `--packs <id,id>` | Constraint packs to enable: `uniform` (School uniform), `smart` (Smart casual), `casual` (Casual). Defaults to all three, same as the app. |
| `--no-packs` | Disable every constraint pack (same as `--packs none`). |
| `--detail summary\|full` | `full` adds raw ids, palette, labelled `checkRows` and styling. |
| `--json` | Machine-readable output. |

Example human output:

```text
Wardrobed suggest — dress · formal · cold · packs: uniform, smart, casual (1 look)

1. White shirt + Navy trousers + Navy puffer + Navy tie
   Score 99/99 · Scorecard 22/25 · Pass
   Checks: Colour 5 · Style 4 · Weather 4 · Freshness 4 · Layers 5
   Pieces: 04 White shirt (top) · 15 Navy trousers (bottom) · 18 Navy puffer (layer) · 16 Navy tie (accessory)
   Why:
   - Matches the formal dress code: formal trousers, a collared shirt and a tie.
   - The white + navy pairing is a classic neutral base — clean and deliberate.
   ...
```

Example JSON (one outfit, trimmed):

```json
{
  "query": { "slot": "dress", "dayType": "formal", "weather": "cold", "limit": 2, "laundry": [], "packs": ["uniform", "smart", "casual"] },
  "count": 2,
  "outfits": [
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
  ]
}
```

### `score`

Score a manually picked outfit with `buildCustomOutfit`: score, five-check scorecard, pieces, reasons, warnings and errors.

```bash
wardrobed score --top 04 --bottom 15 --layer 18 --accessory 16 \
  --slot dress --day-type formal --weather cold
wardrobed score --top 04 --bottom 15 --inner vest \
  --slot dress --day-type smart --weather cold --json
```

| Option | Description |
| --- | --- |
| `--top <id>` | Required. Top item id. |
| `--bottom <id>` | Required. Bottom item id. |
| `--layer <id>` | Layer item id. Repeatable (`--layer 06 --layer 08`) or comma-separated (`--layer 06,08`); max 2, auto-ordered inner-to-outer. |
| `--accessory <id>` | Accessory (tie) item id. |
| `--inner thermal\|vest` | Hidden inner layer under the top. |
| `--slot`, `--day-type`, `--weather` | Required. |
| `--laundry <id,id>` | Item ids currently in laundry. |
| `--packs <id,id>` / `--no-packs` | Constraint packs to enable (default all three) or none. |
| `--detail summary\|full` | `full` adds `palette`, `checkRows`, raw ids, `inner`, `custom`, `styling`. |
| `--json` | Machine-readable output. |

`warnings` are style or dress-code mismatches (the outfit still scores). `errors` mean the outfit could not be built — unknown item id, wrong category, duplicate, laundry item, more than 2 layers, or a layer-sanity violation. A well-formed request with engine errors still exits `0`; check `valid` (or `errors.length`).

### `explain`

Same flags as `score`. Returns the plain-English reasons plus the five-check breakdown: what each check measures, its 1–5 score, a `pass` / `below-bar` verdict and why it scored that way.

```bash
wardrobed explain --top 04 --bottom 15 --layer 18 --accessory 16 \
  --slot dress --day-type formal --weather cold
```

```text
Five-check breakdown:
1. Colour — 5/5 (pass)
   Measures: curated colour pair + colour theory + pattern balance
   Curated colour pair, colour theory and pattern balance all line up.
2. Style — 4/5 (pass)
   Measures: silhouette and fabric affinity + slot fit
   Style and slot fit work well together.
...
```

### `plan`

Plan the next days as home + dress (weekdays) or home + out (weekends) looks, rotating pieces to avoid repeats. 7 days = 14 slots. With no dress pack enabled (`--packs casual`, `--no-packs`, or `--packs` without `uniform`/`smart`) every day becomes a weekend day with home + out looks.

```bash
wardrobed plan --weather cold --days 7
wardrobed plan --weather mild --days 3 --start 2026-12-28 --json
wardrobed plan --weather cold --days 7 --start 2026-12-28 --packs smart
```

| Option | Description |
| --- | --- |
| `--weather cold\|mild\|warm` | Weather mode for every day (default `cold`). |
| `--days <1-7>` | Number of days from `--start` (default 7). |
| `--start <YYYY-MM-DD>` | First day (default today, Europe/London). |
| `--laundry <id,id>` | Item ids currently in laundry. |
| `--packs <id,id>` / `--no-packs` | Constraint packs to enable (default all three) or none. |
| `--detail summary\|full` | `full` adds raw ids, palette and labelled check rows per outfit. |
| `--json` | Machine-readable output. |

Each day lists `date`, `dayKey`, `day`, `dayType`, `dateLabel`, `isToday` and `slots` (`home` + `dress` on weekdays, `home` + `out` on weekends). Each slot has `{ slot, missing, outfit }` where `outfit` carries `title`, `score`, `total`, `pass`, `checks`, `pieces` and `reasons`.

### Constraint packs

The demo's constraint packs live in `src/lib/packs.ts`:

| Pack id | Name | Scope | What it governs |
| --- | --- | --- | --- |
| `uniform` | School uniform | Weekday dress-code slot | Formal and smart-casual day rules, ties on formal days, tie rules, uniform-safe pieces only, uniform layer rules, and the weekday schedule (Mon/Tue formal, Wed–Fri smart) |
| `smart` | Smart casual | Weekday dress-code slot (when `uniform` is off) | Smart tops, smart bottoms and smart layers; no ties; Mon–Fri smart, weekends off |
| `casual` | Casual | Home & out | No shirt with shorts, no layers over shorts, no joggers with smart tops, no hoodies with trousers, warmth cap, no ties at home or out, optional no-shorts-in-cold |

A rule is active when **any enabled pack** turns it on. The dress-code slot is governed by the highest-priority enabled dress pack (`uniform` → `smart` → none). Defaults to all three packs enabled, same as the app. `--packs smart` turns the School uniform pack off, so the dress-code slot becomes smart casual and formal days drop ties; `--no-packs` turns everything off, so every day is a weekend day and `suggest --slot dress` returns no outfits (manual `score` still works and warns that no dress-code pack is active).

### `mcp`

Start the MCP server over stdio (same as `node mcp/server.mjs`). See [docs/mcp.md](mcp.md).

### `help` and `--version`

```bash
wardrobed help
wardrobed help suggest
wardrobed --version
```

## Exit codes and errors

| Code | Meaning |
| --- | --- |
| `0` | Success (including `score` results where `valid` is `false`). |
| `2` | Invalid usage or input (unknown command/flag, missing required flag, invalid enum, unknown pack id, unknown laundry id, bad date, out-of-range limit/days, conflicting `--packs`/`--no-packs`). |
| `1` | Unexpected failure. |

With `--json`, validation errors print `{"error": "...", "code": "VALIDATION", "details": [...]}` on stdout and the message on stderr.

## How the engine is bundled

`src/data/items.ts` uses Vite's `import.meta.glob` for item images, so it cannot be imported directly in Node. `scripts/build-engine.mjs` uses the repo's esbuild to bundle `src/lib/outfits.ts`, `src/data/items.ts`, `src/lib/packs.ts`, `src/lib/priors.ts`, `src/lib/learning.ts`, `src/lib/storage.ts` and `src/lib/date.ts` into a standalone ESM module at `dist-engine/wardrobed-engine.mjs`, stubbing `import.meta.glob` with `{}` exactly like `scripts/engine-check.mjs` does. The bundle is generated (gitignored) and rebuilt by `npm run build:engine`, `npm run build` and `postinstall`; the CLI, MCP server and API functions all import it, so they share one engine implementation with the app.

## HTTP API

The same engine is exposed as Vercel serverless functions under `api/` with CORS headers and input validation. See [docs/mcp.md](mcp.md#http-api) for the endpoint reference and curl examples.

## Tests

```bash
npm run check:cli    # scripts/cli-check.mjs — 63 CLI checks
npm run check:mcp    # scripts/mcp-check.mjs — 25 MCP stdio checks
npm run check:api    # scripts/api-check.mjs — 36 API handler checks
npm run check:surface
```
