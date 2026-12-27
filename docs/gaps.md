# Gap analyzer and wishlist sandbox

Wardrobed's gap analyzer answers two questions deterministically, with no AI and no
network calls: **what should I add next, and how many new outfits would it actually
unlock?** and **which pieces are barely getting any wear, and how can I style them?**
The wishlist sandbox lets you try a hypothetical piece before buying it, save it, and
convert it into a real wardrobe item when you do.

The engine lives in `src/lib/gaps.ts` (pure functions, exported types). Persistence is
`PersistedState.wishlist` in `src/types.ts` + `normalizeWishlist` in `src/lib/storage.ts`.
The UI is the "What to add next" and "Orphan pieces — style it 3 ways" panels in
`src/components/InsightsView.tsx`, the "Try a piece before you buy" drawer in
`src/components/WishlistDrawer.tsx`, and the compact look preview in
`src/components/OutfitPreview.tsx`.

Everything runs over the public demo's 18-piece procedural wardrobe and its constraint
packs (`uniform`, `smart`, `casual`), so the analyzer is pack-aware: turning School
uniform or Smart casual off changes the pools, the dress gaps, the orphans and the
laundry-risk groups.

## API

```ts
analyzeGaps(items, laundry, worn, weather, todayIso, learning?, rules = DEFAULT_RULES)
  -> { missing, dressGaps, orphans, bottlenecks, totalOutfits, byPool, weather, dressPack }

simulateWishlistItem(items, laundry, worn, weather, todayIso, learning, draft, rules = DEFAULT_RULES)
  -> { item, newOutfits, newCount, byPool, fillsGaps, archetypeId?, duplicate, reason }

countNewOutfitsForDraft(items, laundry, weather, draft, rules = DEFAULT_RULES)
  -> { newCount, byPool }

wishlistDraftToItem(draft, id?) -> Item
wishlistItemToItem(wishlistItem, id) -> Item
wishlistDraftFromArchetype(candidate) -> WishlistDraft
defaultWishlistDraft() -> WishlistDraft
defaultWishlistName(draft) -> string
```

`draft` is `{ name, category, subcategory, color, warmth, contexts }` — the same shape
as a saved `WishlistItem` minus `id`/`createdAt` — plus optional `uniform` and
`smartCasual` overrides carried from an archetype (for example, black smart trousers is
smart-only, so it unlocks +52 rather than the +57 a plain black trouser derives). `rules`
defaults to `DEFAULT_RULES` (all packs on); pass `resolveRules(...)` from
`src/lib/packs.ts` to make the analyzer follow the user's packs and rule toggles.

## How the analyzer works

### 1. Baseline: the clean wardrobe's valid outfits

`analyzeGaps` first runs the existing engine (`generateOutfits` from
`src/lib/outfits.ts`) for the active pools with the current clean wardrobe, weather,
wear history, learning profile and rules:

| Pool | Slot / day type | Outfits in the 18-piece wardrobe (cold, clean, default packs) |
|---|---|---|
| Home | `home` / `weekend` | 21 |
| Out | `out` / `weekend` | 199 |
| Dress formal | `dress` / `formal` | 4 |
| Dress smart | `dress` / `smart` | 14 |
| Dress smart-casual | `dress` / `smartCasual` | 0 (only active when Smart casual is the dress pack) |
| **Total** | | **238** |

With the Smart casual pack as the active dress pack (School uniform off) the baseline is
**259** (home 21, out 199, dress smart-casual 39). With both dress packs off it is
**220** (home 21, out 199) and there are no dress pools or dress gaps.

From that run it builds an index of every item's valid outfits and per-pool counts.
Those counts power the orphan list, the bottleneck laundry-impact numbers, and the
"total clean valid outfits" line in the UI. The baseline is deterministic: same inputs
produce the same JSON.

### 2. Missing pieces — candidate archetypes

Candidates come from a fixed taxonomy table, `GAP_ARCHETYPES` (31 entries), each
defined by **subcategory × colour × warmth × context** (plus optional uniform /
smart-casual overrides and a short editorial note). The table covers every subcategory
family in the demo wardrobe:

- **Tops (10):** white formal shirt, light blue shirt, grey jumper, navy jumper, black
  jumper, navy polo, white long-sleeve top, navy long-sleeve top, grey sweatshirt, black
  sweatshirt.
- **Bottoms (11):** black smart trousers, charcoal formal trousers, grey chinos, beige
  chinos, black joggers, navy shorts, second blue jeans, second black jeans, second grey
  joggers, second black shorts, second navy trousers.
- **Layers (6):** navy blazer, light jacket, warm puffer, navy hoodie, second grey hoodie,
  second black jacket.
- **Accessories (4):** plain navy tie, plain burgundy tie, second navy tie, second
  burgundy tie.

Each archetype is turned into a hypothetical `Item` (id `gap-<archetype-id>`, no image,
`custom: true`, tags `["wishlist"]`) using the same defaults as the Add-item form
(`defaultsFor(subcategory)` for fit, fabric, neckline and style). Dress eligibility is
derived from the `dress` context and subcategory unless the archetype overrides it:

| Category / subcategory | With `dress` context | Flags |
|---|---|---|
| top / shirt | uniform `formal`, `smart`; smart-casual | `collaredShirt`, `smartCasualTop` |
| top / polo, jumper | uniform `smart`; smart-casual | `smartCasualTop` |
| top / tshirt, longsleeve, sweatshirt | none (dress days only use collared shirts, polos and jumpers) | — |
| bottom / trousers | uniform `formal`, `smart`; smart-casual | `formalTrouser` |
| bottom / jeans | none; smart-casual | — |
| bottom / joggers, shorts | none | — |
| layer / jacket, puffer | uniform `smart`; smart-casual | `outerwear` |
| layer / hoodie, trackjacket | uniform `smart` only; not smart-casual (the casual hoodie-with-trousers rule blocks them on dress days) | `outerwear` |
| accessory / tie | uniform `formal` | `tie` |
| accessory / other | none | — |

Archetypes can override `uniform` / `smartCasual` to model pieces the demo wardrobe
doesn't have: black smart trousers is smart-only (`uniform: ["smart"]`), grey and beige
chinos are smart-casual only (`uniform: []`), and the second navy trousers is
formal+smart.

### 3. The ROI maths — "+N new outfits"

Adding an item can only create outfits that **contain** it; it never invalidates an
existing outfit. So instead of re-running `generateOutfits` on the whole wardrobe for
every candidate, `enumerateNewOutfits` walks only the combinations that include the
candidate, using the engine's own rules:

1. Build the active pools from the augmented wardrobe with the same filters as
   `candidateSets` in `outfits.ts` (clean items, contexts, uniform roles, smart-casual
   flags, weather: layers are off in warm weather, ties only for dress days, the plain
   navy tie only for the semi-casual smart look).
2. Enumerate the candidate in **every role it can play**: top, bottom, layer, accessory.
   A top with subcategory `sweatshirt` or `jumper` is also layer-eligible, so it is
   counted both as a top and as a layer over other tops (this is why a grey jumper
   unlocks 102 looks: 7 smart as a top or layer, 95 out).
3. For each role, iterate the partner pool × layer options (none, single layers, and
   midlayer + outer pairs, ordered inner-to-outer) × accessory options, apply
   `layerSanityError`, then validate with the engine's exported `outfitIsValid`.
4. Count valid outfits per pool (`home`, `out`, `dressFormal`, `dressSmart`,
   `dressSmartCasual`).

The result is exact. `scripts/gap-check.mjs` compares the fast count against the slow
"run `generateOutfits` on the augmented wardrobe and filter outfits containing the
candidate" count for the top 5 candidates in cold, mild and warm weather, under the
Smart casual pack, with no dress pack, in the laundry scenario, and for the wishlist
simulations — every count and pool breakdown matches.

Candidates are ranked by `newCount` descending (ties broken by archetype table order).
`missing` is the top 5 with `newCount > 0`; layer archetypes are skipped in warm weather
because layers are off. `dressGaps` is the top 5 dress-context archetypes that are not
already in `missing`, so formal/smart gaps stay visible even when casual pieces have a
higher raw count; it is empty when no dress pack is on.

Each candidate carries:

- `newCount` and `byPool` — the exact ROI and where it comes from.
- `examples` — up to 4 new looks, picked for variety (distinct tops and bottoms first,
  ranked by colour harmony plus a small weather bonus). Example looks are illustrative
  and do not show a score, because they are ranked outside the full versatility pool.
- `partners` — distinct partner counts by role, used for the one-line reason, e.g.
  *"New grey sweatshirt — pairs with 6 bottoms and 4 layers, unlocking +127 new looks
  (25 home, 102 out). Also works as a layer over 5 tops."*
- `duplicate` / `existingItemIds` — true when the wardrobe already has a piece with the
  same category, subcategory, colour and pattern; the reason then starts with "Second
  …" instead of "New …". A second white shirt still unlocks 38 looks (4 formal, 6 smart,
  28 out) and is the piece that keeps formal days covered when the first is in the wash.

Sample output for the 18-piece wardrobe in cold weather (default packs):

| # | Piece | New outfits | Breakdown |
|---|---|---|---|
| 1 | Grey sweatshirt | +127 | 25 home, 102 out |
| 2 | Black sweatshirt | +127 | 25 home, 102 out |
| 3 | Grey jumper | +102 | 7 smart, 95 out |
| 4 | Navy jumper (second) | +102 | 7 smart, 95 out |
| 5 | Black jumper | +102 | 7 smart, 95 out |

Dress gaps in the same state: charcoal formal trousers +57, second navy trousers +57,
navy blazer +55, second black jacket +55, black smart trousers +52. In warm weather the
top 5 drops to charcoal formal trousers +12 (6 out, 2 formal, 4 smart), second navy
trousers +12, white long-sleeve top +10 (4 home, 6 out), navy long-sleeve top +10 and
grey sweatshirt +10, because layers are off. Under the Smart casual pack the top 5 is
grey sweatshirt +127, black sweatshirt +127, grey jumper +116 (21 smart-casual, 95 out),
navy jumper +116 and black jumper +116, and the dress gaps are navy blazer +65, second
black jacket +65, second black jeans +64, black smart trousers +52 and charcoal formal
trousers +52. With no dress pack the top 5 is grey sweatshirt +127, black sweatshirt
+127, grey jumper +95, navy jumper +95 and black jumper +95, and there are no dress gaps.

### 4. Orphans — "style it 3 ways"

An orphan is a **clean** item with **2 or fewer valid outfits** in the current weather
and laundry state. Items in laundry are not orphans (they are already in the basket),
and category-`layer` items are skipped in warm weather because layers are off rather
than neglected.

For each orphan the analyzer returns:

- `count` — valid outfits that use it (0, 1 or 2).
- `outfits` — every valid outfit it has, best score first, capped at 3. By definition
  an orphan has at most two valid outfits, so the "style it 3 ways" strip shows all of
  them; when a piece has fewer than three, the remaining slot is an "unlock" tile that
  points to laundry or the gap list.
- `reason` — e.g. *"Only 2 clean looks right now — White shirt + Navy trousers + Navy
  puffer + Burgundy tie (formal) or White shirt + Navy trousers + Burgundy tie
  (formal)."* or, for a piece with no clean look, *"No clean formal shirt to pair with it
  right now."* Slot labels `(formal)` / `(smart)` disambiguate looks that share the same
  top and bottom.

In the 18-piece wardrobe with everything clean:

- **Cold and mild:** one orphan — 17 Burgundy tie with gold stripes, with 2 looks
  (White shirt + Navy trousers + Navy puffer + Burgundy tie, and White shirt + Navy
  trousers + Burgundy tie).
- **Warm:** two orphans — 16 Plain navy tie with 2 looks (one smart, one formal) and 17
  Burgundy tie with 1 look (formal).
- **Wash day leaving only 04, 15 and 16 clean:** 4 total outfits; 16 Navy tie has 2 looks
  (smart and formal).
- **Wash day leaving only 15 and 16 clean:** 0 total outfits; 15 Navy trousers and 16
  Navy tie have 0 looks, both with *"No clean formal shirt to pair with it right now."*
- **Smart casual pack (School uniform off):** 16 and 17 have 0 looks, with *"The Smart
  casual pack doesn't use ties — enable School uniform to wear it."*
- **No dress pack:** 16 and 17 have 0 looks, with *"No dress-code pack is on — enable
  School uniform or Smart casual to wear it."*

### 5. Bottlenecks — clean options and laundry risk

Fourteen groups are defined; only those whose pools are active under the current packs
are reported: formal shirts, dress trousers, ties, smart tops, dress layers,
smart-casual tops/bottoms/layers, home tops/bottoms/layers, out tops/bottoms/layers.
That gives **11 groups** with the default packs, **9** under the Smart casual pack
(smart-casual tops/bottoms/layers replace the uniform dress groups) and **6** with no
dress pack (home and out only). For each group the analyzer reports:

- `cleanCount` / `totalCount` and `cleanItemIds`.
- `laundryImpact` — the worst single clean piece in the group: what happens if it goes
  to laundry. Because laundry only removes outfits that contain the item, the loss is
  read straight from the baseline index: `after = before − outfits containing that
  item`, per pool, with `blocks: true` when a pool drops to 0. Pools are ordered
  primary-pool-first (e.g. `dressFormal` before `out` for formal shirts). Example:
  *"If White shirt goes to laundry: formal 4 → 0 (blocked), out 199 → 171."*
- `severity` — `high` when the group has no clean options, or losing one piece blocks a
  pool; `medium` when 2 or fewer are clean, a pool is already blocked by another group,
  or the worst loss is at least 25% of a pool; `good` otherwise. Warm-weather layer
  groups have no impact and become `good`.
- `title` / `detail` — plain-English summary, e.g. *"Only 1 clean formal shirt"*,
  *"2 clean ties"*, *"3 clean smart-casual tops"*.

Default-pack bottlenecks: formal shirts (high: *"Only 1 clean formal shirt"*, *"If White
shirt goes to laundry: formal 4 → 0 (blocked), out 199 → 171."*), dress trousers (high:
*"Only 1 clean dress trouser"*, *"If Navy trousers goes to laundry: formal 4 → 0
(blocked), out 199 → 160."*), home layers (medium: *"Only 1 clean home layer"*, *"If
Grey hoodie goes to laundry: home 21 → 12, out 199 → 181."*), ties (medium: *"2 clean
ties"*, *"If Navy tie goes to laundry: formal 4 → 2, smart 14 → 13."*), smart tops
(medium), dress layers (medium), and the six home/out top/bottom/layer groups (medium).

Bottlenecks are sorted high → medium → good, then by clean count. The Insights panel
shows the top 4 non-good items as "Laundry risk".

## Wishlist sandbox

`simulateWishlistItem` builds a hypothetical item (id `wishlist-preview`) from the draft
and runs the same fast enumeration, so the "+N new outfits" number is exact for any
combination of category, subcategory, colour, warmth and contexts. It returns:

- `newCount` and `byPool` — the exact ROI and pool breakdown.
- `newOutfits` — up to 6 example new looks (distinct tops/bottoms first).
- `fillsGaps` — structured fills:
  - `missing` — the draft matches an archetype (category + subcategory + colour +
    overlapping context), e.g. *"Fills the “White formal shirt” gap — +38 new outfits."*
  - `orphan` — the new looks give an existing orphan piece more outfits, e.g. *"Gives
    Burgundy tie 2 more looks (was 2)."*
  - `bottleneck` — the piece joins a high/medium bottleneck group and adds looks in its
    pools, e.g. *"Only 1 clean formal shirt — adds +4 formal looks and a spare for
    laundry days."* Also fires when a pool goes from 0 to N (e.g. the formal pool when
    the only formal shirt is in laundry).
- `reason`, `duplicate`, `archetypeId`.

Sample simulations in the default cold, clean state:

| Draft | New outfits | Breakdown | Fills |
|---|---|---|---|
| Navy hoodie | +27 | 9 home, 18 out | missing navy hoodie, home layers, out layers |
| White shirt | +38 | 4 formal, 6 smart, 28 out | missing white formal shirt, orphan 17, formal shirts, smart tops, out tops |
| Navy jumper | +102 | 7 smart, 95 out | missing navy jumper, smart tops, dress layers, out layers, out tops |
| Plain burgundy tie | +3 | 2 formal, 1 smart | missing plain burgundy tie, ties |
| Black smart trousers (smart-only override) | +52 | 13 smart, 39 out | missing black smart trousers, dress trousers, out bottoms |
| Black trousers (derived formal+smart) | +57 | 4 formal, 14 smart, 39 out | missing black smart trousers, orphan 17, dress trousers, out bottoms |

A piece that cannot be worn anywhere valid (a layer in warm weather, a tie with only
home/out contexts, a tie under the Smart casual pack, a dress-context T-shirt) returns
`newCount: 0`, no examples and no fills; the drawer explains why.

### Persistence and conversion

- `PersistedState.wishlist?: WishlistItem[]`, default `[]`.
- `normalizeWishlist` validates every field on load: known category, subcategory that
  belongs to that category, known colour, integer warmth 1–5, non-empty name, unique
  id; contexts are filtered to `home | out | dress` and default to `["home", "out"]`
  when empty; `uniform` is kept in canonical order (`formal`, `smart`), `smartCasual` is
  a boolean, and `createdAt` falls back to `""`. Corrupt or legacy state without a
  wishlist loads as `[]`.
- **Save** appends a `WishlistItem` with a `wish-…` id and timestamp.
- **Remove** deletes it from the list.
- **Add to wardrobe** converts a saved item (or the current draft) with
  `wishlistItemToItem`: a real `Item` with a `custom-…` id, the same derived uniform /
  smart-casual flags and defaults as the simulation, `custom: true`, tags `["custom",
  "wishlist"]` and a note. It is appended to `addedItems`, removed from the wishlist,
  and the app switches to Wardrobe. Converted pieces immediately count as owned (a
  second navy hoodie simulation then reads "Second navy hoodie").

## UI

- **Insights → What to add next** (`section.gap-analyzer`): the top 5 candidates with
  rank, colour tile, +N new outfits, pool chips (Formal / Smart / Smart-casual / Home /
  Out), reason, editorial note, up to 4 example looks and a **Try in wishlist** button;
  an "At school" row of dress-gap chips when School uniform is the dress pack (or "For
  smart-casual days" under the Smart casual pack; hidden when no dress pack is on) that
  also opens the sandbox prefilled; and a "Laundry risk" list of the top 4 high/medium
  bottlenecks. A "Wishlist sandbox" button in the panel head opens the drawer.
- **Insights → Orphan pieces — style it 3 ways** (`section.orphan-panel`): one card per
  orphan with the piece header (tap to open the item), reason, up to 3 look previews
  (tap a look to open the piece) and an unlock tile when fewer than three looks exist.
  Empty state when every clean piece has 3+ looks.
- **Wishlist drawer** (`aside.drawer--wishlist`, "Try a piece before you buy"): quick
  picks (Navy jumper, White shirt, Grey jumper, Navy hoodie, Black smart trousers, Extra
  tie), name, category segmented control, type/colour selects, warmth 1–5 segmented
  control, Home/Out/At school (or Smart casual / Dress code) context toggles, a
  dress-code hint when relevant, the live +N result with pool chips, reason, gap fills,
  example looks, **Save to wishlist** and **Add to wardrobe**, plus the saved list with
  per-item live +N, **Try**, **Add to wardrobe** and remove. Reachable from the Insights
  panel and the sidebar "Wishlist sandbox" card (desktop); on mobile it opens from the
  Insights panel, keeping the topbar at its existing two buttons.
- Design follows the existing editorial language: Fraunces display numbers for the ROI,
  Manrope UI text, paper cards with hairline borders, rust/navy/gold accents, and the
  same drawer/modal patterns as Laundry and Presets. All new controls are at least 44px
  tall on mobile (≤1020px), and the layouts were checked at 414×896 and 390×844 with
  zero horizontal overflow.

## Performance

Measured by `scripts/gap-check.mjs` on the 18-piece wardrobe (Node, after a warm-up
call; timings vary by a few milliseconds between runs):

| Call | Time |
|---|---|
| `analyzeGaps` cold (baseline 5 pools + 31 candidates + top 5 examples + orphans + bottlenecks) | ~10–16 ms |
| `analyzeGaps` warm (layers skipped) | ~2–3 ms |
| `analyzeGaps` with a wash-day laundry list | ~1–2 ms |
| `simulateWishlistItem` (baseline + enumeration + examples + fills) | ~1–4 ms |
| `countNewOutfitsForDraft` (saved-list counts) | <1 ms |

The Insights tab memoizes `analyzeGaps` on items, laundry, worn, weather, date, learning
and rules, and the drawer memoizes the simulation on the draft.

## Tests

- `node scripts/gap-check.mjs` — **136 checks**: exports, archetype taxonomy coverage,
  ranked top-5 candidates with `newCount > 0`, exact counts vs `generateOutfits` (cold,
  mild, warm, Smart casual pack, no dress pack, laundry scenario), pool breakdowns,
  dress gaps, duplicate detection, orphans (cold/mild/warm, wash-day 2-look and 0-look,
  smart pack and no dress pack explanations, validity of every look), bottlenecks
  (formal shirts, ties, dress trousers, smart tops, dress layers, home layers, sorting,
  impact consistency, laundry-blocked state, warm layers off), wishlist simulation
  (hoodie, white shirt, navy jumper, tie, useless pieces, smart-trouser override vs
  derived, orphan rescue, exact counts, wardrobe total increase), conversion,
  determinism, storage normalisation/round-trip, and performance bounds.
- A Playwright browser harness (run locally, not committed) — **78 checks**: Insights
  sections render with 5 ranked candidates, examples, dress chips and laundry risk;
  cold/warm/wash-day orphans (cards, looks, unlock tiles, look/header open the item
  modal); wishlist open from a candidate, prefilled controls, live simulation changes
  (accessory → +3, white shirt → +10, useless tie → +0, tie back on → +3), save, three
  saves including the smart-trouser override, try saved, remove, reload persistence,
  convert saved to wardrobe (19 items, wishlist cleared, toast), converted piece affects
  later simulations, add draft directly, convert the smart trousers with the override
  intact; pack-awareness UI (School uniform off → "For smart-casual days" and
  smart-casual pools, both dress packs off → no dress section and home/out pools only,
  reset packs restores "At school"); mobile 414×896 and 390×844 no overflow, 44px
  targets, console clean.

## Known limits

- The archetype table is a curated 31-entry taxonomy, not an exhaustive search of every
  colour × subcategory × warmth × context combination. Adding an entry to
  `GAP_ARCHETYPES` is enough to include it in the ranking.
- The analyzer reports the engine's real behaviour rather than overriding its rules:
  ties only count for dress days, layers are off in warm weather, and the casual
  hoodie-with-trousers rule keeps hoodies and track jackets out of dress looks. The
  sandbox shows +0 and explains when a draft cannot be worn.
- Archetype overrides (`uniform` / `smartCasual`) are carried on the draft and saved
  item so a piece like black smart trousers simulates exactly as the archetype describes;
  editing category, type or colour in the drawer clears the overrides and falls back to
  the derived flags.
- By definition an orphan has at most two valid outfits, so "style it 3 ways" shows
  every valid look it has (up to three) and fills any remaining slot with an unlock
  hint.
- Example looks in the gap list and sandbox are ranked by colour harmony and weather
  fit rather than the full engine score, so they do not display a score; orphan looks
  come from the full engine run and do show theirs.
