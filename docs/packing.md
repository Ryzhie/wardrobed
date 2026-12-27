# Travel capsule and packing planner

Wardrobed's travel planner turns a trip into a deterministic capsule from your clean
wardrobe: day-by-day looks on the mannequin, a packing checklist, a re-wear plan, a
suitcase summary and weather/warning notes. No AI, no network calls, no paid APIs —
same trip settings and active constraint packs always produce the same plan.

The engine lives in `src/lib/packing.ts` (pure functions, exported types). Persistence
is `PersistedState.trips` in `src/types.ts` + `normalizeTrips` in `src/lib/packing.ts`
(re-exported from `src/lib/storage.ts`). The UI is the "Travel capsule" modal in
`src/components/TravelPlanner.tsx`, reachable from the sidebar card (desktop) and the
**Travel capsule** button in the Week view header (desktop and mobile). The mobile
bottom nav and topbar are unchanged.

## API

```ts
planTrip({ items, laundry, worn, todayIso, learning, rules, trip }) -> TripPlan

trip = {
  name?: string,
  days: number,                         // clamped to 1–14
  weather: "cold" | "mild" | "warm" | WeatherMode[],  // per-day array cycles
  occasions: "casual" | "smart" | "mixed" | "formal",
  luggage: "personal" | "carry-on" | "checked" | "unlimited",
  rewear: boolean,
}

rules = RuleSet                          // resolveRules(state.packs); defaults to all built-in packs
```

Supporting exports: `normalizeTripInput`, `normalizeTripSettings`, `normalizeTrips`,
`defaultTripSettings`, `tripChecklistText`, `tripOccasionDescription`,
`tripDressPackLabel`, `LUGGAGE_SPECS`, `LUGGAGE_LABELS`, `TRIP_OCCASION_LABELS`,
`TRIP_OCCASION_DESCRIPTIONS`, `WEAR_LIMITS`, `CATEGORY_ORDER`, `CATEGORY_PLURALS`,
`DEFAULT_TRIP_SETTINGS`, `MIN_TRIP_DAYS`, `MAX_TRIP_DAYS`.

`TripPlan` contains:

| Field | What it holds |
|---|---|
| `trip` | Normalised trip: name, days, per-day weather array, occasions, luggage, rewear |
| `days` | One `TripDay` per day: label, date (`todayIso + day - 1`), weather, looks |
| `looks` | Flat list of every `TripLook` (same objects as in `days`) |
| `packingList` | Unique `PackingItem`s: quantity, category, wears, days, look ids, why |
| `rewearPlan` | One `RewearEntry` per packed item, repeated pieces first, with day chips |
| `suitcase` | `SuitcaseSummary`: counts by category, total pieces, capacity, targets, verdict |
| `weatherSummary` | Per-day modes, counts, layers/warm layers/shorts/light tops, short label |
| `weatherNotes` | Plain-English weather fit notes (cold/mild/warm days) |
| `warnings` | `{ code, message }` warnings (see codes below) |
| `stats` | total/planned/missing looks, unique items, total pieces, repeated items, total wears |

## Occasions → looks per day

| Occasions | Looks per day | Engine pool | Labels |
|---|---|---|---|
| `casual` | 1 | `out` / `weekend` | Day look |
| `smart` | 1 | `dress` / `smart` | Smart look |
| `mixed` | 2 | day: `out` / `weekend`; evening: `dress` / `smart` | Day look + Evening look |
| `formal` | 2 | day: `out` / `weekend`; evening: `dress` / `formal` | Day look + Evening look |

The planner reuses the existing engine pools rather than inventing new rules, and passes
the active `RuleSet` into every `generateOutfits` and `withReasons` call. The `out` pool
uses out-context pieces. The `dress` pool follows the active dress-code pack:

- **School uniform pack on** (`rules.dressPack === "uniform"`) — `dress` / `smart` uses
  the uniform smart pool (collared shirts, smart jumpers, smart trousers, uniform layers,
  optional plain tie); `dress` / `formal` uses the formal shirt, formal trousers, formal
  layers and a tie when **Ties on formal days** is on. Turning **Ties on formal days** off
  makes the tie optional.
- **School uniform off, Smart casual on** (`rules.dressPack === "smart"`) — the dress
  slot becomes smart casual: smart-casual tops, smart-casual bottoms (smart trousers or
  dark denim) and smart-casual layers, with no ties. Formal evenings follow the same
  smart-casual rules.
- **Both dress packs off** (`rules.dressPack === null`) — the dress slot disappears, the
  same way the public app's weekday schedule falls back to weekend days. Smart, mixed and
  formal trips keep their casual day looks (for mixed/formal) but the dress-slot looks
  are left unplanned with a clear `missingReason`, and a `no-dress-pack` warning explains
  how to enable a pack or switch to Casual. Casual trips are unaffected.

Warm weather drops layers; cold weather rewards warm layers (warmth ≥ 4) in the selection
tie-breaker. The planner's occasion hint and dress-pack chip (`tripOccasionDescription`,
`tripDressPackLabel`) follow the same rules, so the copy never promises a tie when the
active pack doesn't use one.

## How the capsule is chosen

1. **Candidate pools** — `generateOutfits` is called once per unique
   `slot|dayType|weather` combination (at most six pools: out × 3 weathers, dress smart × 3,
   dress formal × 3) with `seed: 0`, `limit: 5000`, the active `rules` and the user's clean
   items, wear history and learning profile. Pools are cached for the call, so a 14-day
   mixed trip runs 6 engine calls, not 28.
2. **Per-look selection** — looks are planned in chronological order (day 1 day look,
   day 1 evening look, day 2 day look, …). Each candidate gets a deterministic selection
   value on top of its engine score:
   - **Capsule reuse bonus** — `+11` per already-packed piece for a personal item,
     `+10` carry-on, `+8` checked, `+6` unlimited. This is what keeps the packing list
     small: a piece already in the capsule is worth more than a fresh piece.
   - **Wear limits** — tops are soft-capped at 2 wears and bottoms at 3
     (`WEAR_LIMITS`); layers and accessories are unlimited. Exceeding a cap costs 14
     for the first extra wear and 10 more for each further wear, so the planner adds a
     fresh top/bottom when there is room and re-wears when luggage is tight.
   - **Re-wear off** — when `rewear` is `false`, reusing any top or bottom costs 1000,
     so every look gets fresh tops and bottoms (layers and accessories may still
     repeat). If the wardrobe cannot supply enough fresh pieces, the planner repeats
     the best available piece and warns.
   - **Luggage budget** — every piece over the luggage capacity costs 120, including
     extra copies of owned multiples (`quantity`), so the planner stays inside the bag
     whenever the wardrobe allows it.
   - **Repeat nudges** — exact same outfit as an earlier look −4, same as the previous
     day's same-kind look −4, same day look/evening base −20, same base as the previous
     day −4. Day and evening looks on the same day are kept distinct.
   - **Cold tie-breaker** — `+3` per packed layer with warmth ≥ 4 on cold days, so tied
     engine scores resolve to the puffer/hoodie rather than a lighter jacket.
3. **Engine scoring** — the chosen outfit is passed through
   `withReasons(outfit, items, worn, todayIso, rules)`, so every look carries the engine's
   real `score` (0–99), five-check `checks` (Colour, Style, Weather, Freshness, Layers —
   each 1–5) and `reasons`. `scoreOutfit` with the same inputs, `rules` and `seed: 0`
   returns the same score; `outfitChecks` and `buildReasons` return the same checks and
   reasons. The UI shows the first reason that isn't a dress-code line so evening looks
   read naturally on a trip.
4. **Missing looks** — if a pool is empty (e.g. every tie is in laundry on a formal
   trip, or no dress-code pack is active), the look is kept with `outfit: null` and a
   `missingReason` naming what is missing, and a `missing-look` warning is added.

## Packing list, quantities and why

Every item that appears in at least one planned look is packed once. `wears` is the
number of looks it appears in, `days` the unique day numbers, `lookIds` the looks.
`quantity` is the number of copies to pack:

- 1 for single-copy items (you re-wear it per the re-wear plan).
- For items you own in multiples (`item.quantity > 1` — the 18-piece demo wardrobe is
  all single copies, but custom added items can carry a quantity),
  `quantity = min(owned, ceil(roleWears / limit))` once the role's wear limit is
  exceeded. With a white shirt owned ×3 and navy trousers owned ×2, a 14-day formal
  trip packs 3 white shirts (worn 14 times) and 2 navy trousers (worn 14 times).

`why` is generated from the plan, e.g. `Re-worn on days 1, 2 and 4 — 3 looks; pairs
with every packed bottom.` or `Warm layer worn on days 1–3 — 3 looks; built for cold
days.` or `Tie finish for days 1, 2 and 3 — 3 evening looks with a tie.` Extra
copies append `Pack N copies (you own N).`

## Re-wear plan

`rewearPlan` has one entry per packed item, sorted repeated pieces first (by wears,
then category, then id). Each entry carries `wears`, `days`, `lookIds`, `repeated`
(`wears > 1`) and a `note` such as `Re-worn on days 1, 3 and 5 (3 wears)` or `Worn once
on day 2`. Contiguous runs longer than four days are abbreviated (`days 1–14`). The UI
renders repeated pieces as cards with day chips (`Day 1`, `Day 3`, …) and lists
single-wear pieces underneath.

## Suitcase summary

| Luggage | Capacity | Category targets (tops / bottoms / layers / accessories) |
|---|---|---|
| Personal item | 8 pieces | 3 / 2 / 2 / 1 |
| Carry-on | 14 pieces | 5 / 3 / 3 / 2 |
| Checked bag | 22 pieces | 8 / 5 / 4 / 3 |
| Unlimited | 99 pieces | none (`targets: null`) |

`totalPieces` is the sum of quantities (so owned copies count), `uniqueItems` is the
number of distinct pieces, `byCategory` sums quantities per category. `remaining =
capacity - totalPieces`, `overBy = max(0, totalPieces - capacity)`. The verdict is
`over` when `totalPieces > capacity`, `tight` when it equals the capacity, and `fits`
otherwise; `verdictLabel` reads e.g. `Fits the carry-on, 4 pieces to spare`,
`Right at the personal item limit, no spare room`, `Over the personal item limit by 4
pieces` or `No luggage limit — pack freely`.

## Warnings and weather notes

Warning codes (`TripWarning.code`):

| Code | When |
|---|---|
| `missing-look` | One or more looks could not be planned (names the first missing look and why) |
| `no-dress-pack` | Smart, mixed or formal trip with both School uniform and Smart casual off (the dress slot has disappeared) |
| `formal-needs-tie` | Formal occasion, uniform pack on with formal day rules and ties required, but no tie is packed (all ties in laundry or no formal look possible) |
| `cold-no-warm-layer` | Cold days exist but no layer with warmth ≥ 4 is packed |
| `not-enough-bottoms` | A bottom exceeds its wear limit (rewear on: > 3 wears; rewear off: any repeat), or no clean bottoms are available for casual day looks |
| `not-enough-tops` | A top exceeds its wear limit (rewear on: > 2 wears; rewear off: any repeat), or no clean tops are available for casual day looks |
| `luggage-over` | `suitcase.verdict === "over"` |

Weather notes (`weatherNotes`) are informational and always produced for the weather
modes present: cold days name the warm layers packed (or say none are packed), mild
days report the layer count, warm days report light tops and shorts and note that no
layers are needed. `weatherSummary` carries the counts and a `shortLabel` (`Cold`,
`Mild`, `Warm` or `Mixed`).

## Persistence

```ts
PersistedState.trips?: {
  lastTrip: TripSettings;                 // name, days, weather, occasions, luggage, rewear
  checklist: Record<string, boolean>;     // packed item ids (only true entries are kept)
}
```

`defaultState()` leaves `trips` undefined ("default none"). `loadState()` runs
`normalizeTrips` on load: absent or corrupt values become `undefined`; a valid
`lastTrip` object is normalised field by field (days clamped 1–14, unknown weather /
occasions / luggage fall back to mild / mixed / carry-on, non-boolean rewear falls back
to true, name trimmed to 48 characters); checklist entries are kept only when the value
is `true`. `normalizeTrips` is exported from both `src/lib/packing.ts` and
`src/lib/storage.ts`.

The checklist is keyed by item id, so ticking a piece survives reloads and trip tweaks;
**Reset** restores the default 5-day mild mixed carry-on trip and clears the checklist.

## UI

- **Entry points** — sidebar "Travel capsule" card (packed count badge, "Open planner")
  and a **Travel capsule** button in the Week view header (visible on desktop and
  mobile; the mobile bottom nav stays at four items and the topbar stays at three
  buttons).
- **Trip setup** — trip name, days stepper (− / +, 1–14) with quick chips (Weekend,
  5, 7, 10, 14 days), weather segmented control (Cold / Mild / Warm), occasions
  segmented control (Casual / Smart / Mixed / Formal) with a pack-aware one-line
  description, luggage cards with capacities, a re-wear switch (`role="switch"`), and a
  chip naming the active dress-code pack (`School uniform pack`, `Smart casual pack` or
  `No dress-code pack`).
- **Results** — summary chips, warning cards and a weather-fit panel, day-by-day cards
  with compact `LookMannequin` previews, score pill, five-check dots and a reason,
  packing checklist grouped by category with persisted checkboxes and "why" lines,
  re-wear plan cards with day chips, and the suitcase summary with fill bar and
  category targets. Tapping a garment on a mannequin opens the item modal on top.
- **Actions** — **Copy checklist** (plain-text checklist with `[x]` / `[ ]` ticks,
  re-wear plan and warnings; `navigator.clipboard` with a textarea fallback),
  **Save to week** (maps the trip's looks onto the next seven days: dress-slot evening
  looks go to the dress slot on dress-code days, out-slot day looks go to the out slot
  on weekend days, and any remaining look fills the day's free slot; toast reports how
  many looks were saved) and **Reset**.
- **Mobile** — the modal becomes a full-height sheet with a compact header and a
  two-column action grid; every control is at least 44px tall, the layout has zero
  horizontal overflow at 414×896 and 390×844, and all controls carry accessible labels.

## Screenshots

- `docs/screenshots/travel-planner.jpg` — desktop planner: trip setup, summary chips, warnings and the start of the day-by-day looks.
- `docs/screenshots/travel-planner-days.jpg` — desktop day cards with compact mannequins, score pills, five-check dots and reasons.
- `docs/screenshots/travel-planner-packing.jpg` — desktop packing checklist with "why it earns its place" lines.
- `docs/screenshots/travel-planner-suitcase.jpg` — desktop re-wear plan and suitcase summary with category targets.
- `docs/screenshots/week-travel-button.jpg` — the **Travel capsule** button in the Week view header and the sidebar card.
- `docs/screenshots/mobile-travel-planner.jpg` — mobile 390×844 full-height planner sheet.
- `docs/screenshots/mobile-travel-planner-packing.jpg` — mobile packing checklist.
- `docs/screenshots/mobile-travel-planner-suitcase.jpg` — mobile suitcase summary.
- `docs/screenshots/mobile-week-travel-button.jpg` — mobile Week header entry point (bottom nav unchanged).

## Performance

Measured by `scripts/packing-check.mjs` on the 18-piece demo wardrobe (Node, after a
warm-up call):

| Call | Time |
|---|---|
| `planTrip` 14 days, mixed, cold, checked (28 looks) | ~15 ms |
| `planTrip` 5 days, mixed, mild, carry-on (10 looks) | ~4 ms |
| `planTrip` 3 days, casual, warm, carry-on (3 looks) | ~1 ms |

The planner calls `generateOutfits` once per unique `slot|dayType|weather` pool and
caches it, then evaluates candidates with a small integer selection score. The UI
memoizes `planTrip` on items, laundry, worn, date, learning, rules and the trip
settings, and uses `useDeferredValue` on the trip so typing a trip name stays responsive.

## Tests

- `node scripts/packing-check.mjs` (`npm run check:packing`) — **229 checks**:
  exports/constants/normalisation (days clamp, per-day weather cycling, invalid fields),
  day and look shape for all four occasions, pack awareness (uniform default, Smart
  casual only, no dress pack, optional ties, pack-aware copy, storage re-export), engine
  score/checks/reasons consistency against `scoreOutfit` / `outfitChecks` /
  `buildReasons` with the active rules, laundry respect, packing list vs outfits (wears,
  days, look ids, totals, sorting, quantity rule, owned copies), re-wear plan
  consistency and rewear on/off behaviour, luggage verdicts (fits / tight / over /
  unlimited), warnings (cold, tie, bottoms, tops, luggage, no dress pack, empty
  wardrobe), weather notes and summary counts, determinism (including pack changes),
  checklist text, storage normalisation and round-trip, and performance bounds.
- `node ~/.capy/work/pw/demo-packing-check.mjs --base http://127.0.0.1:5190` — **137
  browser checks**: sidebar and Week header entry points, modal a11y, default 5-day
  mixed carry-on plan (5 days, 10 looks, 10 mannequins, 50 check rows, 10 packing rows,
  10 re-wear rows, suitcase summary, warnings), trip setup changes (name, Weekend, Cold,
  Formal, Personal item tight → re-wear off over limit), Reset, checklist toggle +
  reload persistence, Copy checklist (clipboard text with ticks), Save to week (10 looks
  into the week plan, Week view shows them), Week header entry + Escape close, pack
  awareness in the planner (School uniform → Smart casual → no dress pack → Reset packs,
  including no "At school" copy when uniform is off), desktop overflow 0 and console
  clean, mobile 414×896 and 390×844 nav/topbar unchanged, brand name 28px single line,
  modal fit, overflow 0, 44px targets, accessible labels, checklist persistence and
  console clean.
- The rest of the suite (`npm run check`, `npm run check:surface`, `demo-check.mjs`,
  `demo-editor-check.mjs`, `demo-gap-check.mjs`) stays green with the planner in place.
