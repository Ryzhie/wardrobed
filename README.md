# Wardrobed — public demo

**An outfit studio that shows its work.** A clean wardrobe, a deterministic stylist with visible rules, toggleable constraint packs, laundry tracking, weekly planning, a travel capsule planner, a gap analyzer + wishlist sandbox and shareable "Why this works" look cards (PNG export + URL-encoded looks) — running entirely in the browser with zero setup and no account.

[**Live demo → wardrobed-demo.vercel.app**](https://wardrobed-demo.vercel.app)

![Wardrobed Today view](docs/screenshots/today.jpg)

## What this is

Wardrobed is a personal wardrobe app rebuilt as a **public, data-free demo**. Everything you see is generated for this repo:

- **18-piece procedural wardrobe** — flat-lay garments drawn from scratch with PIL + numpy (`scripts/make_demo_wardrobe.py`), then projected onto a wooden mannequin as worn sprites (`scripts/make_worn_sprites.py`). No photos, no personal data.
- **Constraint packs** — School uniform, Smart casual and Casual. Each pack owns a set of rules; toggle a whole pack or a single rule and the stylist adapts immediately.
- **Deterministic stylist** — colour theory, silhouette/fabric affinity, weather fit, freshness and rotation scoring. No LLM in the loop, no network call, same inputs → same picks.
- **Pretrained priors** — a brand-new visitor gets good looks straight away from a small learning profile; your own picks, edits, shuffles and wears gradually take over.
- **Travel capsule planner** — a deterministic packing planner for 1–14 day trips: day-by-day looks, a packing checklist with persisted ticks, a re-wear plan, a suitcase summary and weather/warning notes. It follows the active constraint packs: the dress slot uses School uniform rules, becomes Smart casual when uniform is off, or disappears when both dress packs are off.
- **Gap analyzer + wishlist sandbox** — "What to add next" ranks missing pieces by the exact number of new outfits they unlock, "Orphan pieces" styles barely-worn pieces, and the wishlist sandbox lets you try a hypothetical piece, save it and convert it into a real wardrobe item. Deterministic, local and AI-free.
- **Shareable look cards** — every look card (and its scorecard) has a **Share** action that renders a designed 1080×1350 PNG card in the browser (mannequin, title, five-check scorecard with dots, total /25 and Pass badge, palette, slot/day/weather, reasons and the Wardrobed wordmark) and encodes the whole look into a URL-safe `?look=...` link. Opening the link shows a read-only shared look page with a CTA to open the demo — no account, no backend, no AI. Unknown item ids fall back to the encoded names/colours; broken links show a friendly state.
- **Optional BYOK AI** — bring your own OpenAI / OpenRouter / Anthropic / OpenAI-compatible key for garment auto-tagging and outfit captions. The key lives in `localStorage` only and requests go straight from your browser to the provider.
- **Local-first** — wardrobe edits, wishlist, laundry, plan, learning, trip setup and packing checklist and AI settings are saved in `localStorage`. There is no backend.

## Screenshots

| Week planner | Wardrobe |
| --- | --- |
| ![Week view](docs/screenshots/week.jpg) | ![Wardrobe view](docs/screenshots/wardrobe.jpg) |

| Insights | Rules & settings |
| --- | --- |
| ![Insights view](docs/screenshots/insights.jpg) | ![Rules and settings drawer](docs/screenshots/settings.jpg) |

| Outfit editor | Add item (background removal + colour detection) |
| --- | --- |
| ![Outfit editor](docs/screenshots/editor.jpg) | ![Add item modal](docs/screenshots/add-item.jpg) |

| Smart casual pack (uniform off) | Mobile |
| --- | --- |
| ![Today view with the Smart casual pack](docs/screenshots/smart-casual.jpg) | ![Mobile Today view](docs/screenshots/mobile-today.jpg) |

| Gap analyzer — What to add next | Wishlist sandbox |
| --- | --- |
| ![Gap analyzer](docs/screenshots/insights-gaps.jpg) | ![Wishlist sandbox](docs/screenshots/wishlist-sandbox.jpg) |

| Saved wishlist | Orphan pieces (warm weather) |
| --- | --- |
| ![Saved wishlist](docs/screenshots/wishlist-saved.jpg) | ![Orphan pieces in warm weather](docs/screenshots/orphans-warm.jpg) |

| Orphan pieces (wash day) | Mobile saved wishlist |
| --- | --- |
| ![Orphan pieces on a wash day](docs/screenshots/orphans-washday.jpg) | ![Mobile saved wishlist](docs/screenshots/mobile-wishlist-saved.jpg) |

| Mobile gap analyzer | Mobile wishlist sandbox |
| --- | --- |
| ![Mobile gap analyzer](docs/screenshots/mobile-insights-gaps.jpg) | ![Mobile wishlist sandbox](docs/screenshots/mobile-wishlist-sandbox.jpg) |

| Mobile wishlist result | Mobile orphan pieces |
| --- | --- |
| ![Mobile wishlist result](docs/screenshots/mobile-wishlist-result.jpg) | ![Mobile orphan pieces](docs/screenshots/mobile-orphans.jpg) |

| Travel capsule planner | Day-by-day looks |
| --- | --- |
| ![Travel capsule planner](docs/screenshots/travel-planner.jpg) | ![Travel planner day cards](docs/screenshots/travel-planner-days.jpg) |

| Packing checklist | Re-wear plan + suitcase summary |
| --- | --- |
| ![Travel packing checklist](docs/screenshots/travel-planner-packing.jpg) | ![Travel suitcase summary](docs/screenshots/travel-planner-suitcase.jpg) |

| Week header entry point | Mobile travel planner |
| --- | --- |
| ![Week header Travel capsule button](docs/screenshots/week-travel-button.jpg) | ![Mobile travel planner](docs/screenshots/mobile-travel-planner.jpg) |

| Mobile packing checklist | Mobile suitcase summary |
| --- | --- |
| ![Mobile travel packing checklist](docs/screenshots/mobile-travel-planner-packing.jpg) | ![Mobile travel suitcase summary](docs/screenshots/mobile-travel-planner-suitcase.jpg) |

| Mobile Week entry point |
| --- |
| ![Mobile Week Travel capsule button](docs/screenshots/mobile-week-travel-button.jpg) |

| Share sheet (PNG card + look link) | Exported 1080×1350 card |
| --- | --- |
| ![Share sheet with rendered card preview](docs/screenshots/share-modal.jpg) | ![Exported share card PNG](docs/screenshots/share-card.png) |

| Read-only shared look page | Broken look link |
| --- | --- |
| ![Read-only shared look page](docs/screenshots/shared-look.jpg) | ![Broken look link state](docs/screenshots/share-broken.jpg) |

| Mobile share sheet | Mobile shared look |
| --- | --- |
| ![Mobile share sheet](docs/screenshots/mobile-share-sheet.jpg) | ![Mobile shared look](docs/screenshots/mobile-shared-look.jpg) |

## Features

### Today
Two looks a day — **home** plus a second slot that depends on the active dress-code pack: **At school** (School uniform), **Smart casual** (Smart casual), or **Out & about** on weekends. Each look card shows the mannequin, score, five-check scorecard (colour, style, weather, freshness, layers), palette and a plain-English "Why this works" breakdown. Shuffle, edit, style, save to week, **Share** (PNG card + look link), save as preset, log a wear or send to laundry.

### Week
Plan the week ahead in one tap. The planner rotates pieces, avoids repeating the same look, respects the weekday schedule and only uses clean items. Re-plan or shuffle individual slots, or open the editor to pick your own. The **Travel capsule** button in the header opens the packing planner.

### Travel capsule
A deterministic packing planner for 1–14 day trips: pick a trip name, days, weather (Cold / Mild / Warm), occasions (Casual / Smart / Mixed / Formal), luggage size (Personal item 8 pieces / Carry-on 14 / Checked bag 22 / Unlimited) and whether pieces can be re-worn. It builds day-by-day looks on the mannequin (one look a day for casual/smart, a day look plus an evening look for mixed/formal), each scored by the same engine with its five-check scorecard and reasons, then a packing checklist with persisted ticks and a “why it earns its place” line per piece, a re-wear plan with day chips, a suitcase summary with category targets and a fits/tight/over verdict, and weather-fit notes plus warnings (cold with no warm layer, not enough clean tops or bottoms for the trip length, formal without a tie, over the luggage limit, no dress-code pack active). The planner is pack-aware: with **School uniform** on, dress-slot looks follow the uniform rules (ties on formal evenings); with uniform off and **Smart casual** on, the dress slot becomes smart casual with no ties; with both dress packs off, the dress slot disappears and the planner says so. **Copy checklist** copies a plain-text checklist, **Save to week** drops the trip looks into the next seven days, and **Reset** returns to the default 5-day carry-on. Open it from the sidebar “Travel capsule” card or the **Travel capsule** button in the Week header.

### Shareable look card
Every look card has a **Share** button in its actions row, and the scorecard inside "Why this works" has its own **Share** pill. Both open a share sheet with a rendered 1080×1350 card preview (mannequin, outfit title, five-check scorecard with dots, total /25 and Pass badge, palette, slot/day/weather, reasons and the Wardrobed wordmark), **Download PNG**, **Copy link** (clipboard + toast) and — on browsers that support the Web Share API with files — **Share…** to send the PNG directly; otherwise the action falls back to downloading. The look link encodes the whole look into a URL-safe base64 `?look=...` parameter (item ids plus names/colours/hex, score, checks, slot, day type, weather, inner layer, styling, palette, reasons and title). Opening it shows a read-only shared look page with the mannequin rendered from the demo items, the scorecard and reasons, and a CTA to open the demo. Unknown item ids fall back to the encoded names/colours; invalid or corrupt links show a friendly "This look link is broken." state. No account, no backend, no AI.

### Wardrobe
Search, filter by category, dress-code pool or use type, favourite pieces, toggle laundry, and open any piece for its full spec sheet (uniform roles, contexts, warmth, condition, combo count). Add new pieces with a photo: the app removes a plain background and detects the colour family in the browser — no API key needed.

### Insights
Wardrobe health at a glance: **What to add next** (the gap analyzer), **Orphan pieces — style it 3 ways**, laundry risk, active constraint packs, clean-look counts per slot, small moves that unlock more outfits, the most versatile pieces, tie rules, condition checks, palette breakdown and gaps.

### Rules & settings
- Toggle **School uniform**, **Smart casual** and **Casual** packs on or off.
- Toggle individual rules inside each pack (formal/smart day rules, ties on formal days, tie rules, uniform-safe only, uniform layer rules, smart-casual pieces only, no shirt with shorts, no layers over shorts, no joggers with smart tops, no hoodies with trousers, warmth cap, no ties at home or out, no shorts in cold weather).
- Edit the weekday schedule (click a day to cycle Formal → Smart casual → Weekend) and the warmth cap.
- Optional AI provider/key/model/base URL, stored locally, with a one-click remove.
- Reset local data.

## Constraint packs

Rules are grouped into packs so the app can model different dress codes without hard-coding one person's life:

| Pack | Scope | What it governs |
| --- | --- | --- |
| **School uniform** | Weekday dress-code slot | Formal and smart-casual day rules, ties on formal days, tie rules, uniform-safe pieces only, uniform layer rules, and the weekday schedule |
| **Smart casual** | Weekday dress-code slot (when School uniform is off) | Smart tops, smart bottoms and smart layers; no ties; Mon–Fri smart, weekends off |
| **Casual** | Home & out | No shirt with shorts, no layers over shorts, no joggers with smart tops, no hoodies with trousers, warmth cap, no ties at home or out, optional no-shorts-in-cold |

A rule is active when **any enabled pack** turns it on. The dress-code slot is governed by the highest-priority enabled dress pack (`School uniform` → `Smart casual` → none). Turn both dress packs off and every day becomes a weekend day with home + out looks — no school copy anywhere.

Try it in the demo: open **Rules & settings**, switch **School uniform** off, and Today becomes smart casual; switch **Casual** off and layers over shorts are allowed; turn **Ties on formal days** off and formal picks drop the tie.

## How the stylist works

The engine in `src/lib/outfits.ts` is a pure, deterministic scorer:

1. **Candidate sets** — filter clean items by slot, day type, weather and the active rules.
2. **Hard rules** — dress-code compatibility, layer sanity (max two visible layers, one midlayer + one outer layer, midlayer-weight tops take one outer layer), warmth cap, tie rules, shorts/joggers/hoodie rules.
3. **Scoring** — curated colour-pair affinity + colour-theory balance (60-30-10, neutrals, saturation, accent anchoring), pattern balance, silhouette/fabric affinity, slot fit, weather fit, freshness, rotation penalties, versatility bonus, small seeded jitter and the learning profile.
4. **Learning** — `src/lib/learning.ts` records wear/pick/edit/save/favourite/shuffle signals into item, pair, colour-pair, layer and category affinities. `src/lib/priors.ts` seeds a small pretrained profile so the first visit already looks styled; real signals decay and replace it.

The same engine powers Today, Week, the editor preview, presets and Insights, so scores and validity always agree.

## Gap analyzer and wishlist sandbox

Insights opens with **What to add next** — a deterministic gap analyzer that simulates adding a missing piece to your clean wardrobe and ranks the top 5 by the exact number of new valid outfits it unlocks ("+N new outfits"). Candidates come from a 31-entry taxonomy table (`GAP_ARCHETYPES` in `src/lib/gaps.ts`: subcategory × colour × warmth × context — white formal shirt, grey jumper, navy hoodie, black smart trousers, extra tie, warm puffer and more). Each candidate shows its pool breakdown (formal / smart / smart-casual / home / out), a one-line reason, up to four example new looks, and a **Try in wishlist** action; an "At school" row keeps formal/smart gaps visible (or "For smart-casual days" under the Smart casual pack; hidden when no dress pack is on), and a "Laundry risk" strip shows what happens when a key piece goes to the wash (e.g. "If White shirt goes to laundry: formal 4 → 0 (blocked), out 199 → 171"). In the 18-piece demo wardrobe in cold weather, grey sweatshirt and black sweatshirt rank first at +127, then grey jumper, navy jumper and black jumper at +102.

**Orphan pieces — style it 3 ways** lists clean pieces with two or fewer valid outfits, with every valid look they have (up to three), a score, and a tap-to-open item; when a piece has fewer than three looks the remaining slot explains how to unlock more. In the demo wardrobe cold/mild weather surfaces the burgundy tie (2 looks), warm weather surfaces both ties, and a wash day surfaces the formal capsule (including 0-look cards that point to laundry).

**Wishlist sandbox** ("Try a piece before you buy") is a drawer reachable from Insights and the sidebar. Pick category, type, colour, warmth 1–5 and Home/Out/At school contexts (or start from a quick pick or a gap candidate) to see the live +N new outfits, the gaps it fills (missing archetype, orphan rescue, bottleneck relief, unblocked pool) and example looks. Save pieces to the wishlist (`PersistedState.wishlist`, normalised on load), remove them, or convert them into real wardrobe items with one tap. Everything is local, deterministic and AI-free.

The ROI maths is exact: adding an item can only create outfits that contain it, so the analyzer enumerates only the combinations involving the candidate using the engine's own pool rules and `outfitIsValid`, including multi-role pieces (a jumper top also works as a layer). `analyzeGaps` runs in ~10–16 ms cold and ~2–3 ms warm; `simulateWishlistItem` in ~1–4 ms. See `docs/gaps.md` for the full method, sample output, limits and test notes.

## Travel capsule and packing planner

The travel planner (`src/lib/packing.ts`, `src/components/TravelPlanner.tsx`) turns a trip into a deterministic capsule from your clean wardrobe — no AI, no network calls. `planTrip({ items, laundry, worn, todayIso, learning, rules, trip })` takes a trip of 1–14 days with a weather mode (or a per-day array), an occasion (`casual` = one out/weekend look a day, `smart` = one dress-slot look a day, `mixed` = casual day look + smart evening look, `formal` = casual day look + formal evening look), a luggage size, a re-wear toggle and the active `RuleSet` from `resolveRules(state.packs)`.

The planner calls the existing engine once per unique `slot|dayType|weather` pool (passing `rules` into `generateOutfits`), then picks looks chronologically with a capsule-aware selection score on top of the engine score: reusing an already-packed piece earns a bonus (strongest for a personal item), tops are soft-capped at 2 wears and bottoms at 3, re-wear off blocks top/bottom repeats, going over the luggage capacity costs a large penalty, and cold days prefer warm layers. Every chosen look is passed through `withReasons(..., rules)`, so it carries the engine's real score, five-check scorecard and reasons.

Pack awareness follows the public app's slot logic: with **School uniform** on, the `dress` slot uses uniform rules (formal evenings need a tie while **Ties on formal days** is on); with uniform off and **Smart casual** on, the `dress` slot becomes smart casual (smart-casual tops, bottoms and layers, no ties); with both dress packs off, the `dress` slot disappears — smart/mixed/formal dress-slot looks are left unplanned with a `no-dress-pack` warning, while casual day looks still plan. The setup hint and dress-pack chip follow the same rules.

The result is a `TripPlan` with day-by-day looks (one or two per day), a packing list of unique items with quantity, category and a generated "why it earns its place" line, a re-wear plan (which pieces repeat on which days), a suitcase summary (counts by category, total pieces, capacity, category targets and a fits / tight / over verdict), weather-fit notes and warnings (`missing-look`, `no-dress-pack`, `formal-needs-tie`, `cold-no-warm-layer`, `not-enough-bottoms`, `not-enough-tops`, `luggage-over`). The last trip setup and the packing checklist are saved in `PersistedState.trips` (normalised on load; default none).

In the UI, the "Travel capsule" modal opens from the sidebar card or the Week header button. It shows the trip setup (with the active dress-pack chip), summary chips, warnings and weather fit, day cards with compact mannequin previews, score pills, five-check dots and a reason, the packing checklist with persisted checkboxes, the re-wear plan with day chips, and the suitcase summary. **Copy checklist** copies a plain-text checklist (`[x]` / `[ ]` ticks, re-wear plan, warnings), **Save to week** maps the trip looks onto the next seven days, and **Reset** restores the default 5-day mild mixed carry-on trip and clears the checklist. On mobile the modal is a full-height sheet with 44px targets and zero horizontal overflow at 414×896 and 390×844; the bottom nav and topbar are unchanged.

`planTrip` runs in ~15 ms for a 14-day mixed cold trip (28 looks), ~4 ms for 5 days mixed mild and ~1 ms for 3 days warm casual on the 18-piece demo wardrobe. See `docs/packing.md` for the full method, luggage targets, warning codes, persistence shape and test notes.

## Shareable look card

The share feature (`src/lib/share.ts`, `src/lib/shareCard.ts`, `src/components/ShareLookModal.tsx`, `src/components/SharedLookView.tsx`) is deterministic, client-side and backend-free. `buildSharedLook(outfit, items, { dressPack })` turns a live outfit into a `SharedLook` (title, slot, day type, weather, score, five checks, reasons, palette, items with ids + names + colours + hex, optional inner layer, styling and dress pack). `encodeSharedLook` serialises it to compact JSON and unpadded URL-safe base64; `decodeSharedLook` validates and sanitises it, returning a typed error (`empty`, `encoding`, `json`, `version`, `payload`, `pieces`) for anything corrupt. A typical 3-piece look link is ~1.3k characters.

The PNG card is drawn on a 1080×1350 `<canvas>`: paper background with a deterministic seeded grain, rounded card, rust hanger mark + **Wardrobed.** wordmark, slot/day/weather pills, the 448×560 mannequin stage (figure SVG + worn sprites with styling variants, or drawn fallback pieces for unknown items), the "Why this works" eyebrow, fitted title, score pill, meta chips, palette chips, piece rows, the dark scorecard panel (five rows with numbered badges, labels, five dots each, scores, total /25 and Pass badge when every check is ≥ 4), up to three reasons and the footer. The share sheet previews the PNG, downloads it (`wardrobed-look-<slug>.png`), copies the link and uses `navigator.share({ files })` when available.

Opening `?look=...` (or `#look=...`) renders the read-only `SharedLookView` instead of the app shell: the mannequin is resolved from the 18 demo items when ids match, otherwise synthesised from the encoded names/colours; the scorecard, reasons, palette and pieces are shown in the same editorial card design with an **Open the demo — try it yourself** CTA that strips the `look` parameter. Invalid or empty params show the friendly broken-link state. The shared view never reads or writes `localStorage` and makes no network calls. See `docs/share.md` for the wire format, validation rules, fallback behaviour, screenshots and test notes.

## CLI, MCP and HTTP API

The same deterministic engine is also exposed outside the browser — no AI, no network, no paid APIs, read-only, and the same inputs always give the same output. All three surfaces run over the 18-piece demo wardrobe, the constraint packs from `src/lib/packs.ts` and the pretrained priors from `src/lib/priors.ts`.

The engine is bundled into `dist-engine/wardrobed-engine.mjs` by `scripts/build-engine.mjs` (esbuild, `import.meta.glob` stubbed for Node). The bundle is gitignored and rebuilt by `npm run build:engine`, `npm run build` and `postinstall`; the CLI and MCP server also rebuild it automatically if it is missing.

### CLI

```bash
npm run cli -- items
npm run cli -- suggest --slot dress --day-type formal --weather cold --limit 3
npm run cli -- score --top 04 --bottom 15 --layer 18 --accessory 16 \
  --slot dress --day-type formal --weather cold --json
npm run cli -- explain --top 04 --bottom 15 --layer 18 --accessory 16 \
  --slot dress --day-type formal --weather cold
npm run cli -- plan --weather cold --days 7 --start 2026-12-28
npm run cli -- mcp
```

Or run `node bin/wardrobed.mjs <command>` directly, or `npm link` once for a global `wardrobed` binary. Every command prints human-readable text by default and JSON with `--json`. Exit codes: `0` success (including `score` results with engine `errors` — check `valid`), `2` usage/validation, `1` unexpected.

| Command | What it does |
| --- | --- |
| `items` | List the 18-piece demo wardrobe (`--category`, `--clean`, `--laundry`, `--detail summary\|full`). |
| `suggest` | Top outfits for `--slot home\|dress\|out --day-type formal\|smart\|weekend --weather cold\|mild\|warm` (`--limit 1-24`, `--laundry`, `--packs`, `--no-packs`, `--detail`). |
| `score` | Score a manual look with `buildCustomOutfit` (`--top`, `--bottom`, `--layer` repeatable, `--accessory`, `--inner thermal\|vest`, slot/day-type/weather, `--packs`, `--no-packs`). |
| `explain` | Plain-English reasons plus the five-check breakdown (same flags as `score`). |
| `plan` | Plan 1–7 days (`--weather`, `--days`, `--start YYYY-MM-DD`, `--laundry`, `--packs`, `--no-packs`); 7 days = 14 slots. |
| `mcp` | Start the MCP server over stdio. |
| `help [command]`, `--version` | Help and version. |

Example output:

```text
$ node bin/wardrobed.mjs suggest --slot dress --day-type formal --weather cold --limit 1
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

### Constraint packs on the surface

The demo's pack ids are `uniform` (School uniform), `smart` (Smart casual) and `casual` (Casual). All three are enabled by default, same as the app. Pass a subset to choose packs:

- **CLI**: `--packs smart` or `--packs uniform,casual`; `--no-packs` (or `--packs none`) disables every pack.
- **MCP**: `packs: ["smart"]`; `packs: []` for none.
- **HTTP API**: `?packs=smart` or `?packs=uniform,casual`; `?packs=none` (or `packs: []` in a POST body) for none.

A rule is active when any enabled pack turns it on; the dress-code slot is governed by the highest-priority enabled dress pack (`uniform` → `smart` → none). With `--packs smart`, the dress-code slot becomes smart casual and formal days drop ties. With no dress pack enabled, every day becomes a weekend day (home + out looks) and `suggest --slot dress` returns no outfits; manual `score` still works and warns that no dress-code pack is active. Unknown pack ids are rejected with a validation error.

### MCP server

```bash
node mcp/server.mjs        # or: npm run mcp, or: node bin/wardrobed.mjs mcp
```

Speaks MCP over stdio for Claude Desktop, Cursor or any MCP client. Client config:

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

Five read-only tools (all annotated `readOnlyHint: true`, compact JSON by default, `detail: "full"` on demand):

| Tool | Inputs | Returns |
| --- | --- | --- |
| `wardrobed_list_items` | `category?`, `clean?`, `laundry?`, `detail?` | `{count, total, physicalPieces, filters, items}` |
| `wardrobed_suggest_outfits` | `slot`, `dayType`, `weather`, `limit?`, `laundry?`, `packs?`, `detail?` | `{query, count, outfits}` with score, checks, pieces, reasons |
| `wardrobed_score_outfit` | `top`, `bottom`, `layers?`, `accessory?`, `inner?`, `slot`, `dayType`, `weather`, `laundry?`, `packs?`, `detail?` | `{valid, score, total, pass, checks, pieces, reasons, warnings, errors, outfit}` |
| `wardrobed_plan_week` | `weather?`, `days?`, `start?`, `laundry?`, `packs?`, `detail?` | `{query, weather, dayCount, slotCount, plannedCount, missing, days}` |
| `wardrobed_explain_outfit` | same as `wardrobed_score_outfit` | `{valid, score, total, pass, checks: [{key, label, score, verdict, measures, explanation}], reasons, warnings, errors, outfit}` |

### HTTP API

Vercel serverless functions under `api/` (read-only, CORS `*`, GET query params or POST JSON body):

| Endpoint | Params |
| --- | --- |
| `GET /api` | Endpoint index + engine info (including pack ids) |
| `GET /api/items` | `category`, `clean`, `laundry`, `detail` |
| `GET /api/suggest` | `slot`, `dayType`, `weather`, `limit`, `laundry`, `packs`, `detail` |
| `GET /api/score` | `top`, `bottom`, `layers`, `accessory`, `inner`, `slot`, `dayType`, `weather`, `laundry`, `packs`, `detail` |
| `GET /api/explain` | Same as `/api/score` |
| `GET /api/plan` | `weather`, `days`, `start`, `laundry`, `packs`, `detail` |

```bash
curl "http://127.0.0.1:5180/api/suggest?slot=dress&dayType=formal&weather=cold&limit=2"
curl "http://127.0.0.1:5180/api/suggest?slot=dress&dayType=formal&weather=cold&packs=smart"
curl -X POST http://127.0.0.1:5180/api/score \
  -H 'content-type: application/json' \
  -d '{"top":"04","bottom":"15","layers":["18"],"accessory":"16","slot":"dress","dayType":"formal","weather":"cold"}'
```

Errors return `{"error": "...", "details": [...]}` with status 400 (validation), 405 (method) or 500. Full references: [docs/cli.md](docs/cli.md), [docs/mcp.md](docs/mcp.md), and the portable agent skill at [skills/wardrobed/SKILL.md](skills/wardrobed/SKILL.md).

## Optional AI (bring your own key)

No key is required for anything in the demo. If you add one in **Rules & settings → AI**:

- **Auto-tag with AI** in Add item sends the uploaded photo to your provider and fills in name, category, subcategory, colour, formality, fit, fabric, style, neckline, pattern, warmth and a note.
- **AI stylist note** on a look card writes a one-sentence caption about why the outfit works.

Supported providers: OpenAI, OpenRouter, Anthropic, or any OpenAI-compatible `/chat/completions` endpoint. Requests are sent directly from the browser to the provider you choose; the key is stored in `localStorage` under `wardrobed-ai-v1` and never sent to Wardrobed's servers (there are none).

## Tech stack

- **React 18 + TypeScript + Vite 6**
- **lucide-react** icons, **Fraunces** + **Manrope** via Fontsource
- **liquid-glass** (vendored, MIT) for the glass weather pill and mobile nav
- **PWA** — manifest, icons and a minimal production service worker
- **PIL + numpy + scipy** scripts for the procedural wardrobe, worn sprites and WebP optimisation
- **esbuild**-bundled engine (`dist-engine/wardrobed-engine.mjs`) and Node check scripts for the engine and weather client
- **@modelcontextprotocol/sdk + zod** for the MCP server; Vercel serverless functions for the HTTP API

## Project structure

```
src/
  App.tsx                 app shell, state, routing between views
  types.ts                items, outfits, constraint packs, wishlist, AI settings
  data/items.ts           18 demo items + label maps
  lib/
    outfits.ts            deterministic engine: compatibility, scoring, plans, insights
    packs.ts              constraint packs: defaults, normalisation, rule resolution
    priors.ts             pretrained learning profile + starter presets
    learning.ts           learning events and summaries
    date.ts               London date helpers, weekday schedule, slot labels
    storage.ts            localStorage persistence
    settings.ts           BYOK AI settings (localStorage)
    ai.ts                 optional provider calls (chat, auto-tag, caption)
    imageTools.ts         resize, heuristic background removal, colour extraction
    weather.ts            Open-Meteo client + weather mode mapping
    gaps.ts               gap analyzer, orphan rescue, wishlist simulation + archetypes
    packing.ts            travel capsule planner: trip plans, packing list, re-wear, luggage verdict
    share.ts              shareable look encoding: build, URL-safe base64, decode/validate, fallbacks
    shareCard.ts          canvas renderer for the 1080×1350 share card PNG
  components/             Today, Week, Wardrobe, Insights, Editor, TravelPlanner, WishlistDrawer, OutfitPreview, ShareLookModal, SharedLookView, drawers, modals
  assets/
    wardrobe/             procedural flat-lay PNG sources
    wardrobe-opt/         optimised WebP flat-lays used by the app
    worn/                 worn-on-mannequin PNG sources
    worn-opt/             optimised WebP worn sprites (full + compact)
bin/
  wardrobed.mjs           CLI entry (items, suggest, score, explain, plan, mcp, help)
lib/
  core.mjs                shared validation, pack resolution, serialisation, operations
  format.mjs              human-readable CLI renderers + help
  http.mjs                CORS + request parsing + API handler wrapper
mcp/
  server.mjs              MCP stdio server (5 read-only tools)
api/
  index.js, items.js, suggest.js, score.js, explain.js, plan.js
                          Vercel serverless HTTP API
skills/
  wardrobed/SKILL.md      portable agent skill
scripts/
  build-engine.mjs        bundles the engine → dist-engine/wardrobed-engine.mjs
  make_demo_wardrobe.py   draws the 18 flat-lays + contact sheet
  make_worn_sprites.py    projects flat-lays onto the mannequin + variants
  optimize_images.py      PNG → WebP (wardrobe, worn, compact)
  validate_items.mjs      demo wardrobe data checks
  engine-check.mjs        engine, constraint packs, presets, learning, storage checks
  weather-check.mjs       weather client unit checks + live Open-Meteo checks
  gap-check.mjs           gap analyzer, orphan, bottleneck, wishlist checks
  packing-check.mjs       travel capsule planner checks (pack-aware, scoring, storage, perf)
  share-check.mjs         shareable look card checks (base64url, round-trip, invalid input, fallback)
  cli-check.mjs           CLI end-to-end checks
  mcp-check.mjs           MCP stdio smoke test
  api-check.mjs           HTTP API handler checks
docs/
  cli.md                  CLI reference
  mcp.md                  MCP server + HTTP API reference
  gaps.md                 gap analyzer + wishlist sandbox notes
  packing.md              travel capsule planner notes
  share.md                shareable look card notes (PNG export + URL-encoded looks)
  screenshots/            app screenshots
  demo-wardrobe-sheet.png flat-lay contact sheet
  worn-contact-sheet.png  worn sprite contact sheet
```

## Getting started

```bash
npm install            # also builds dist-engine/wardrobed-engine.mjs via postinstall
npm run dev            # http://127.0.0.1:5180
npm run build          # build engine bundle + tsc --noEmit && vite build
npm run preview        # serve the production build
npm run cli -- help    # CLI
npm run mcp            # MCP server over stdio
```

### Checks

```bash
npm run check          # items + engine + weather + gaps + packing + share
npm run check:items    # validates the 18-item demo wardrobe
npm run check:engine   # 144 engine / constraint-pack / preset / learning / storage checks
npm run check:weather  # weather client checks (includes live Open-Meteo calls)
npm run check:gaps     # 136 gap analyzer / orphan / bottleneck / wishlist checks
npm run check:packing  # 229 travel capsule planner checks (pack-aware, scoring, storage, perf)
npm run check:share    # 118 shareable look card checks (base64url, round-trip, invalid input, fallback)
npm run check:cli      # 63 CLI end-to-end checks (items, suggest, score, explain, plan, packs, errors)
npm run check:mcp      # 25 MCP stdio checks (initialize, tools/list, every tool, packs, validation)
npm run check:api      # 36 HTTP API handler checks (payloads, CORS, packs, validation, errors)
npm run check:surface  # cli + mcp + api
```

### Regenerating the demo art

```bash
python3 -m pip install -r scripts/requirements.txt
python3 scripts/make_demo_wardrobe.py     # flat-lays → src/assets/wardrobe + docs/demo-wardrobe-sheet.png
python3 scripts/make_worn_sprites.py      # worn sprites → src/assets/worn + contact sheets
python3 scripts/optimize_images.py        # WebP outputs → src/assets/wardrobe-opt, worn-opt
```

## Deploying

The repo is a Vite build plus Vercel serverless functions under `api/`, and deploys to Vercel as-is (`vercel.json` sets the framework, build command and output directory; `npm run build` runs `scripts/build-engine.mjs` before Vite so the API functions bundle the engine):

```bash
vercel --prod
```

## Privacy

- No analytics, no cookies, no backend.
- Wardrobe state (including the wishlist) lives in `localStorage` (`wardrobed-state-v1`); AI settings live in `wardrobed-ai-v1`.
- The only network requests are the optional live weather lookup (Open-Meteo) and, if you add a key, requests to the AI provider you configured.
- Reset everything from **Rules & settings → Your data → Reset local data**.

## License

[MIT](LICENSE)

## Credits

- Fonts: [Fraunces](https://fonts.google.com/specimen/Fraunces) and [Manrope](https://fonts.google.com/specimen/Manrope) via Fontsource (SIL Open Font License).
- Icons: [lucide](https://lucide.dev) (ISC).
- Liquid glass: vendored `liquid-glass` assets under `public/vendor/liquid-glass/` (MIT, see its `LICENSE`).
- Weather: [Open-Meteo](https://open-meteo.com).
