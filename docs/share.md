# Shareable look card — PNG export + URL-encoded looks

Wardrobed's "Why this works" card can be shared two ways, both deterministic, client-side
and account-free:

1. **A designed PNG card** — a 1080×1350 image drawn on a `<canvas>` with the mannequin,
   outfit title, five-check scorecard (Colour / Style / Weather / Freshness / Layers with
   dots, total /25 and Pass badge), palette chips, slot/day/weather, reasons and the
   Wardrobed wordmark. It is rendered from the look's data and worn sprites, not a DOM
   screenshot.
2. **A URL-encoded look** — the whole look is packed into a URL-safe base64 `?look=...`
   parameter. Opening the link shows a read-only shared look page with the same card
   design, the mannequin rendered from the demo items, the scorecard and reasons, plus a
   CTA to open the demo. No backend, no account, no AI.

The pure encoding/validation module is `src/lib/share.ts`; the canvas renderer is
`src/lib/shareCard.ts`; the UI is `src/components/ShareLookModal.tsx` (share sheet) and
`src/components/SharedLookView.tsx` (read-only page). `src/App.tsx` checks for the
`look` parameter before mounting the app shell, so a shared link never touches
`localStorage`, never fetches weather and never shows the editor.

## API (`src/lib/share.ts`)

```ts
buildSharedLook(outfit, items, { dressPack?, checks?, reasons?, title? }) -> SharedLook
encodeSharedLook(look) -> string                 // unpadded URL-safe base64
decodeSharedLook(param) -> { ok: true, look } | { ok: false, error }
resolveSharedItems(look, baseItems) -> Item[]    // demo item or synthetic fallback
sharedLookToOutfit(look) -> Outfit               // for LookMannequin
sharedLookCheckTotal(look) / sharedLookCheckMax(look) / sharedLookPassed(look)
sharedLookUrl(look, base?) -> string             // full URL or "?look=..."
readSharedLookParam(search, hash) -> string | null
shareCardFileName(look) -> string                // wardrobed-look-<slug>.png
toBase64Url(bytes) / fromBase64Url(text)         // strict, unpadded base64url
```

Constants: `SHARE_PARAM = "look"`, `SHARE_VERSION = 1`, `SHARE_CARD_WIDTH = 1080`,
`SHARE_CARD_HEIGHT = 1350`, `SHARE_CHECK_KEYS` / `SHARE_CHECK_LABELS`,
`SHARE_MAX_ITEMS = 8`, `SHARE_MAX_REASONS = 4`, `SHARE_MAX_PALETTE = 8`.

`SharedLook` carries `version`, `title`, `slot`, `dayType`, `weather`, `score`, `checks`,
`reasons`, `palette`, `items`, and optional `inner`, `styling` and `dressPack`. Each
`SharedLookItem` carries `id`, `role` (`top` / `bottom` / `layer` / `tie`), `name`,
`shortName`, `category`, `subcategory`, `color`, `colorLabel`, `colorHex` and optional
`secondaryHex`.

`buildSharedLook` reads the outfit's existing `checks` (falling back to `outfitChecks`)
and the first three reasons, dedupes the palette by hex, keeps styling only for pieces
in the look (keys sorted) and clamps score to 0–100 and check scores to 1–5. It is
deterministic: the same outfit and items always produce the same `SharedLook`.

## Wire format

The JSON payload uses short keys to keep the URL compact (a typical 3-piece look is
~1.3k characters):

| Key | Meaning |
|---|---|
| `v` | Version (`1`) |
| `t` | Outfit title |
| `s` / `d` / `w` | Slot (`home` / `dress` / `out`), day type (`formal` / `smart` / `weekend`), weather (`cold` / `mild` / `warm`) |
| `sc` | Match score (0–100) |
| `c` | Checks as `[key, label, score]` triples |
| `r` | Reasons (strings) |
| `p` | Palette as `[label, hex]` pairs |
| `i` | Items: `{ i: id, r: role, n: name, s: shortName, c: category, u: subcategory, f: colour family, l: colour label, h: hex, x?: secondaryHex }` |
| `n` | Optional inner layer (`thermal` / `vest`) |
| `y` | Optional styling map (`{ [itemId]: { sleeves?, tuck?, zip? } }`) |
| `k` | Optional dress pack (`"uniform"` / `"smart"` / `null`) |

`encodeSharedLook` serialises this object with `JSON.stringify`, UTF-8 encodes it and
writes unpadded base64url (`A–Z a–z 0–9 - _`). `fromBase64Url` is strict: it rejects
non-alphabet characters, lengths ≡ 1 (mod 4) and non-canonical trailing bits, so each
byte sequence has exactly one valid encoding. `decodeSharedLook` tolerates surrounding
whitespace and trailing `=` padding, then validates the payload.

## Validation, sanitising and fallbacks

`decodeSharedLook` returns `{ ok: false, error }` with one of `empty`, `encoding`,
`json`, `version`, `payload` or `pieces`:

- **Empty / missing** — non-string, blank or whitespace-only params → `empty`.
- **Bad base64url** — invalid characters, impossible length or non-canonical bits →
  `encoding`; invalid UTF-8 or non-JSON bytes → `json`.
- **Wrong shape** — non-object JSON, wrong `v`, bad slot/day type/weather, missing or
  invalid checks (all scores outside 1–5), or no usable items → `payload` / `pieces`.
- **Lenient fields** — unknown extra keys are ignored; hex colours are lowercased and
  3-digit hex is expanded, invalid hex falls back to `#9a9b9c`; invalid colour families
  fall back to `grey`; category/subcategory fall back from the role; duplicate item ids
  are dropped; items are capped at 8, reasons at 4, palette at 8; checks are deduped and
  sorted into canonical order; control characters are stripped and whitespace collapsed;
  styling for unknown ids or invalid values is dropped; invalid `inner`/`dressPack`
  values are omitted. Missing title, score or palette are derived from the items/checks.

**Unknown or missing item ids** never crash the shared view. `resolveSharedItems`
returns the real demo item when the id exists with a matching category (so the mannequin
uses the worn sprites and flat-lay images); otherwise it synthesises an `Item` from the
encoded name, colour label, hex, category and role (`custom: true`, no image). The
mannequin then draws a coloured fallback piece with the encoded short name, and the
pieces list still shows the encoded names and colours. An id that exists in the demo
wardrobe but is used for the wrong role (e.g. top `01` as a bottom) is treated as
unknown and rendered from the encoded data instead of the wrong garment.

## PNG card renderer (`src/lib/shareCard.ts`)

`renderShareCard(look, baseItems)` returns a 1080×1350 `<canvas>`; `shareCardBlob(look,
baseItems)` resolves to an `image/png` `Blob`. The renderer:

- waits for the Fraunces and Manrope web fonts (`document.fonts.load` + `fonts.ready`);
- loads the mannequin figure SVG and each piece's worn sprite (respecting styling
  variants such as rolled sleeves, tucked tops and open zips) or flat-lay image, with an
  in-memory cache; missing images fall back to drawn garment blocks (and a tie silhouette
  for ties);
- draws the paper background with a deterministic seeded grain, the rounded card, the
  rust hanger mark + **Wardrobed.** wordmark + "Deterministic outfit studio" tagline,
  slot/day/weather pills, the 448×560 mannequin stage, the "Why this works" eyebrow,
  fitted title (44→32px, max 3 lines), score pill, meta chips (slot, day type, weather,
  inner layer), palette chips, piece rows, the dark scorecard panel (five rows with
  numbered badges, labels, five dots each, scores, total /25 and Pass badge when every
  check is ≥ 4), up to three reasons, and the footer
  (`wardrobed-demo.vercel.app` · "No AI · No account · Same inputs, same look").

The card is drawn at 1× (1080×1350) and exported with `canvas.toBlob("image/png")`.
Nothing is uploaded; the same look produces the same card.

## UI

- **Share actions** — a **Share** button in each `LookCard` actions row (after **Save to
  week**) and a **Share** pill in the scorecard header inside "Why this works". Both open
  the same share sheet for that look.
- **Share sheet** (`ShareLookModal`, portalled to `document.body`) — dialog with
  `role="dialog"`, `aria-modal="true"`, `aria-labelledby="share-title"`, Escape/backdrop/
  close-button dismissal, body scroll lock and focus on the close button. It shows the
  rendered card preview (`<img>` with alt text), **Download PNG** (anchor download with a
  deterministic filename), **Copy link** (clipboard API with a textarea fallback + toast)
  and a read-only link field. When the browser supports the Web Share API with files
  (`navigator.share` + `navigator.canShare({ files })`), a **Share…** button appears and
  shares the PNG file with a title/text; if sharing is unavailable or fails (other than
  an abort), it falls back to downloading the PNG.
- **Read-only shared view** (`SharedLookView`) — rendered instead of the app shell when
  `?look=...` (or `#look=...`) is present. It shows the Wardrobed topbar, a "Shared from
  Wardrobed · read-only" intro, the look card (mannequin from demo items, meta badges,
  title, piece list, styling chips, always-open five-check scorecard, reasons, palette)
  and a dark CTA panel ("Open the demo — try it yourself") plus topbar/footer links to
  the clean demo URL. The CTA strips the `look` parameter.
- **Broken link state** — invalid, empty or corrupt params show a friendly "This look
  link is broken." card explaining the link may be incomplete or edited, with an **Open
  the demo** CTA. No error details are exposed.
- **Mobile** — the share sheet becomes a full-height sheet (≤720px) with a 44px close
  button, a two-column action grid (or a single full-width Download PNG when native
  share is unavailable), a stacked link field + Copy link button, and 44px targets
  throughout. The shared view collapses to one column (mannequin on top, details below)
  with 44px CTAs. Zero horizontal overflow at 414×896 and 390×844.

## Privacy

- The look link contains only the look data listed above — no account, no device id, no
  timestamps, no wardrobe history, no wear counts, no AI settings.
- The shared view does not read or write `localStorage` and makes no weather/AI requests.
- The PNG is rendered locally in the browser; nothing is uploaded.
- Links are not encrypted: anyone with the link can read the encoded look. The demo
  wardrobe contains no personal data.

## Screenshots

- `docs/screenshots/share-modal.jpg` — desktop share sheet with the rendered card preview, Download PNG and Copy link.
- `docs/screenshots/share-card.png` — the exported 1080×1350 card PNG.
- `docs/screenshots/shared-look.jpg` — desktop read-only shared look page.
- `docs/screenshots/share-broken.jpg` — friendly broken-link state.
- `docs/screenshots/mobile-share-sheet.jpg` — mobile 390×844 share sheet with Download PNG, Share… and Copy link.
- `docs/screenshots/mobile-shared-look.jpg` — mobile 390×844 read-only shared look.

## Tests

- `node scripts/share-check.mjs` (`npm run check:share`, also in `npm run check`) —
  **118 checks**: exports/constants, strict base64url (round-trips, URL-safe alphabet,
  invalid characters, length mod 4, non-canonical bits, known vector), building looks
  from real engine outfits (title, score, checks, reasons, palette, items, overrides,
  missing ids, clamping, dedupe, styling, inner layer), encode/decode round-trips
  (deterministic, padded/whitespace tolerant, unicode, all slot × day × weather looks,
  rich 5-piece look with 2 layers + tie + styling + thermal), scorecard helpers, 23
  invalid-input cases, 250 fuzzed params, lenient sanitising, unknown-id fallback
  (ghost, mixed, id/category mismatch, bad hex, single piece), URL helpers, filename
  generation and a 500-cycle performance bound (~40 ms).
- `node ~/.capy/work/pw/demo-share-check.mjs --base http://127.0.0.1:5190` — **91
  browser checks**: Share buttons on both look cards, dialog a11y, 1080×1350 preview
  (non-blank), URL-safe `?look=` link decoding to the look payload, PNG download event
  (filename, PNG signature, 1080×1350 dimensions), Copy link clipboard + toast, Escape
  close, scorecard share action, read-only shared view in a fresh context (title,
  mannequin images, five scorecard rows, total/pass parity, reasons, pieces, palette,
  meta, no app shell, clean CTA URL, CTA lands on the demo), broken-link states
  (garbage, empty, wrong version, non-JSON), unknown-id fallback (all-ghost and mixed
  known/ghost), desktop overflow 0 and console clean, mobile 414×896 and 390×844
  (overflow 0, modal fit, preview fit, 44px targets, close 44px, a11y labels, Web Share
  API with files + toast, Copy link, Download PNG, shared view, broken state, console
  clean) and the no-Web-Share fallback (Download PNG only).
- The rest of the suite (`npm run check`, `npm run check:surface`, `demo-check.mjs`,
  `demo-editor-check.mjs`, `demo-gap-check.mjs`, `demo-packing-check.mjs`) stays green
  with the share actions in place.
