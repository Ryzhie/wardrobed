# Wardrobed MCP server and HTTP API

Wardrobed exposes its deterministic outfit engine over two machine surfaces:

- **MCP server** (`mcp/server.mjs`) — five read-only tools over stdio for Claude Desktop, Cursor, or any MCP client.
- **HTTP API** (`api/*.js`) — Vercel serverless functions returning the same JSON, with CORS and input validation.

Both wrap the same bundled demo engine as the CLI (`dist-engine/wardrobed-engine.mjs`): the 18-piece procedural wardrobe, the constraint packs from `src/lib/packs.ts` and the pretrained priors from `src/lib/priors.ts`. No AI, no network, no paid APIs; same inputs always give the same output.

## Install and build

```bash
npm install            # installs @modelcontextprotocol/sdk + zod, builds the engine bundle via postinstall
npm run build:engine   # rebuild dist-engine/wardrobed-engine.mjs on demand
```

The MCP server and CLI rebuild the engine bundle automatically if it is missing. On Vercel, `npm run build` runs `scripts/build-engine.mjs` before the functions are bundled.

## MCP server

```bash
node mcp/server.mjs          # direct
npm run mcp                  # same
node bin/wardrobed.mjs mcp   # same, through the CLI
```

The server speaks MCP over stdio (newline-delimited JSON-RPC). Nothing except protocol messages is written to stdout; diagnostics go to stderr.

### Client configuration

Claude Desktop (`claude_desktop_config.json`), Cursor (`.cursor/mcp.json`) or any stdio MCP client:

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

### Server instructions

The server sends this instructions string during `initialize`:

> Wardrobed is a deterministic, rule-based outfit engine for the 18-piece public demo wardrobe (no AI, no network, no paid APIs). Same inputs always give the same output.
>
> Concepts:
> - slot: "home" (casual pool), "dress" (dress-code slot: At school with the School uniform pack, Smart casual with the Smart casual pack, or no dress picks when both are off), "out" (weekend casual pool).
> - dayType: "formal" (Mon/Tue with the School uniform pack: white shirt + formal trousers + tie), "smart" (Wed-Fri with the School uniform pack: smart trousers + collared shirt or jumper), "weekend" (home/out).
> - weather: "cold" | "mild" | "warm" — drives warmth and layer choice.
> - packs: constraint packs from src/lib/packs.ts — "uniform" (School uniform), "smart" (Smart casual), "casual" (Casual). All three are enabled by default (same as the app); pass packs: ["smart"] to choose a subset or packs: [] for none.
> - Item ids are strings like "04", "15", "18", "16".
>
> Five-check scorecard: every outfit is scored 1-5 on colour, style, weather, freshness and layers (total out of 25; pass when every check is 4 or above). The overall outfit score is 0-99.
>
> All tools are read-only. Responses are compact JSON by default; pass detail="full" when you need raw ids, palette, labelled check rows or full item metadata. Use wardrobed_suggest_outfits for "what should I wear", wardrobed_score_outfit or wardrobed_explain_outfit for "does this work / why", wardrobed_plan_week for a multi-day plan, and wardrobed_list_items to look up item ids.

### Tools

All five tools are annotated `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`. Inputs are validated with zod schemas (surfaced as JSON Schema in `tools/list`).

#### `wardrobed_list_items`

List the 18-piece demo wardrobe. Summary returns `id`, `name`, `shortName`, `category`, `subcategory`, `color`, `colorLabel`, `warmth`, `contexts`, `uniform` (uniform-safe roles), `smartCasual` and `formality`.

| Input | Type | Description |
| --- | --- | --- |
| `category` | `"top" \| "bottom" \| "layer" \| "accessory"` (optional) | Filter by category. |
| `clean` | boolean (optional, default `false`) | Exclude items listed in `laundry`. |
| `laundry` | string[] or comma-separated string (optional) | Item ids currently in laundry. |
| `detail` | `"summary" \| "full"` (optional, default `"summary"`) | `full` adds `note`, `tags`, `fit`, `fabric`, `pattern`, `style`, `neckline`, `quantity`, `useType`, `condition`, … |

```json
{ "name": "wardrobed_list_items", "arguments": { "category": "layer", "clean": true, "laundry": ["12", "04"] } }
```

Returns `{ count, total, physicalPieces, filters, items }`.

#### `wardrobed_suggest_outfits`

Rank the best outfits for a slot, day type and weather.

| Input | Type | Description |
| --- | --- | --- |
| `slot` | `"home" \| "dress" \| "out"` (required) | Outfit slot. |
| `dayType` | `"formal" \| "smart" \| "weekend"` (required) | Day type. |
| `weather` | `"cold" \| "mild" \| "warm"` (required) | Weather mode. |
| `limit` | integer 1–24 (optional, default 3) | Number of outfits. |
| `laundry` | string[] or string (optional) | Item ids currently in laundry. |
| `packs` | `("uniform" \| "smart" \| "casual")[]` (optional) | Constraint packs to enable. Omit for all three (same as the app); pass `[]` for none. |
| `detail` | `"summary" \| "full"` (optional) | `full` adds raw ids, palette, labelled `checkRows`, styling. |

```json
{ "name": "wardrobed_suggest_outfits", "arguments": { "slot": "dress", "dayType": "formal", "weather": "cold", "limit": 3 } }
```

Returns `{ query, count, outfits }`. `query.packs` lists the enabled pack ids. Each outfit:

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

#### `wardrobed_score_outfit`

Score a manually picked outfit with `buildCustomOutfit`.

| Input | Type | Description |
| --- | --- | --- |
| `top` | string (required) | Top item id. |
| `bottom` | string (required) | Bottom item id. |
| `layers` | string[] (optional) | Layer ids inner-to-outer, max 2. |
| `accessory` | string (optional) | Accessory (tie) item id. |
| `inner` | `"thermal" \| "vest"` (optional) | Hidden inner layer. |
| `slot`, `dayType`, `weather` | enums (required) | As above. |
| `laundry` | string[] or string (optional) | Item ids currently in laundry. |
| `packs` | pack id array (optional) | Constraint packs to enable; omit for all three, `[]` for none. |
| `detail` | `"summary" \| "full"` (optional) | Full outfit fields. |

```json
{
  "name": "wardrobed_score_outfit",
  "arguments": {
    "top": "04", "bottom": "15", "layers": ["18"], "accessory": "16",
    "slot": "dress", "dayType": "formal", "weather": "cold"
  }
}
```

Returns `{ valid, score, total, pass, checks, pieces, reasons, warnings, errors, outfit, query }`. Unknown item ids come back as `valid: false` with `errors: ["Top item 99 was not found."]` (a normal tool result, not a protocol error). `warnings` are style/dress-code mismatches; `errors` are hard failures (missing/invalid piece, duplicate, laundry item, more than 2 layers, layer-sanity violation).

#### `wardrobed_plan_week`

Plan upcoming days as home + dress (weekdays) or home + out (weekends) looks, rotating pieces to avoid repeats. 7 days = 14 slots. With no dress pack enabled (`packs` without `"uniform"` and `"smart"`) every day is a weekend day.

| Input | Type | Description |
| --- | --- | --- |
| `weather` | `"cold" \| "mild" \| "warm"` (optional, default `"cold"`) | Weather mode for every day. |
| `days` | integer 1–7 (optional, default 7) | Number of days from `start`. |
| `start` | `YYYY-MM-DD` (optional) | First day (default today, Europe/London). |
| `laundry` | string[] or string (optional) | Item ids currently in laundry. |
| `packs` | pack id array (optional) | Constraint packs to enable; omit for all three, `[]` for none. |
| `detail` | `"summary" \| "full"` (optional) | Full outfit fields per slot. |

```json
{ "name": "wardrobed_plan_week", "arguments": { "weather": "cold", "days": 7, "start": "2026-12-28" } }
```

Returns `{ query, weather, dayCount, slotCount, plannedCount, missing, days }`. Each day has `date`, `dayKey`, `day`, `short`, `dayType`, `dateLabel`, `isToday` and `slots: [{ slot, missing, outfit }]`.

#### `wardrobed_explain_outfit`

Same inputs as `wardrobed_score_outfit` (including `packs`). Returns the plain-English reasons plus the five-check breakdown:

```json
{
  "valid": true,
  "score": 99,
  "total": 22,
  "pass": true,
  "checks": [
    {
      "key": "colour",
      "label": "Colour",
      "score": 5,
      "verdict": "pass",
      "measures": "curated colour pair + colour theory + pattern balance",
      "explanation": "Curated colour pair, colour theory and pattern balance all line up."
    }
  ],
  "reasons": ["..."],
  "warnings": [],
  "errors": [],
  "pieces": ["..."],
  "outfit": { "...": "serialized outfit" }
}
```

### Constraint packs

| Pack id | Name | Scope | What it governs |
| --- | --- | --- | --- |
| `uniform` | School uniform | Weekday dress-code slot | Formal and smart-casual day rules, ties on formal days, tie rules, uniform-safe pieces only, uniform layer rules, and the weekday schedule (Mon/Tue formal, Wed–Fri smart) |
| `smart` | Smart casual | Weekday dress-code slot (when `uniform` is off) | Smart tops, smart bottoms and smart layers; no ties; Mon–Fri smart, weekends off |
| `casual` | Casual | Home & out | No shirt with shorts, no layers over shorts, no joggers with smart tops, no hoodies with trousers, warmth cap, no ties at home or out, optional no-shorts-in-cold |

A rule is active when **any enabled pack** turns it on. The dress-code slot is governed by the highest-priority enabled dress pack (`uniform` → `smart` → none). All three packs are enabled by default, same as the app. Pass `packs: ["smart"]` to turn the School uniform pack off (the dress-code slot becomes smart casual and formal days drop ties), or `packs: []` for none (every day is a weekend day; `slot: "dress"` suggestions return no outfits, while manual scoring still works and warns that no dress-code pack is active).

### Token efficiency

Responses are compact JSON (no pretty-printing). Summary mode is the default; `detail: "full"` adds raw ids, palette, labelled check rows and full item metadata only when asked. For one formal dress-code outfit, the summary response is ~1.1 KB and the full response ~1.6 KB; `wardrobed_list_items` summary omits `note` and `tags` (the two largest fields) unless `detail: "full"`.

### Errors

- Invalid arguments (bad enum, missing required field, unknown pack id) → tool result with `isError: true` and the SDK validation message.
- Unknown tool → tool result with `isError: true` and `Tool <name> not found`.
- Engine-level errors (unknown item id in `score`/`explain`) → normal tool result with `valid: false` and `errors`.

## HTTP API

Vercel serverless functions under `api/`:

| File | Endpoint | Params (GET query or POST JSON body) |
| --- | --- | --- |
| `api/index.js` | `GET /api` | none — endpoint index + engine info (including pack ids) |
| `api/items.js` | `GET /api/items` | `category`, `clean`, `laundry`, `detail` |
| `api/suggest.js` | `GET /api/suggest` | `slot`, `dayType` (or `day-type`), `weather`, `limit`, `laundry`, `packs`, `detail` |
| `api/score.js` | `GET /api/score` | `top`, `bottom`, `layers` (or `layer`), `accessory`, `inner`, `slot`, `dayType`, `weather`, `laundry`, `packs`, `detail` |
| `api/explain.js` | `GET /api/explain` | same as `/api/score` |
| `api/plan.js` | `GET /api/plan` | `weather`, `days`, `start`, `laundry`, `packs`, `detail` |

- **Packs**: `packs` is a comma-separated list of pack ids (`uniform,smart,casual`), `none`, or an array in a POST body. Omit it for all three enabled (same as the app). Unknown pack ids return `400` with `{ "error": "...", "details": [...] }`.
- **CORS**: every response (including errors and `OPTIONS`) carries `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, `Access-Control-Allow-Headers: Content-Type`, `Access-Control-Max-Age: 86400`. `OPTIONS` returns `204`.
- **Methods**: `GET` (query params) and `POST` (JSON body; query params are merged, body wins). Anything else returns `405` with an `Allow` header.
- **Validation**: enums, integer ranges, ISO dates, pack ids and laundry ids are validated; invalid input returns `400` with `{ "error": "...", "details": [...] }`. Unknown item ids in `score`/`explain` are engine errors in a `200` payload (`valid: false`, `errors: [...]`), matching the CLI and MCP.
- **Caching**: `Cache-Control: no-store`; responses are deterministic so a CDN cache can be added later if wanted.
- **Auth**: none — the public demo has no password lock, so `/api/*` is reachable directly.

### Examples

```bash
curl "http://127.0.0.1:5180/api/items?category=layer&detail=summary"

curl "http://127.0.0.1:5180/api/suggest?slot=dress&dayType=formal&weather=cold&limit=2"

curl "http://127.0.0.1:5180/api/suggest?slot=dress&dayType=formal&weather=cold&packs=smart"

curl "http://127.0.0.1:5180/api/score?top=04&bottom=15&layers=18&accessory=16&slot=dress&dayType=formal&weather=cold"

curl -X POST http://127.0.0.1:5180/api/score \
  -H 'content-type: application/json' \
  -d '{"top":"04","bottom":"15","layers":["18"],"accessory":"16","inner":"thermal","slot":"dress","dayType":"formal","weather":"cold"}'

curl "http://127.0.0.1:5180/api/explain?top=04&bottom=15&layers=18&accessory=16&slot=dress&dayType=formal&weather=cold"

curl "http://127.0.0.1:5180/api/plan?weather=cold&days=7&start=2026-12-28&packs=smart"
```

Local testing without Vercel: `scripts/api-check.mjs` imports each handler with mock `(req, res)` objects and asserts payloads, CORS, validation and error paths.

## How the engine is bundled

`src/data/items.ts` uses Vite's `import.meta.glob` for item images, which plain Node cannot evaluate. `scripts/build-engine.mjs` bundles `src/lib/outfits.ts`, `src/data/items.ts`, `src/lib/packs.ts`, `src/lib/priors.ts`, `src/lib/learning.ts`, `src/lib/storage.ts` and `src/lib/date.ts` with esbuild into `dist-engine/wardrobed-engine.mjs` (standalone ESM, `platform: "neutral"`, no Node built-ins), replacing the `import.meta.glob(...)` call with `({} as Record<string, string>)` exactly like `scripts/engine-check.mjs`. The script fails loudly if the stub no longer matches, sanity-checks the bundle after writing, and is wired into `npm run build:engine`, `npm run build` and `postinstall` (`--if-possible` so production installs without esbuild do not fail). `dist-engine/` is gitignored and regenerated on install/build.

`lib/core.mjs` wraps the bundle with validation, constraint-pack resolution and serialisation; `lib/http.mjs` adds CORS/body parsing for `api/*.js`; `bin/wardrobed.mjs` and `mcp/server.mjs` are thin surfaces over `lib/core.mjs`.

## Tests

```bash
npm run check:mcp    # scripts/mcp-check.mjs — spawns the server, initialize + tools/list + every tool
npm run check:api    # scripts/api-check.mjs — imports api/*.js with mock req/res
npm run check:cli    # scripts/cli-check.mjs — runs bin/wardrobed.mjs end to end
npm run check:surface
```
