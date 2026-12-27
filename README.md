# Wardrobed — public demo

**An outfit studio that shows its work.** A clean wardrobe, a deterministic stylist with visible rules, toggleable constraint packs, laundry tracking and weekly planning — running entirely in the browser with zero setup and no account.

[**Live demo → wardrobed-demo.vercel.app**](https://wardrobed-demo.vercel.app)

![Wardrobed Today view](docs/screenshots/today.jpg)

## What this is

Wardrobed is a personal wardrobe app rebuilt as a **public, data-free demo**. Everything you see is generated for this repo:

- **18-piece procedural wardrobe** — flat-lay garments drawn from scratch with PIL + numpy (`scripts/make_demo_wardrobe.py`), then projected onto a wooden mannequin as worn sprites (`scripts/make_worn_sprites.py`). No photos, no personal data.
- **Constraint packs** — School uniform, Smart casual and Casual. Each pack owns a set of rules; toggle a whole pack or a single rule and the stylist adapts immediately.
- **Deterministic stylist** — colour theory, silhouette/fabric affinity, weather fit, freshness and rotation scoring. No LLM in the loop, no network call, same inputs → same picks.
- **Pretrained priors** — a brand-new visitor gets good looks straight away from a small learning profile; your own picks, edits, shuffles and wears gradually take over.
- **Optional BYOK AI** — bring your own OpenAI / OpenRouter / Anthropic / OpenAI-compatible key for garment auto-tagging and outfit captions. The key lives in `localStorage` only and requests go straight from your browser to the provider.
- **Local-first** — wardrobe edits, laundry, plan, learning and AI settings are saved in `localStorage`. There is no backend.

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

## Features

### Today
Two looks a day — **home** plus a second slot that depends on the active dress-code pack: **At school** (School uniform), **Smart casual** (Smart casual), or **Out & about** on weekends. Each look card shows the mannequin, score, five-check scorecard (colour, style, weather, freshness, layers), palette and a plain-English "Why this works" breakdown. Shuffle, edit, style, save to week, save as preset, log a wear or send to laundry.

### Week
Plan the week ahead in one tap. The planner rotates pieces, avoids repeating the same look, respects the weekday schedule and only uses clean items. Re-plan or shuffle individual slots, or open the editor to pick your own.

### Wardrobe
Search, filter by category, dress-code pool or use type, favourite pieces, toggle laundry, and open any piece for its full spec sheet (uniform roles, contexts, warmth, condition, combo count). Add new pieces with a photo: the app removes a plain background and detects the colour family in the browser — no API key needed.

### Insights
Wardrobe health at a glance: active constraint packs, clean-look counts per slot, bottlenecks, small moves that unlock more outfits, neglected pieces, the most versatile pieces, tie rules, condition checks, palette breakdown and gaps.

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
- **esbuild**-bundled Node check scripts for the engine and weather client

## Project structure

```
src/
  App.tsx                 app shell, state, routing between views
  types.ts                items, outfits, constraint packs, AI settings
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
  components/             Today, Week, Wardrobe, Insights, Editor, drawers, modals
  assets/
    wardrobe/             procedural flat-lay PNG sources
    wardrobe-opt/         optimised WebP flat-lays used by the app
    worn/                 worn-on-mannequin PNG sources
    worn-opt/             optimised WebP worn sprites (full + compact)
scripts/
  make_demo_wardrobe.py   draws the 18 flat-lays + contact sheet
  make_worn_sprites.py    projects flat-lays onto the mannequin + variants
  optimize_images.py      PNG → WebP (wardrobe, worn, compact)
  validate_items.mjs      demo wardrobe data checks
  engine-check.mjs        engine, constraint packs, presets, learning, storage checks
  weather-check.mjs       weather client unit checks + live Open-Meteo checks
docs/
  screenshots/            app screenshots
  demo-wardrobe-sheet.png flat-lay contact sheet
  worn-contact-sheet.png  worn sprite contact sheet
```

## Getting started

```bash
npm install
npm run dev        # http://127.0.0.1:5180
npm run build      # tsc --noEmit && vite build
npm run preview    # serve the production build
```

### Checks

```bash
npm run check          # items + engine + weather
npm run check:items    # validates the 18-item demo wardrobe
npm run check:engine   # 144 engine / constraint-pack / preset / learning / storage checks
npm run check:weather  # weather client checks (includes live Open-Meteo calls)
```

### Regenerating the demo art

```bash
python3 -m pip install -r scripts/requirements.txt
python3 scripts/make_demo_wardrobe.py     # flat-lays → src/assets/wardrobe + docs/demo-wardrobe-sheet.png
python3 scripts/make_worn_sprites.py      # worn sprites → src/assets/worn + contact sheets
python3 scripts/optimize_images.py        # WebP outputs → src/assets/wardrobe-opt, worn-opt
```

## Deploying

The repo is a static Vite build and deploys to Vercel as-is (`vercel.json` sets the framework, build command and output directory):

```bash
vercel --prod
```

## Privacy

- No analytics, no cookies, no backend.
- Wardrobe state lives in `localStorage` (`wardrobed-state-v1`); AI settings live in `wardrobed-ai-v1`.
- The only network requests are the optional live weather lookup (Open-Meteo) and, if you add a key, requests to the AI provider you configured.
- Reset everything from **Rules & settings → Your data → Reset local data**.

## License

[MIT](LICENSE)

## Credits

- Fonts: [Fraunces](https://fonts.google.com/specimen/Fraunces) and [Manrope](https://fonts.google.com/specimen/Manrope) via Fontsource (SIL Open Font License).
- Icons: [lucide](https://lucide.dev) (ISC).
- Liquid glass: vendored `liquid-glass` assets under `public/vendor/liquid-glass/` (MIT, see its `LICENSE`).
- Weather: [Open-Meteo](https://open-meteo.com).
