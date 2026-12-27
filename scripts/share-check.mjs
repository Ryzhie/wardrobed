// Wardrobed public demo — shareable look card check.
// Usage: node scripts/share-check.mjs [--root /path/to/wardrobed-public]
// Bundles src/data/items.ts + src/lib/outfits.ts + src/lib/packs.ts +
// src/lib/share.ts + src/lib/date.ts with the repo's own esbuild, then checks
// base64url, encode/decode round-trips, URL-safe output, determinism, invalid
// input handling, lenient sanitising, unknown-id fallback, URL helpers and
// filename generation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const argRoot = process.argv.indexOf('--root');
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = argRoot > -1 ? process.argv[argRoot + 1] : process.env.WARDROBED_ROOT || path.resolve(SCRIPT_DIR, '..');

const results = [];
function check(id, ok, detail = '') {
  results.push({ id, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ' :: ' + detail : ''}`);
}

if (!fs.existsSync(path.join(ROOT, 'src/lib/share.ts'))) {
  console.error(`No src/lib/share.ts under ${ROOT}`);
  process.exit(2);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wardrobed-share-'));
const bundlePath = path.join(tmpDir, 'bundle.mjs');
const esbuild = await import(pathToFileURL(path.join(ROOT, 'node_modules/esbuild/lib/main.js')).href);
const entry = `
import { BASE_ITEMS, itemById } from ${JSON.stringify(path.join(ROOT, 'src/data/items.ts'))};
import * as outfits from ${JSON.stringify(path.join(ROOT, 'src/lib/outfits.ts'))};
import * as packs from ${JSON.stringify(path.join(ROOT, 'src/lib/packs.ts'))};
import * as share from ${JSON.stringify(path.join(ROOT, 'src/lib/share.ts'))};
import * as date from ${JSON.stringify(path.join(ROOT, 'src/lib/date.ts'))};
globalThis.__WARDROBED_SHARE__ = { BASE_ITEMS, itemById, outfits, packs, share, date };
`;
const built = await esbuild.build({
  stdin: { contents: entry, resolveDir: ROOT, loader: 'ts' },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
  plugins: [
    {
      name: 'stub-glob',
      setup(b) {
        b.onLoad({ filter: /items\.ts$/ }, (args) => {
          let code = fs.readFileSync(args.path, 'utf8');
          code = code.replace(/import\.meta\.glob\([\s\S]*?\n\}\)/g, '({} as Record<string, string>)');
          return { contents: code, loader: 'ts' };
        });
      },
    },
  ],
});
fs.writeFileSync(bundlePath, built.outputFiles[0].text);
await import(pathToFileURL(bundlePath).href);
fs.rmSync(tmpDir, { recursive: true, force: true });

const { BASE_ITEMS: ITEMS, outfits, packs, share, date } = globalThis.__WARDROBED_SHARE__;
const {
  SHARE_PARAM,
  SHARE_VERSION,
  SHARE_CARD_WIDTH,
  SHARE_CARD_HEIGHT,
  SHARE_CHECK_KEYS,
  SHARE_CHECK_LABELS,
  SHARE_MAX_ITEMS,
  SHARE_MAX_REASONS,
  SHARE_MAX_PALETTE,
  toBase64Url,
  fromBase64Url,
  buildSharedLook,
  encodeSharedLook,
  decodeSharedLook,
  resolveSharedItems,
  sharedItemToItem,
  sharedLookToOutfit,
  sharedLookCheckTotal,
  sharedLookCheckMax,
  sharedLookPassed,
  sharedLookUrl,
  readSharedLookParam,
  shareCardFileName,
} = share;

const RULES = packs.resolveRules(undefined);
const TODAY = '2026-12-27';
const b64 = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value), 'utf8').toString('base64url');
const wireOf = (look) => JSON.parse(Buffer.from(encodeSharedLook(look), 'base64url').toString('utf8'));
const encodeWire = (wire) => b64(JSON.stringify(wire));
const clone = (value) => JSON.parse(JSON.stringify(value));

function makeLook(slot = 'home', dayType = 'weekend', weather = 'mild', seed = 0) {
  const list = outfits.generateOutfits({
    items: ITEMS,
    laundry: [],
    slot,
    dayType,
    weather,
    worn: {},
    todayIso: TODAY,
    seed,
    limit: 6,
    rules: RULES,
  });
  if (list.length === 0) return null;
  const outfit = outfits.withReasons(list[0], ITEMS, {}, TODAY, RULES);
  return { outfit, look: buildSharedLook(outfit, ITEMS, { dressPack: RULES.dressPack }) };
}

/* ------------------------------------------------------------------ */
/* A. Exports & constants                                              */
/* ------------------------------------------------------------------ */

const exportNames = [
  'SHARE_PARAM',
  'SHARE_VERSION',
  'SHARE_CARD_WIDTH',
  'SHARE_CARD_HEIGHT',
  'SHARE_CHECK_KEYS',
  'SHARE_CHECK_LABELS',
  'toBase64Url',
  'fromBase64Url',
  'buildSharedLook',
  'encodeSharedLook',
  'decodeSharedLook',
  'resolveSharedItems',
  'sharedItemToItem',
  'sharedLookToOutfit',
  'sharedLookCheckTotal',
  'sharedLookCheckMax',
  'sharedLookPassed',
  'sharedLookUrl',
  'readSharedLookParam',
  'shareCardFileName',
];
check('exports: share module surface', exportNames.every((name) => share[name] !== undefined), exportNames.filter((n) => share[n] === undefined).join(', ') || `${exportNames.length} exports`);
check('constants: card is 1080x1350', SHARE_CARD_WIDTH === 1080 && SHARE_CARD_HEIGHT === 1350, `${SHARE_CARD_WIDTH}x${SHARE_CARD_HEIGHT}`);
check('constants: param + version', SHARE_PARAM === 'look' && SHARE_VERSION === 1, `${SHARE_PARAM} v${SHARE_VERSION}`);
check(
  'constants: five check keys in order',
  JSON.stringify(SHARE_CHECK_KEYS) === JSON.stringify(['colour', 'style', 'weather', 'freshness', 'layers']) &&
    SHARE_CHECK_KEYS.every((key) => typeof SHARE_CHECK_LABELS[key] === 'string' && SHARE_CHECK_LABELS[key].length > 2),
  SHARE_CHECK_KEYS.map((key) => SHARE_CHECK_LABELS[key]).join(' / '),
);

/* ------------------------------------------------------------------ */
/* B. Base64url                                                        */
/* ------------------------------------------------------------------ */

const allBytes = new Uint8Array(256);
for (let i = 0; i < 256; i++) allBytes[i] = i;
const encodedAll = toBase64Url(allBytes);
const decodedAll = fromBase64Url(encodedAll);
check('base64url: 0..255 round-trip', decodedAll !== null && decodedAll.length === 256 && decodedAll.every((b, i) => b === i), `${encodedAll.length} chars`);
check('base64url: empty round-trip', toBase64Url(new Uint8Array()) === '' && fromBase64Url('')?.length === 0);
let lengthOk = true;
for (let len = 1; len <= 12; len++) {
  const bytes = new Uint8Array(len).map((_, i) => (i * 37 + len * 11) & 255);
  const text = toBase64Url(bytes);
  const back = fromBase64Url(text);
  if (!back || back.length !== len || back.some((b, i) => b !== bytes[i])) lengthOk = false;
}
check('base64url: lengths 1..12 round-trip', lengthOk);
check('base64url: known vector', toBase64Url(new TextEncoder().encode('hello')) === 'aGVsbG8', toBase64Url(new TextEncoder().encode('hello')));
check('base64url: URL-safe alphabet only', /^[A-Za-z0-9_-]+$/.test(encodedAll) && !/[+/=]/.test(encodedAll), encodedAll.slice(0, 24) + '…');
check('base64url: rejects invalid characters', ['a+b', 'a/b', 'a b', 'a=b', 'a!b', 'é'].every((x) => fromBase64Url(x) === null));
check('base64url: rejects length % 4 === 1', ['a', 'abcde', 'abcdefghi'].every((x) => fromBase64Url(x) === null));
check('base64url: rejects non-canonical trailing bits', fromBase64Url('AB') === null && fromBase64Url('AAB') === null && fromBase64Url('AQ')?.length === 1 && fromBase64Url('AQI')?.length === 2);
check('base64url: rejects non-string input', fromBase64Url(null) === null && fromBase64Url(undefined) === null && fromBase64Url(123) === null);

/* ------------------------------------------------------------------ */
/* C. Build a real look                                                */
/* ------------------------------------------------------------------ */

const base = makeLook('home', 'weekend', 'mild', 0);
check('build: generated a home look', Boolean(base && base.look), base ? base.look.title : 'none');
const { outfit: baseOutfit, look: baseLook } = base;

check('build: version + context', baseLook.version === 1 && baseLook.slot === 'home' && baseLook.dayType === 'weekend' && baseLook.weather === 'mild', `${baseLook.slot}/${baseLook.dayType}/${baseLook.weather}`);
check('build: title matches outfitTitle', baseLook.title === outfits.outfitTitle(baseOutfit, ITEMS), baseLook.title);
check('build: score matches outfit', baseLook.score === Math.round(baseOutfit.score), `${baseLook.score}%`);
check('build: five checks in canonical order', baseLook.checks.length === 5 && baseLook.checks.every((c, i) => c.key === SHARE_CHECK_KEYS[i] && c.score >= 1 && c.score <= 5), baseLook.checks.map((c) => `${c.label} ${c.score}`).join(', '));
check('build: reasons capped at 3', baseLook.reasons.length >= 1 && baseLook.reasons.length <= 3, `${baseLook.reasons.length} reasons`);
check('build: palette non-empty + unique hex', baseLook.palette.length >= 1 && new Set(baseLook.palette.map((p) => p.hex)).size === baseLook.palette.length, baseLook.palette.map((p) => p.label).join(' / '));
check('build: items start with top + bottom', baseLook.items[0]?.role === 'top' && baseLook.items[1]?.role === 'bottom', baseLook.items.map((i) => `${i.role}:${i.id}`).join(', '));
check(
  'build: item carries id + name + colour + hex',
  baseLook.items.every((entry) => {
    const item = ITEMS.find((x) => x.id === entry.id);
    return Boolean(item) && entry.name === item.name && entry.shortName === item.shortName && entry.color === item.color && entry.colorLabel === item.colorLabel && entry.colorHex === item.colorHex && entry.category === item.category && entry.subcategory === item.subcategory;
  }),
  baseLook.items.map((i) => `${i.shortName} ${i.colorHex}`).join(', '),
);
check('build: deterministic output', JSON.stringify(buildSharedLook(baseOutfit, ITEMS, { dressPack: RULES.dressPack })) === JSON.stringify(baseLook));
check('build: dressPack carried when passed', baseLook.dressPack === 'uniform' && buildSharedLook(baseOutfit, ITEMS).dressPack === undefined, String(baseLook.dressPack));
check('build: title/reasons/checks overrides', (() => {
  const custom = buildSharedLook(baseOutfit, ITEMS, { title: '  Custom   title  ', reasons: ['One', 'Two', 'Three', 'Four'], checks: [{ key: 'colour', label: 'Colour', score: 5 }] });
  return custom.title === 'Custom title' && custom.reasons.length === 3 && custom.checks.length === 1 && custom.checks[0].score === 5;
})());
check('build: missing item ids skipped without crash', (() => {
  const ghost = { ...baseOutfit, topId: 'missing-top', bottomId: 'missing-bottom', layerIds: ['missing-layer'], accessoryId: 'missing-tie' };
  const look = buildSharedLook(ghost, ITEMS);
  return look.items.length === 0 && look.title === 'Wardrobed look' && look.checks.length === 5;
})());
check('build: computes checks when outfit has none', (() => {
  const bare = { ...baseOutfit, checks: undefined, reasons: [] };
  const look = buildSharedLook(bare, ITEMS);
  return look.checks.length === 5 && look.reasons.length === 0;
})());
check('build: score + check scores clamped', (() => {
  const wild = buildSharedLook({ ...baseOutfit, score: 150, checks: SHARE_CHECK_KEYS.map((key) => ({ key, label: SHARE_CHECK_LABELS[key], score: 9 })) }, ITEMS);
  const low = buildSharedLook({ ...baseOutfit, score: -20, checks: SHARE_CHECK_KEYS.map((key) => ({ key, label: SHARE_CHECK_LABELS[key], score: 0 })) }, ITEMS);
  return wild.score === 100 && wild.checks.every((c) => c.score === 5) && low.score === 0 && low.checks.every((c) => c.score === 1);
})());
check('build: palette dedupes by hex', (() => {
  const look = buildSharedLook({ ...baseOutfit, topId: '01', bottomId: '04', layerIds: [], layerId: undefined, accessoryId: undefined }, ITEMS);
  return look.palette.length === 1 && look.palette[0].hex === '#f1efe8';
})());

/* ------------------------------------------------------------------ */
/* D. Encode / decode round-trip                                       */
/* ------------------------------------------------------------------ */

const encoded = encodeSharedLook(baseLook);
check('encode: URL-safe characters only', /^[A-Za-z0-9_-]+$/.test(encoded) && !/[+/= ]/.test(encoded), `${encoded.length} chars`);
check('encode: compact URL length', encoded.length > 100 && encoded.length < 2000, `${encoded.length} chars`);
const decoded = decodeSharedLook(encoded);
check('decode: ok', decoded.ok === true, decoded.ok ? 'ok' : decoded.error);
check('round-trip: deep equal', decoded.ok && JSON.stringify(decoded.look) === JSON.stringify(baseLook));
check('round-trip: deterministic encode', encodeSharedLook(baseLook) === encoded && encodeSharedLook(decoded.look) === encoded);
check('round-trip: padded input tolerated', decodeSharedLook(`${encoded}==`).ok === true);
check('round-trip: surrounding whitespace tolerated', decodeSharedLook(`  ${encoded}\n`).ok === true);
check('round-trip: unicode title + reasons', (() => {
  const unicode = clone(baseLook);
  unicode.title = 'Café — “smart” look · ½';
  unicode.reasons = ['L’accord parfait — bleu et blanc.', 'Crème brûlée of outfits: 1–2–3.'];
  const round = decodeSharedLook(encodeSharedLook(unicode));
  return round.ok && round.look.title === unicode.title && JSON.stringify(round.look.reasons) === JSON.stringify(unicode.reasons);
})());

let matrixOk = true;
let matrixCount = 0;
const matrixFailures = [];
for (const slot of ['home', 'out', 'dress']) {
  for (const dayType of ['formal', 'smart', 'weekend']) {
    for (const weather of ['cold', 'mild', 'warm']) {
      const made = makeLook(slot, dayType, weather, 0);
      if (!made) continue;
      matrixCount += 1;
      const text = encodeSharedLook(made.look);
      const round = decodeSharedLook(text);
      const same = round.ok && JSON.stringify(round.look) === JSON.stringify(made.look) && /^[A-Za-z0-9_-]+$/.test(text);
      if (!same) {
        matrixOk = false;
        matrixFailures.push(`${slot}/${dayType}/${weather}`);
      }
    }
  }
}
check('matrix: every generated slot/day/weather look round-trips', matrixOk && matrixCount >= 12, `${matrixCount} looks${matrixFailures.length ? ' failed: ' + matrixFailures.join(', ') : ''}`);

const richOutfit = {
  id: 'rich-look',
  slot: 'dress',
  topId: '04',
  bottomId: '15',
  layerIds: ['08', '18'],
  layerId: '18',
  accessoryId: '16',
  dayType: 'formal',
  weather: 'cold',
  score: 91,
  reasons: ['Formal dress code met.', 'Layered for the cold.'],
  palette: [],
  checks: outfits.outfitChecks(
    { id: 'rich-look', slot: 'dress', topId: '04', bottomId: '15', layerIds: ['08', '18'], accessoryId: '16', dayType: 'formal', weather: 'cold', score: 91, reasons: [], palette: [] },
    ITEMS,
    {},
    TODAY,
    {},
    undefined,
    RULES,
  ),
  styling: { '04': { sleeves: 'rolled', tuck: 'in' }, '08': { zip: 'open' } },
  inner: 'thermal',
};
const richLook = buildSharedLook(richOutfit, ITEMS, { dressPack: 'uniform' });
check('rich look: 5 pieces with 2 layers + tie', richLook.items.map((i) => i.role).join(',') === 'top,bottom,layer,layer,tie', richLook.items.map((i) => `${i.role}:${i.id}`).join(', '));
check('rich look: inner + styling preserved', richLook.inner === 'thermal' && richLook.styling?.['04']?.sleeves === 'rolled' && richLook.styling?.['04']?.tuck === 'in' && richLook.styling?.['08']?.zip === 'open', JSON.stringify(richLook.styling));
const richRound = decodeSharedLook(encodeSharedLook(richLook));
check('rich look: round-trip deep equal', richRound.ok && JSON.stringify(richRound.look) === JSON.stringify(richLook));
check('rich look: styling keys sorted in wire', (() => {
  const wire = wireOf(richLook);
  return JSON.stringify(Object.keys(wire.y)) === JSON.stringify(['04', '08']);
})());
check('rich look: styling only for look items', (() => {
  const look = buildSharedLook({ ...richOutfit, styling: { '04': { sleeves: 'rolled' }, '01': { tuck: 'in' }, '08': { zip: 'bogus' } } }, ITEMS);
  return JSON.stringify(Object.keys(look.styling ?? {})) === JSON.stringify(['04']);
})());
check('rich look: legacy thermal flag maps to inner', buildSharedLook({ ...richOutfit, inner: undefined, thermal: true }, ITEMS).inner === 'thermal');
check('rich look: vest inner preserved', decodeSharedLook(encodeSharedLook(buildSharedLook({ ...richOutfit, inner: 'vest' }, ITEMS))).look?.inner === 'vest');

const richOutfitBack = sharedLookToOutfit(richRound.look);
check(
  'sharedLookToOutfit: ids + styling + inner + checks',
  richOutfitBack.topId === '04' &&
    richOutfitBack.bottomId === '15' &&
    JSON.stringify(richOutfitBack.layerIds) === JSON.stringify(['08', '18']) &&
    richOutfitBack.layerId === '18' &&
    richOutfitBack.accessoryId === '16' &&
    richOutfitBack.inner === 'thermal' &&
    richOutfitBack.styling?.['08']?.zip === 'open' &&
    richOutfitBack.checks?.length === 5 &&
    richOutfitBack.custom === true,
  `${richOutfitBack.topId}/${richOutfitBack.bottomId}/${richOutfitBack.layerIds?.join('+')}/${richOutfitBack.accessoryId}`,
);

check('scorecard: total/max/pass helpers', (() => {
  const passing = { ...baseLook, checks: SHARE_CHECK_KEYS.map((key) => ({ key, label: SHARE_CHECK_LABELS[key], score: 4 })) };
  const failing = { ...passing, checks: passing.checks.map((c, i) => (i === 2 ? { ...c, score: 3 } : c)) };
  const empty = { ...passing, checks: [] };
  return (
    sharedLookCheckTotal(passing) === 20 &&
    sharedLookCheckMax(passing) === 25 &&
    sharedLookPassed(passing) === true &&
    sharedLookPassed(failing) === false &&
    sharedLookCheckTotal(failing) === 19 &&
    sharedLookPassed(empty) === false
  );
})());

/* ------------------------------------------------------------------ */
/* E. Invalid input handling                                           */
/* ------------------------------------------------------------------ */

const invalidCases = [
  ['empty string', '', 'empty'],
  ['whitespace', '   \n\t ', 'empty'],
  ['null', null, 'empty'],
  ['undefined', undefined, 'empty'],
  ['number', 42, 'empty'],
  ['object', { look: 'x' }, 'empty'],
  ['bad characters', '!!!not-base64!!!', 'encoding'],
  ['length mod 4 = 1', 'a', 'encoding'],
  ['non-canonical bits', 'AB', 'encoding'],
  ['not json', b64('not json at all'), 'json'],
  ['json array', b64('[]'), 'payload'],
  ['json null', b64('null'), 'payload'],
  ['json string', b64('"hello"'), 'payload'],
  ['wrong version', encodeWire({ v: 2, t: 'x', s: 'home', d: 'weekend', w: 'mild', sc: 80, c: [['colour', 'Colour', 4]], r: [], p: [], i: [{ i: '01', r: 'top', n: 'Tee', s: 'Tee', c: 'top', u: 'tshirt', f: 'white', l: 'White', h: '#f1efe8' }] }), 'version'],
  ['missing version', encodeWire({ t: 'x' }), 'version'],
  ['missing slot', encodeWire({ v: 1, d: 'weekend', w: 'mild' }), 'payload'],
  ['bad slot', encodeWire({ v: 1, s: 'school', d: 'weekend', w: 'mild' }), 'payload'],
  ['bad day type', encodeWire({ v: 1, s: 'home', d: 'party', w: 'mild' }), 'payload'],
  ['bad weather', encodeWire({ v: 1, s: 'home', d: 'weekend', w: 'snowy' }), 'payload'],
  ['missing items', encodeWire({ v: 1, s: 'home', d: 'weekend', w: 'mild', c: [['colour', 'Colour', 4]] }), 'pieces'],
  ['empty items', encodeWire({ v: 1, s: 'home', d: 'weekend', w: 'mild', c: [['colour', 'Colour', 4]], i: [] }), 'pieces'],
  ['items all invalid', encodeWire({ v: 1, s: 'home', d: 'weekend', w: 'mild', c: [['colour', 'Colour', 4]], i: [{ i: '', r: 'top', n: 'x' }, { i: '01', r: 'hat', n: 'x' }, { i: '02', r: 'top', n: '' }] }), 'pieces'],
  ['missing checks', encodeWire({ v: 1, s: 'home', d: 'weekend', w: 'mild', i: [{ i: '01', r: 'top', n: 'Tee', s: 'Tee', c: 'top', u: 'tshirt', f: 'white', l: 'White', h: '#f1efe8' }] }), 'payload'],
  ['checks all invalid', encodeWire({ v: 1, s: 'home', d: 'weekend', w: 'mild', c: [['colour', 'Colour', 9], ['style', 'Style', 0], ['nope', 'Nope', 3]], i: [{ i: '01', r: 'top', n: 'Tee', s: 'Tee', c: 'top', u: 'tshirt', f: 'white', l: 'White', h: '#f1efe8' }] }), 'payload'],
];
for (const [label, input, expected] of invalidCases) {
  let result;
  try {
    result = decodeSharedLook(input);
  } catch (error) {
    result = { ok: true, threw: String(error) };
  }
  check(`invalid: ${label} -> ${expected}`, result.ok === false && result.error === expected, result.ok ? `ok=${result.ok}${result.threw ? ' threw=' + result.threw : ''}` : result.error);
}

const badUtf8 = Buffer.from([0xff, 0xfe, 0xfd, 0x80]).toString('base64url');
check('invalid: bad UTF-8 bytes -> json', decodeSharedLook(badUtf8).ok === false && decodeSharedLook(badUtf8).error === 'json');
check('invalid: wrong field types do not throw', (() => {
  const cases = [
    { v: 1, s: 'home', d: 'weekend', w: 'mild', c: 'nope', i: 'nope' },
    { v: 1, s: 'home', d: 'weekend', w: 'mild', c: [null, 3, 'x'], i: [null, 3, 'x'] },
    { v: 1, s: 'home', d: 'weekend', w: 'mild', c: [{ key: 'colour', score: '5' }], i: [{ i: 1, r: 2, n: 3 }] },
    { v: 1, s: 'home', d: 'weekend', w: 'mild', c: [['colour', 'Colour', 4]], i: [{ i: '01', r: 'top', n: 'Tee', s: 'Tee', c: 'top', u: 'tshirt', f: 'white', l: 'White', h: '#f1efe8' }], r: 'nope', p: 'nope', y: 'nope', n: 5, k: 7 },
  ];
  return cases.every((wire) => {
    const result = decodeSharedLook(encodeWire(wire));
    return typeof result.ok === 'boolean';
  });
})());

let fuzzOk = true;
let fuzzSeed = 20261227;
const rand = () => {
  fuzzSeed = (fuzzSeed * 1664525 + 1013904223) >>> 0;
  return fuzzSeed / 4294967296;
};
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_!@#$%^&*() =+/';
for (let i = 0; i < 250; i++) {
  const len = Math.floor(rand() * 90);
  let text = '';
  for (let j = 0; j < len; j++) text += alphabet[Math.floor(rand() * alphabet.length)];
  try {
    const result = decodeSharedLook(text);
    if (typeof result.ok !== 'boolean' || (result.ok === false && typeof result.error !== 'string')) fuzzOk = false;
  } catch {
    fuzzOk = false;
  }
}
check('invalid: 250 fuzzed params never throw', fuzzOk);
check('invalid: huge param rejected gracefully', (() => {
  const huge = b64('x'.repeat(200000));
  const result = decodeSharedLook(huge);
  return result.ok === false;
})());

/* ------------------------------------------------------------------ */
/* F. Lenient sanitising                                               */
/* ------------------------------------------------------------------ */

const validItem = { i: '01', r: 'top', n: 'White tee', s: 'White tee', c: 'top', u: 'tshirt', f: 'white', l: 'White', h: '#f1efe8' };
const validBottom = { i: '10', r: 'bottom', n: 'Blue jeans', s: 'Blue jeans', c: 'bottom', u: 'jeans', f: 'blue', l: 'Blue denim', h: '#3f6a9a' };
const validChecks = [['colour', 'Colour', 4], ['style', 'Style', 4], ['weather', 'Weather', 4], ['freshness', 'Freshness', 4], ['layers', 'Layers', 5]];
const baseWire = () => ({ v: 1, t: 'White tee + Blue jeans', s: 'home', d: 'weekend', w: 'mild', sc: 88, c: validChecks.map((c) => [...c]), r: ['Clean and easy.'], p: [['White', '#f1efe8'], ['Blue denim', '#3f6a9a']], i: [{ ...validItem }, { ...validBottom }] });

check('sanitise: extra fields ignored', (() => {
  const wire = { ...baseWire(), extra: { nested: true }, i: [{ ...validItem, junk: 'x' }, { ...validBottom }] };
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && !('extra' in result.look) && !('junk' in result.look.items[0]);
})());
check('sanitise: hex normalised + invalid hex falls back', (() => {
  const wire = baseWire();
  wire.i[0].h = '#ABC';
  wire.i[1].h = 'not-a-colour';
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.items[0].colorHex === '#aabbcc' && result.look.items[1].colorHex === '#9a9b9c';
})());
check('sanitise: invalid colour/category/subcategory fall back', (() => {
  const wire = baseWire();
  wire.i[0] = { ...validItem, c: 'hat', u: 'tie', f: 'neon', l: '' };
  const result = decodeSharedLook(encodeWire(wire));
  const item = result.look?.items[0];
  return result.ok && item.category === 'top' && item.subcategory === 'tshirt' && item.color === 'grey' && item.colorLabel === 'grey';
})());
check('sanitise: duplicate item ids deduped', (() => {
  const wire = baseWire();
  wire.i.push({ ...validItem, n: 'Duplicate tee' });
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.items.length === 2 && result.look.items[0].name === 'White tee';
})());
check('sanitise: items capped at SHARE_MAX_ITEMS', (() => {
  const wire = baseWire();
  for (let i = 0; i < 12; i++) wire.i.push({ ...validItem, i: `x${i}`, n: `Extra ${i}`, s: `Extra ${i}` });
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.items.length === SHARE_MAX_ITEMS;
})());
check('sanitise: missing title derived from items', (() => {
  const wire = baseWire();
  delete wire.t;
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.title === 'White tee + Blue jeans';
})());
check('sanitise: missing score derived from checks', (() => {
  const wire = baseWire();
  delete wire.sc;
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.score === 84;
})());
check('sanitise: missing palette derived from items', (() => {
  const wire = baseWire();
  delete wire.p;
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.palette.length === 2 && result.look.palette[0].hex === '#f1efe8';
})());
check('sanitise: checks sorted + deduped', (() => {
  const wire = baseWire();
  wire.c = [['layers', 'Layers', 5], ['colour', 'Colour', 4], ['colour', 'Colour again', 2], ['style', 'Style', 4]];
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.checks.map((c) => c.key).join(',') === 'colour,style,layers' && result.look.checks[0].score === 4;
})());
check('sanitise: control characters stripped', (() => {
  const wire = baseWire();
  wire.t = '  White\n\ntee  +  Blue   jeans  ';
  wire.r = ['Line one\nline two\u0007'];
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.title === 'White tee + Blue jeans' && result.look.reasons[0] === 'Line one line two';
})());
check('sanitise: styling for unknown ids + bad values dropped', (() => {
  const wire = baseWire();
  wire.y = { '01': { sleeves: 'rolled', tuck: 'sideways' }, ghost: { zip: 'open' } };
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && JSON.stringify(result.look.styling) === JSON.stringify({ '01': { sleeves: 'rolled' } });
})());
check('sanitise: invalid inner omitted, valid kept', (() => {
  const bad = baseWire();
  bad.n = 'parka';
  const good = baseWire();
  good.n = 'vest';
  const badResult = decodeSharedLook(encodeWire(bad));
  const goodResult = decodeSharedLook(encodeWire(good));
  return badResult.ok && badResult.look.inner === undefined && goodResult.ok && goodResult.look.inner === 'vest';
})());
check('sanitise: dressPack null kept, invalid omitted', (() => {
  const nullWire = baseWire();
  nullWire.k = null;
  const badWire = baseWire();
  badWire.k = 'casual';
  const a = decodeSharedLook(encodeWire(nullWire));
  const b = decodeSharedLook(encodeWire(badWire));
  return a.ok && a.look.dressPack === null && b.ok && b.look.dressPack === undefined;
})());
check('sanitise: reasons capped at SHARE_MAX_REASONS', (() => {
  const wire = baseWire();
  wire.r = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.reasons.length === SHARE_MAX_REASONS;
})());
check('sanitise: palette capped at SHARE_MAX_PALETTE', (() => {
  const wire = baseWire();
  wire.p = Array.from({ length: 12 }, (_, i) => [`Colour ${i}`, `#${(0x101010 + i * 0x111111).toString(16).slice(0, 6)}`]);
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.palette.length === SHARE_MAX_PALETTE;
})());
check('sanitise: score clamped to 0..100', (() => {
  const high = baseWire();
  high.sc = 999;
  const low = baseWire();
  low.sc = -50;
  return decodeSharedLook(encodeWire(high)).look?.score === 100 && decodeSharedLook(encodeWire(low)).look?.score === 0;
})());
check('sanitise: check score out of range filtered', (() => {
  const wire = baseWire();
  wire.c = [['colour', 'Colour', 4], ['style', 'Style', 8], ['weather', 'Weather', 0], ['freshness', 'Freshness', 3]];
  const result = decodeSharedLook(encodeWire(wire));
  return result.ok && result.look.checks.length === 2 && result.look.checks.map((c) => c.key).join(',') === 'colour,freshness';
})());

/* ------------------------------------------------------------------ */
/* G. Unknown-id fallback                                              */
/* ------------------------------------------------------------------ */

const ghostLook = clone(baseLook);
ghostLook.items = ghostLook.items.map((entry, index) => ({
  ...entry,
  id: `ghost-${entry.role}-${index}`,
  name: `Ghost ${entry.role} ${index}`,
  shortName: `Ghost ${entry.role}`,
}));
const ghostRound = decodeSharedLook(encodeSharedLook(ghostLook));
check('fallback: ghost look decodes', ghostRound.ok === true && ghostRound.look.items.every((entry) => entry.id.startsWith('ghost-')), ghostRound.ok ? ghostRound.look.items.map((i) => i.id).join(', ') : ghostRound.error);
const ghostResolved = resolveSharedItems(ghostRound.look, ITEMS);
check('fallback: ghost items resolve to synthetic Items', ghostResolved.length === ghostRound.look.items.length && ghostResolved.every((item) => item.custom === true && item.image === '' && item.id.startsWith('ghost-')), ghostResolved.map((i) => `${i.id}:${i.category}/${i.subcategory}`).join(', '));
check('fallback: synthetic items keep encoded names + colours', ghostResolved.every((item, index) => {
  const entry = ghostRound.look.items[index];
  return item.name === entry.name && item.shortName === entry.shortName && item.color === entry.color && item.colorLabel === entry.colorLabel && item.colorHex === entry.colorHex;
}));
check('fallback: synthetic items have valid mannequin fields', ghostResolved.every((item) => ['top', 'bottom', 'layer', 'accessory'].includes(item.category) && typeof item.subcategory === 'string' && /^#[0-9a-f]{6}$/.test(item.colorHex) && item.fit === 'regular' && item.warmth === 3));
const ghostOutfit = sharedLookToOutfit(ghostRound.look);
check('fallback: ghost outfit ids line up with resolved items', ghostResolved.some((i) => i.id === ghostOutfit.topId) && ghostResolved.some((i) => i.id === ghostOutfit.bottomId) && ghostOutfit.layerIds.every((id) => ghostResolved.some((i) => i.id === id)), `${ghostOutfit.topId} / ${ghostOutfit.bottomId} / ${ghostOutfit.layerIds.join('+')}`);

const knownResolved = resolveSharedItems(baseLook, ITEMS);
check('fallback: known ids resolve to demo items', knownResolved.every((item, index) => item === ITEMS.find((x) => x.id === baseLook.items[index].id) && !item.custom), knownResolved.map((i) => i.id).join(', '));

const mixedLook = clone(baseLook);
mixedLook.items = mixedLook.items.map((entry, index) => (index === 0 ? entry : { ...entry, id: `ghost-${entry.role}` }));
const mixedResolved = resolveSharedItems(mixedLook, ITEMS);
check('fallback: mixed known + ghost resolves per piece', !mixedResolved[0].custom && mixedResolved[0].id === mixedLook.items[0].id && mixedResolved.slice(1).every((item) => item.custom === true), mixedResolved.map((i) => `${i.id}:${i.custom ? 'ghost' : 'demo'}`).join(', '));

const mismatchLook = clone(baseLook);
mismatchLook.items = [{ ...mismatchLook.items[0], id: '01', role: 'bottom', name: 'Encoded bottom', shortName: 'Encoded bottom', category: 'bottom', subcategory: 'trousers', color: 'navy', colorLabel: 'Navy', colorHex: '#1d2c47' }];
const mismatchResolved = resolveSharedItems(mismatchLook, ITEMS);
check('fallback: id/category mismatch uses encoded piece, not the demo item', mismatchResolved[0].custom === true && mismatchResolved[0].category === 'bottom' && mismatchResolved[0].name === 'Encoded bottom' && mismatchResolved[0].colorHex === '#1d2c47', `${mismatchResolved[0].id}:${mismatchResolved[0].category}:${mismatchResolved[0].custom ? 'ghost' : 'demo'}`);

const brokenHexLook = clone(baseLook);
brokenHexLook.items = [{ ...brokenHexLook.items[0], id: 'ghost-x', colorHex: 'nope' }];
const brokenHexResolved = resolveSharedItems(brokenHexLook, ITEMS);
check('fallback: ghost with bad hex still renders', brokenHexResolved[0].custom === true && brokenHexResolved[0].colorHex === '#9a9b9c');

const singleItemLook = clone(baseLook);
singleItemLook.items = [{ ...singleItemLook.items[0], id: 'ghost-only-top' }];
const singleRound = decodeSharedLook(encodeSharedLook(singleItemLook));
check('fallback: single-piece look decodes + resolves', singleRound.ok && resolveSharedItems(singleRound.look, ITEMS).length === 1 && sharedLookToOutfit(singleRound.look).bottomId === '');
check('fallback: ghost look round-trips deterministically', (() => {
  const a = encodeSharedLook(ghostRound.look);
  const b = encodeSharedLook(decodeSharedLook(a).look);
  return a === b;
})());
check('fallback: sharedItemToItem shape', (() => {
  const item = sharedItemToItem({ id: 'ghost-tie', role: 'tie', name: 'Ghost tie', shortName: 'Ghost tie', category: 'accessory', subcategory: 'tie', color: 'burgundy', colorLabel: 'Burgundy', colorHex: '#6e2433', secondaryHex: '#c9a44a' });
  return item.category === 'accessory' && item.subcategory === 'tie' && item.secondaryHex === '#c9a44a' && item.custom === true && item.image === '';
})());

/* ------------------------------------------------------------------ */
/* H. URL helpers                                                      */
/* ------------------------------------------------------------------ */

check('url: relative share URL', sharedLookUrl(baseLook) === `?look=${encoded}`, sharedLookUrl(baseLook).slice(0, 40) + '…');
check('url: absolute share URL', sharedLookUrl(baseLook, 'https://wardrobed-demo.vercel.app/') === `https://wardrobed-demo.vercel.app/?look=${encoded}`);
check('url: keeps other params, replaces look, drops hash', (() => {
  const url = sharedLookUrl(baseLook, 'https://wardrobed-demo.vercel.app/?utm=demo&look=old#top');
  const parsed = new URL(url);
  return parsed.searchParams.get('utm') === 'demo' && parsed.searchParams.get('look') === encoded && parsed.hash === '';
})());
check('url: readSharedLookParam query', readSharedLookParam('?look=abc', '') === 'abc');
check('url: readSharedLookParam hash', readSharedLookParam('', '#look=xyz') === 'xyz');
check('url: query wins over hash', readSharedLookParam('?look=abc', '#look=xyz') === 'abc');
check('url: absent param returns null', readSharedLookParam('?foo=1', '') === null && readSharedLookParam('', '#foo=1') === null && readSharedLookParam('', '') === null);
check('url: empty look param returns empty string', readSharedLookParam('?look=', '') === '' && readSharedLookParam('', '#look=') === '');
check('url: encoded param decoded by URLSearchParams', readSharedLookParam('?foo=1&look=abc%2Ddef_123', '') === 'abc-def_123');
check('url: full URL round-trips to the same look', (() => {
  const url = sharedLookUrl(baseLook, 'https://wardrobed-demo.vercel.app/');
  const parsed = new URL(url);
  const param = readSharedLookParam(parsed.search, parsed.hash);
  const round = decodeSharedLook(param);
  return round.ok && JSON.stringify(round.look) === JSON.stringify(baseLook);
})());

/* ------------------------------------------------------------------ */
/* I. Filename                                                         */
/* ------------------------------------------------------------------ */

const fileName = shareCardFileName(baseLook);
check('filename: deterministic + safe', fileName === shareCardFileName(baseLook) && /^wardrobed-look-[a-z0-9-]+\.png$/.test(fileName) && fileName.length <= 60, fileName);
check('filename: unicode + long title slugged', (() => {
  const name = shareCardFileName({ ...baseLook, title: 'Café — “Smart” Look / Autumn 2026 · With A Very Long Title Indeed' });
  return /^wardrobed-look-[a-z0-9-]+\.png$/.test(name) && name.length <= 60 && !name.includes('--');
})());
check('filename: empty title falls back to card', shareCardFileName({ ...baseLook, title: '!!!' }) === 'wardrobed-look-card.png');

/* ------------------------------------------------------------------ */
/* J. Performance                                                      */
/* ------------------------------------------------------------------ */

const perfStart = performance.now();
for (let i = 0; i < 500; i++) {
  const text = encodeSharedLook(baseLook);
  const round = decodeSharedLook(text);
  if (!round.ok) throw new Error('round-trip failed in perf loop');
}
const perfMs = performance.now() - perfStart;
check('perf: 500 encode+decode cycles under 1000ms', perfMs < 1000, `${perfMs.toFixed(1)}ms`);

/* ------------------------------------------------------------------ */
/* Summary                                                             */
/* ------------------------------------------------------------------ */

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed, ${failed.length} failed`);
if (failed.length) {
  console.log('FAILED: ' + failed.map((f) => f.id).join(', '));
  process.exit(1);
}
