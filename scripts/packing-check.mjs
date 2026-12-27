// Wardrobed public demo — travel capsule / packing planner check.
// Usage: node scripts/packing-check.mjs [--root /path/to/wardrobed-public]
// Bundles src/data/items.ts + src/lib/outfits.ts + src/lib/packs.ts +
// src/lib/packing.ts + src/lib/storage.ts + src/lib/learning.ts + src/lib/date.ts
// with the repo's own esbuild, then checks day/look shape, pack awareness,
// engine scoring, packing list, re-wear plan, luggage verdict, warnings,
// determinism, storage and performance.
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

if (!fs.existsSync(path.join(ROOT, 'src/lib/packing.ts'))) {
  console.error(`No src/lib/packing.ts under ${ROOT}`);
  process.exit(2);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wardrobed-packing-'));
const bundlePath = path.join(tmpDir, 'bundle.mjs');
const esbuild = await import(pathToFileURL(path.join(ROOT, 'node_modules/esbuild/lib/main.js')).href);
const entry = `
import { BASE_ITEMS, itemById } from ${JSON.stringify(path.join(ROOT, 'src/data/items.ts'))};
import * as outfits from ${JSON.stringify(path.join(ROOT, 'src/lib/outfits.ts'))};
import * as packs from ${JSON.stringify(path.join(ROOT, 'src/lib/packs.ts'))};
import * as packing from ${JSON.stringify(path.join(ROOT, 'src/lib/packing.ts'))};
import * as storage from ${JSON.stringify(path.join(ROOT, 'src/lib/storage.ts'))};
import * as learning from ${JSON.stringify(path.join(ROOT, 'src/lib/learning.ts'))};
import * as date from ${JSON.stringify(path.join(ROOT, 'src/lib/date.ts'))};
globalThis.__WARDROBED_PACKING__ = { BASE_ITEMS, itemById, outfits, packs, packing, storage, learning, date };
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

const { BASE_ITEMS: ITEMS, itemById, outfits, packs, packing, storage, date } = globalThis.__WARDROBED_PACKING__;
const {
  planTrip,
  normalizeTripInput,
  normalizeTripSettings,
  normalizeTrips,
  defaultTripSettings,
  tripChecklistText,
  tripOccasionDescription,
  tripDressPackLabel,
  LUGGAGE_SPECS,
  LUGGAGE_LABELS,
  WEAR_LIMITS,
  DEFAULT_TRIP_SETTINGS,
  CATEGORY_ORDER,
  CATEGORY_PLURALS,
  TRIP_OCCASION_LABELS,
  TRIP_OCCASION_DESCRIPTIONS,
  MIN_TRIP_DAYS,
  MAX_TRIP_DAYS,
} = packing;
const {
  scoreOutfit,
  outfitChecks,
  buildReasons,
  outfitIsValid,
  outfitItemIds,
  outfitLayerIds,
} = outfits;
const { defaultPacks, resolveRules, updatePack } = packs;
const { defaultState, loadState, saveState } = storage;
const { addDaysToIso, formatDateLabel } = date;

const todayIso = '2026-12-27';
const allRules = resolveRules(undefined);
const smartOnly = resolveRules(updatePack(defaultPacks(), 'uniform', { enabled: false }));
const noDress = resolveRules(
  updatePack(updatePack(defaultPacks(), 'uniform', { enabled: false }), 'smart', { enabled: false }),
);
const uniformPack = defaultPacks().find((p) => p.id === 'uniform');
const noTies = resolveRules(
  updatePack(defaultPacks(), 'uniform', {
    ...uniformPack,
    rules: { ...uniformPack.rules, tiesOnFormalDays: false },
  }),
);
const base = { items: ITEMS, laundry: [], worn: {}, todayIso, rules: allRules };
const plan = (trip, extra = {}) => planTrip({ ...base, ...extra, trip });
const itemOf = (id) => itemById(ITEMS, id);
const roleWears = (p, itemId, role) => {
  let n = 0;
  for (const look of p.looks) {
    if (!look.outfit) continue;
    if (role === 'top' && look.outfit.topId === itemId) n++;
    if (role === 'bottom' && look.outfit.bottomId === itemId) n++;
    if (role === 'layer' && outfitLayerIds(look.outfit).includes(itemId)) n++;
    if (role === 'accessory' && look.outfit.accessoryId === itemId) n++;
  }
  return n;
};
const allLookIds = (p) => p.looks.flatMap((l) => (l.outfit ? outfitItemIds(l.outfit) : []));

// =========================================================================
// 1. EXPORTS, CONSTANTS AND NORMALISATION
// =========================================================================
console.log('\n================ EXPORTS & NORMALISATION ================');
check(
  'exports.functions',
  [
    planTrip,
    normalizeTripInput,
    normalizeTripSettings,
    normalizeTrips,
    defaultTripSettings,
    tripChecklistText,
    tripOccasionDescription,
    tripDressPackLabel,
  ].every((fn) => typeof fn === 'function'),
  'planTrip, normalizers, checklist text, pack-aware copy helpers',
);
check(
  'constants.luggageCaps',
  LUGGAGE_SPECS.personal.capacity === 8 &&
    LUGGAGE_SPECS['carry-on'].capacity === 14 &&
    LUGGAGE_SPECS.checked.capacity === 22 &&
    LUGGAGE_SPECS.unlimited.capacity === 99,
  `personal=${LUGGAGE_SPECS.personal.capacity} carry-on=${LUGGAGE_SPECS['carry-on'].capacity} checked=${LUGGAGE_SPECS.checked.capacity} unlimited=${LUGGAGE_SPECS.unlimited.capacity}`,
);
check(
  'constants.luggageTargets',
  JSON.stringify(LUGGAGE_SPECS.personal.targets) === JSON.stringify({ top: 3, bottom: 2, layer: 2, accessory: 1 }) &&
    JSON.stringify(LUGGAGE_SPECS['carry-on'].targets) === JSON.stringify({ top: 5, bottom: 3, layer: 3, accessory: 2 }) &&
    JSON.stringify(LUGGAGE_SPECS.checked.targets) === JSON.stringify({ top: 8, bottom: 5, layer: 4, accessory: 3 }) &&
    LUGGAGE_SPECS.unlimited.targets === null,
  'personal 3/2/2/1, carry-on 5/3/3/2, checked 8/5/4/3, unlimited null',
);
check(
  'constants.wearLimits',
  WEAR_LIMITS.top === 2 && WEAR_LIMITS.bottom === 3 && WEAR_LIMITS.layer >= 14 && WEAR_LIMITS.accessory >= 14,
  JSON.stringify(WEAR_LIMITS),
);
check(
  'constants.labels',
  LUGGAGE_LABELS.personal === 'Personal item' &&
    LUGGAGE_LABELS['carry-on'] === 'Carry-on' &&
    LUGGAGE_LABELS.checked === 'Checked bag' &&
    LUGGAGE_LABELS.unlimited === 'Unlimited' &&
    Object.keys(TRIP_OCCASION_LABELS).length === 4 &&
    Object.values(TRIP_OCCASION_DESCRIPTIONS).every((text) => text.length > 10) &&
    CATEGORY_ORDER.join(',') === 'top,bottom,layer,accessory' &&
    CATEGORY_PLURALS.accessory === 'Accessories',
  'luggage + occasion labels + category order',
);
check(
  'constants.dayRange',
  MIN_TRIP_DAYS === 1 && MAX_TRIP_DAYS === 14,
  `${MIN_TRIP_DAYS}..${MAX_TRIP_DAYS}`,
);
const defaults = defaultTripSettings();
check(
  'defaults.settings',
  defaults.name === '' &&
    defaults.days === 5 &&
    defaults.weather === 'mild' &&
    defaults.occasions === 'mixed' &&
    defaults.luggage === 'carry-on' &&
    defaults.rewear === true &&
    JSON.stringify(defaults) === JSON.stringify(DEFAULT_TRIP_SETTINGS),
  JSON.stringify(defaults),
);
check(
  'defaults.freshCopy',
  defaultTripSettings() !== defaultTripSettings() && defaultTripSettings() !== DEFAULT_TRIP_SETTINGS,
  'returns a new object each call',
);

const clampCases = [
  [0, 1],
  [-4, 1],
  [1, 1],
  [3.4, 3],
  [14, 14],
  [99, 14],
  [Number.NaN, 5],
  ['7', 7],
];
check(
  'normalize.daysClamped',
  clampCases.every(([input, expected]) => normalizeTripSettings({ days: input }).days === expected),
  clampCases.map(([input, expected]) => `${String(input)}->${normalizeTripSettings({ days: input }).days}(${expected})`).join(' '),
);
const badSettings = normalizeTripSettings({
  name: '  A very long trip name that should be trimmed to forty eight characters  ',
  days: 99,
  weather: 'snowy',
  occasions: 'party',
  luggage: 'yacht',
  rewear: 'yes',
});
check(
  'normalize.invalidFieldsFallBack',
  badSettings.days === 14 &&
    badSettings.weather === 'mild' &&
    badSettings.occasions === 'mixed' &&
    badSettings.luggage === 'carry-on' &&
    badSettings.rewear === true &&
    badSettings.name.length <= 48 &&
    badSettings.name.length >= 40 &&
    badSettings.name === badSettings.name.trim(),
  JSON.stringify(badSettings),
);
check(
  'normalize.nonObjectSettings',
  JSON.stringify(normalizeTripSettings(null)) === JSON.stringify(DEFAULT_TRIP_SETTINGS) &&
    JSON.stringify(normalizeTripSettings('x')) === JSON.stringify(DEFAULT_TRIP_SETTINGS) &&
    JSON.stringify(normalizeTripSettings([1, 2])) === JSON.stringify(DEFAULT_TRIP_SETTINGS),
  'null/string/array -> defaults',
);
const perDay = normalizeTripInput({ days: 4, weather: ['cold', 'warm'], occasions: 'casual', luggage: 'carry-on', rewear: true });
check(
  'normalize.perDayWeatherCycles',
  JSON.stringify(perDay.weather) === JSON.stringify(['cold', 'warm', 'cold', 'warm']),
  JSON.stringify(perDay.weather),
);
const perDayBad = normalizeTripInput({ days: 3, weather: ['cold', 'snow', 'warm'], occasions: 'casual', luggage: 'carry-on', rewear: true });
check(
  'normalize.perDayWeatherFiltersInvalid',
  JSON.stringify(perDayBad.weather) === JSON.stringify(['cold', 'warm', 'cold']),
  JSON.stringify(perDayBad.weather),
);
const perDayEmpty = normalizeTripInput({ days: 2, weather: [], occasions: 'casual', luggage: 'carry-on', rewear: true });
check(
  'normalize.perDayWeatherEmptyFallsBack',
  JSON.stringify(perDayEmpty.weather) === JSON.stringify(['mild', 'mild']),
  JSON.stringify(perDayEmpty.weather),
);
const singleWeather = normalizeTripInput({ days: 3, weather: 'cold', occasions: 'casual', luggage: 'carry-on', rewear: true });
check(
  'normalize.singleWeatherRepeats',
  JSON.stringify(singleWeather.weather) === JSON.stringify(['cold', 'cold', 'cold']),
  JSON.stringify(singleWeather.weather),
);

// =========================================================================
// 2. DAYS AND LOOKS (default packs: School uniform on)
// =========================================================================
console.log('\n================ DAYS & LOOKS ================');
const casual3 = plan({ days: 3, weather: 'mild', occasions: 'casual', luggage: 'carry-on', rewear: true });
check('casual.days', casual3.days.length === 3, `${casual3.days.length} days`);
check('casual.looksPerDay', casual3.looks.length === 3 && casual3.days.every((d) => d.looks.length === 1), `${casual3.looks.length} looks`);
check(
  'casual.lookShape',
  casual3.looks.every(
    (l) =>
      l.kind === 'day' &&
      l.occasion === 'casual' &&
      l.label === 'Day look' &&
      l.outfit &&
      l.outfit.slot === 'out' &&
      l.outfit.dayType === 'weekend',
  ),
  casual3.looks.map((l) => `${l.id}:${l.outfit?.slot}/${l.outfit?.dayType}`).join(' '),
);
check(
  'casual.dayMeta',
  casual3.days[0].label === 'Day 1' &&
    casual3.days[0].dateIso === todayIso &&
    casual3.days[0].dateLabel === formatDateLabel(todayIso) &&
    casual3.days[1].dateIso === addDaysToIso(todayIso, 1) &&
    casual3.days[2].dateIso === addDaysToIso(todayIso, 2) &&
    casual3.days.every((d, i) => d.day === i + 1 && d.label === `Day ${i + 1}`),
  casual3.days.map((d) => `${d.label} ${d.dateLabel}`).join(' | '),
);
check(
  'casual.lookIdsUnique',
  new Set(casual3.looks.map((l) => l.id)).size === casual3.looks.length &&
    casual3.looks.every((l) => l.id === `day-${l.day}-${l.kind}`),
  casual3.looks.map((l) => l.id).join(','),
);

const smart4 = plan({ days: 4, weather: 'mild', occasions: 'smart', luggage: 'checked', rewear: true });
check(
  'smart.oneLookPerDay',
  smart4.days.length === 4 && smart4.looks.length === 4 && smart4.looks.every((l) => l.kind === 'day' && l.label === 'Smart look'),
  `${smart4.looks.length} looks`,
);
check(
  'smart.usesDressPool',
  smart4.looks.every((l) => l.outfit && l.outfit.slot === 'dress' && l.outfit.dayType === 'smart' && l.occasion === 'smart'),
  smart4.looks.map((l) => `${l.outfit?.slot}/${l.outfit?.dayType}`).join(' '),
);

const mixed5 = plan({ days: 5, weather: 'mild', occasions: 'mixed', luggage: 'carry-on', rewear: true });
check(
  'mixed.twoLooksPerDay',
  mixed5.days.length === 5 && mixed5.looks.length === 10 && mixed5.days.every((d) => d.looks.length === 2),
  `${mixed5.days.length} days, ${mixed5.looks.length} looks`,
);
check(
  'mixed.dayAndEvening',
  mixed5.days.every(
    (d) =>
      d.looks[0].kind === 'day' &&
      d.looks[0].occasion === 'casual' &&
      d.looks[0].outfit?.slot === 'out' &&
      d.looks[1].kind === 'evening' &&
      d.looks[1].occasion === 'smart' &&
      d.looks[1].outfit?.slot === 'dress' &&
      d.looks[1].outfit?.dayType === 'smart',
  ),
  'day = out/weekend, evening = dress/smart',
);

const formal3 = plan({ days: 3, weather: 'mild', occasions: 'formal', luggage: 'carry-on', rewear: true });
const formalEvenings = formal3.looks.filter((l) => l.kind === 'evening');
check(
  'formal.twoLooksPerDay',
  formal3.days.length === 3 && formal3.looks.length === 6 && formalEvenings.length === 3,
  `${formal3.looks.length} looks`,
);
check(
  'formal.eveningHasTie',
  formalEvenings.every(
    (l) =>
      l.outfit &&
      l.outfit.dayType === 'formal' &&
      l.outfit.slot === 'dress' &&
      Boolean(l.outfit.accessoryId) &&
      Boolean(itemOf(l.outfit.accessoryId)?.tie),
  ),
  formalEvenings.map((l) => l.outfit?.accessoryId).join(','),
);
check(
  'formal.dayLooksCasual',
  formal3.looks.filter((l) => l.kind === 'day').every((l) => l.outfit?.slot === 'out' && l.occasion === 'casual'),
  'day looks stay casual',
);

const oneDay = plan({ days: 0, weather: 'mild', occasions: 'casual', luggage: 'carry-on', rewear: true });
const maxDays = plan({ days: 99, weather: 'mild', occasions: 'casual', luggage: 'unlimited', rewear: true });
check('clamp.oneDay', oneDay.days.length === 1 && oneDay.looks.length === 1, `${oneDay.days.length} day`);
check('clamp.fourteenDays', maxDays.days.length === 14 && maxDays.looks.length === 14, `${maxDays.days.length} days`);

const perDayPlan = plan({ days: 4, weather: ['cold', 'warm'], occasions: 'casual', luggage: 'carry-on', rewear: true });
check(
  'weather.perDayApplied',
  JSON.stringify(perDayPlan.days.map((d) => d.weather)) === JSON.stringify(['cold', 'warm', 'cold', 'warm']) &&
    perDayPlan.looks.every((l) => l.outfit?.weather === l.weather),
  perDayPlan.days.map((d) => `${d.day}:${d.weather}`).join(' '),
);
check(
  'weather.singleApplied',
  casual3.days.every((d) => d.weather === 'mild') && casual3.looks.every((l) => l.outfit?.weather === 'mild'),
  'all mild',
);
check(
  'weather.perDayOutfitsDiffer',
  perDayPlan.looks[0].outfit.weather === 'cold' &&
    perDayPlan.looks[1].outfit.weather === 'warm' &&
    outfitLayerIds(perDayPlan.looks[0].outfit).length > 0 &&
    outfitLayerIds(perDayPlan.looks[1].outfit).length === 0,
  `cold layers=${outfitLayerIds(perDayPlan.looks[0].outfit).join('+') || 'none'} warm layers=${outfitLayerIds(perDayPlan.looks[1].outfit).join('+') || 'none'}`,
);

// =========================================================================
// 3. PACK AWARENESS (uniform / smart casual / no dress pack / optional ties)
// =========================================================================
console.log('\n================ PACK AWARENESS ================');
check(
  'packs.defaultUniform',
  allRules.dressPack === 'uniform' &&
    tripDressPackLabel(allRules) === 'School uniform pack' &&
    tripOccasionDescription('formal', allRules).includes('formal evening look with a tie') &&
    tripOccasionDescription('smart', allRules).includes('smart trousers'),
  `${allRules.dressPack} :: ${tripDressPackLabel(allRules)}`,
);

const smart4Smart = plan({ days: 4, weather: 'mild', occasions: 'smart', luggage: 'checked', rewear: true }, { rules: smartOnly });
const formal3Smart = plan({ days: 3, weather: 'mild', occasions: 'formal', luggage: 'carry-on', rewear: true }, { rules: smartOnly });
check(
  'packs.smartOnlyDressSlot',
  smartOnly.dressPack === 'smart' &&
    tripDressPackLabel(smartOnly) === 'Smart casual pack' &&
    smart4Smart.stats.plannedLooks === 4 &&
    smart4Smart.looks.every(
      (l) => l.outfit && l.outfit.slot === 'dress' && l.outfit.dayType === 'smart' && !l.outfit.accessoryId,
    ),
  smart4Smart.looks.map((l) => `${l.outfit?.slot}/${l.outfit?.dayType}/acc=${l.outfit?.accessoryId ?? 'none'}`).join(' '),
);
check(
  'packs.smartOnlyFormalNoTie',
  formal3Smart.stats.plannedLooks === 6 &&
    formal3Smart.looks
      .filter((l) => l.kind === 'evening')
      .every((l) => l.outfit && l.outfit.slot === 'dress' && l.outfit.dayType === 'formal' && !l.outfit.accessoryId) &&
    !formal3Smart.warnings.some((w) => w.code === 'formal-needs-tie') &&
    !formal3Smart.packingList.some((row) => row.category === 'accessory'),
  formal3Smart.looks.filter((l) => l.kind === 'evening').map((l) => l.outfit?.accessoryId ?? 'none').join(',') || 'none',
);
check(
  'packs.smartOnlyCopy',
  tripOccasionDescription('formal', smartOnly).includes('smart-casual evening look') &&
    tripOccasionDescription('smart', smartOnly).includes('dark denim') &&
    tripOccasionDescription('mixed', smartOnly).includes('smart-casual evening look'),
  tripOccasionDescription('formal', smartOnly),
);

const smart3NoDress = plan({ days: 3, weather: 'mild', occasions: 'smart', luggage: 'carry-on', rewear: true }, { rules: noDress });
const mixed3NoDress = plan({ days: 3, weather: 'mild', occasions: 'mixed', luggage: 'carry-on', rewear: true }, { rules: noDress });
const casual3NoDress = plan({ days: 3, weather: 'mild', occasions: 'casual', luggage: 'carry-on', rewear: true }, { rules: noDress });
check(
  'packs.noDressPackSmartMissing',
  noDress.dressPack === null &&
    tripDressPackLabel(noDress) === 'No dress-code pack' &&
    smart3NoDress.stats.plannedLooks === 0 &&
    smart3NoDress.looks.every(
      (l) => l.outfit === null && /No dress-code pack is active/.test(l.missingReason ?? ''),
    ) &&
    smart3NoDress.warnings.some((w) => w.code === 'no-dress-pack') &&
    smart3NoDress.warnings.some((w) => w.code === 'missing-look'),
  `${smart3NoDress.stats.plannedLooks}/${smart3NoDress.stats.totalLooks} :: ${smart3NoDress.warnings.map((w) => w.code).join(',')}`,
);
check(
  'packs.noDressPackMixedDayOnly',
  mixed3NoDress.stats.plannedLooks === 3 &&
    mixed3NoDress.looks.filter((l) => l.kind === 'day').every((l) => l.outfit && l.outfit.slot === 'out') &&
    mixed3NoDress.looks
      .filter((l) => l.kind === 'evening')
      .every((l) => l.outfit === null && /No dress-code pack is active/.test(l.missingReason ?? '')) &&
    mixed3NoDress.warnings.some((w) => w.code === 'no-dress-pack') &&
    !mixed3NoDress.warnings.some((w) => w.code === 'not-enough-bottoms' || w.code === 'not-enough-tops'),
  `${mixed3NoDress.stats.plannedLooks}/${mixed3NoDress.stats.totalLooks} :: ${mixed3NoDress.warnings.map((w) => w.code).join(',')}`,
);
check(
  'packs.noDressPackCasualUnaffected',
  casual3NoDress.stats.plannedLooks === 3 &&
    casual3NoDress.looks.every((l) => l.outfit && l.outfit.slot === 'out') &&
    !casual3NoDress.warnings.some((w) => w.code === 'no-dress-pack') &&
    tripOccasionDescription('mixed', noDress).includes('needs a dress-code pack'),
  `${casual3NoDress.stats.plannedLooks}/${casual3NoDress.stats.totalLooks}`,
);

const formal3NoTies = plan({ days: 3, weather: 'mild', occasions: 'formal', luggage: 'carry-on', rewear: true }, { rules: noTies });
check(
  'packs.tiesOptional',
  noTies.dressPack === 'uniform' &&
    formal3NoTies.stats.plannedLooks === 6 &&
    formal3NoTies.looks.filter((l) => l.kind === 'evening').some((l) => l.outfit && !l.outfit.accessoryId) &&
    !formal3NoTies.warnings.some((w) => w.code === 'formal-needs-tie') &&
    !tripOccasionDescription('formal', noTies).includes('with a tie'),
  formal3NoTies.looks.filter((l) => l.kind === 'evening').map((l) => l.outfit?.accessoryId ?? 'none').join(','),
);
check(
  'packs.storageReexport',
  storage.normalizeTrips === normalizeTrips,
  'normalizeTrips re-exported from storage.ts',
);

// =========================================================================
// 4. ENGINE SCORING
// =========================================================================
console.log('\n================ ENGINE SCORING ================');
const scoringPlans = [
  ['mixed5', mixed5, allRules],
  ['casual3', casual3, allRules],
  ['smart4', smart4, allRules],
  ['formal3', formal3, allRules],
  ['perDay', perDayPlan, allRules],
  ['smart4Smart', smart4Smart, smartOnly],
  ['formal3Smart', formal3Smart, smartOnly],
  ['mixed3NoDress', mixed3NoDress, noDress],
  ['formal3NoTies', formal3NoTies, noTies],
];
let scoreMismatch = 0;
let checksMismatch = 0;
let reasonsMismatch = 0;
let invalidOutfits = 0;
let badChecks = 0;
let badScores = 0;
let emptyReasons = 0;
for (const [, p, rules] of scoringPlans) {
  for (const look of p.looks) {
    const o = look.outfit;
    if (!o) continue;
    if (!outfitIsValid(o, ITEMS, [], rules)) invalidOutfits++;
    if (!(o.score >= 0 && o.score <= 99)) badScores++;
    if (!Array.isArray(o.checks) || o.checks.length !== 5) badChecks++;
    else {
      const keys = o.checks.map((c) => c.key).join(',');
      if (keys !== 'colour,style,weather,freshness,layers') badChecks++;
      if (o.checks.some((c) => !(c.score >= 1 && c.score <= 5))) badChecks++;
    }
    if (!Array.isArray(o.reasons) || o.reasons.length === 0) emptyReasons++;
    const re = scoreOutfit({
      items: ITEMS,
      slot: o.slot,
      dayType: o.dayType,
      weather: o.weather,
      topId: o.topId,
      bottomId: o.bottomId,
      layerIds: o.layerIds,
      accessoryId: o.accessoryId,
      worn: {},
      todayIso,
      seed: 0,
      rules,
    });
    if (!re || re.score !== o.score) scoreMismatch++;
    if (JSON.stringify(outfitChecks(o, ITEMS, {}, todayIso, {}, undefined, rules)) !== JSON.stringify(o.checks)) checksMismatch++;
    if (JSON.stringify(buildReasons(o, ITEMS, {}, todayIso, rules)) !== JSON.stringify(o.reasons)) reasonsMismatch++;
  }
}
check('engine.outfitsValid', invalidOutfits === 0, `${invalidOutfits} invalid across ${scoringPlans.length} plans`);
check('engine.scoresInRange', badScores === 0, `${badScores} out of range`);
check('engine.fiveChecks', badChecks === 0, `${badChecks} bad scorecards`);
check('engine.reasonsPresent', emptyReasons === 0, `${emptyReasons} empty reason lists`);
check('engine.scoreMatchesScoreOutfit', scoreMismatch === 0, `${scoreMismatch} mismatches`);
check('engine.checksMatchOutfitChecks', checksMismatch === 0, `${checksMismatch} mismatches`);
check('engine.reasonsMatchBuildReasons', reasonsMismatch === 0, `${reasonsMismatch} mismatches`);

const laundryIds = ['01', '07', '10', '16', '18'];
const laundryPlan = plan(
  { days: 4, weather: 'mild', occasions: 'mixed', luggage: 'carry-on', rewear: true },
  { laundry: laundryIds },
);
const laundrySet = new Set(laundryIds);
check(
  'engine.respectsLaundry',
  laundryPlan.looks.every((l) => !l.outfit || outfitItemIds(l.outfit).every((id) => !laundrySet.has(id))) &&
    laundryPlan.packingList.every((p) => !laundrySet.has(p.itemId)),
  `${laundryPlan.stats.plannedLooks}/${laundryPlan.stats.totalLooks} looks, ${laundryPlan.packingList.length} pieces`,
);
check(
  'engine.noDuplicateItemsInLook',
  scoringPlans.every(([, p]) =>
    p.looks.every((l) => {
      if (!l.outfit) return true;
      const ids = outfitItemIds(l.outfit);
      return new Set(ids).size === ids.length;
    }),
  ),
  'no repeated item inside a look',
);

// =========================================================================
// 5. PACKING LIST
// =========================================================================
console.log('\n================ PACKING LIST ================');
function validatePacking(label, p) {
  const lookIds = allLookIds(p);
  const lookSet = new Set(lookIds);
  const packSet = new Set(p.packingList.map((x) => x.itemId));
  check(
    `packing.${label}.matchesOutfits`,
    lookSet.size === packSet.size && [...lookSet].every((id) => packSet.has(id)),
    `looks=${lookSet.size} packed=${packSet.size}`,
  );
  let wearMismatch = 0;
  let dayMismatch = 0;
  let lookIdMismatch = 0;
  let categoryMismatch = 0;
  let whyMissing = 0;
  for (const row of p.packingList) {
    const item = itemOf(row.itemId);
    if (!item || item.category !== row.category || item.name !== row.name || row.shortName !== item.shortName) {
      categoryMismatch++;
    }
    const looks = p.looks.filter((l) => l.outfit && outfitItemIds(l.outfit).includes(row.itemId));
    if (looks.length !== row.wears) wearMismatch++;
    const days = [...new Set(looks.map((l) => l.day))].sort((a, b) => a - b);
    if (JSON.stringify(days) !== JSON.stringify(row.days)) dayMismatch++;
    if (JSON.stringify(looks.map((l) => l.id)) !== JSON.stringify(row.lookIds)) lookIdMismatch++;
    if (typeof row.why !== 'string' || row.why.length < 12) whyMissing++;
    if (!(row.quantity >= 1)) whyMissing++;
  }
  check(`packing.${label}.wearsMatchLooks`, wearMismatch === 0, `${wearMismatch} mismatches`);
  check(`packing.${label}.daysMatchLooks`, dayMismatch === 0, `${dayMismatch} mismatches`);
  check(`packing.${label}.lookIdsMatch`, lookIdMismatch === 0, `${lookIdMismatch} mismatches`);
  check(`packing.${label}.itemMeta`, categoryMismatch === 0, `${categoryMismatch} mismatches`);
  check(`packing.${label}.whyPresent`, whyMissing === 0, `${whyMissing} missing`);
  const totalQty = p.packingList.reduce((sum, row) => sum + row.quantity, 0);
  const byCat = { top: 0, bottom: 0, layer: 0, accessory: 0 };
  for (const row of p.packingList) byCat[row.category] += row.quantity;
  check(
    `packing.${label}.totals`,
    totalQty === p.suitcase.totalPieces &&
      p.suitcase.uniqueItems === p.packingList.length &&
      CATEGORY_ORDER.every((cat) => byCat[cat] === p.suitcase.byCategory[cat]),
    `total=${totalQty} unique=${p.packingList.length} byCat=${JSON.stringify(byCat)}`,
  );
  const sorted = [...p.packingList].sort((a, b) => {
    const cat = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
    if (cat !== 0) return cat;
    if (b.wears !== a.wears) return b.wears - a.wears;
    return a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0;
  });
  check(
    `packing.${label}.sorted`,
    sorted.every((row, i) => row.itemId === p.packingList[i].itemId),
    'category order, then wears desc, then id',
  );
  let qtyMismatch = 0;
  for (const row of p.packingList) {
    const item = itemOf(row.itemId);
    const owned = Math.max(1, Math.floor(item.quantity ?? 1));
    let expected = 1;
    if (owned > 1) {
      const role = item.category;
      const wears = roleWears(p, row.itemId, role);
      const limit = WEAR_LIMITS[role];
      expected = wears <= limit ? 1 : Math.min(owned, Math.ceil(wears / limit));
    }
    if (row.quantity !== expected) qtyMismatch++;
  }
  check(`packing.${label}.quantityRule`, qtyMismatch === 0, `${qtyMismatch} mismatches`);
}
validatePacking('mixed5', mixed5);
validatePacking('casual3', casual3);
validatePacking('formal3', formal3);
validatePacking('perDay', perDayPlan);
validatePacking('laundry', laundryPlan);
validatePacking('smart4Smart', smart4Smart);
validatePacking('formal3Smart', formal3Smart);
validatePacking('mixed3NoDress', mixed3NoDress);

const ownedItems = ITEMS.map((item) =>
  item.id === '04' ? { ...item, quantity: 3 } : item.id === '15' ? { ...item, quantity: 2 } : item,
);
const formal14Owned = planTrip({
  items: ownedItems,
  laundry: [],
  worn: {},
  todayIso,
  rules: allRules,
  trip: { days: 14, weather: 'cold', occasions: 'formal', luggage: 'checked', rewear: true },
});
const shirtRow = formal14Owned.packingList.find((row) => row.itemId === '04');
check(
  'packing.ownedCopiesPacked',
  Boolean(shirtRow) && shirtRow.quantity === 3 && shirtRow.wears === 14 && shirtRow.why.includes('Pack 3 copies'),
  shirtRow ? `white shirt x${shirtRow.quantity}, ${shirtRow.wears} wears` : 'missing',
);
const trousersRow = formal14Owned.packingList.find((row) => row.itemId === '15');
check(
  'packing.ownedTrousersCopies',
  Boolean(trousersRow) && trousersRow.quantity === 2 && trousersRow.wears >= 4 && trousersRow.why.includes('Pack 2 copies'),
  trousersRow ? `navy trousers x${trousersRow.quantity}, ${trousersRow.wears} wears` : 'missing',
);
check(
  'packing.whyMentionsPairs',
  mixed5.packingList.some((row) => row.category === 'top' && /pairs with/.test(row.why)) &&
    mixed5.packingList.some((row) => row.category === 'bottom' && /anchors/.test(row.why)) &&
    mixed5.packingList.some((row) => row.category === 'layer' && /layer worn on/.test(row.why)),
  mixed5.packingList.slice(0, 3).map((row) => row.why).join(' | '),
);
check(
  'packing.formalTieWhy',
  formal3.packingList.some((row) => row.category === 'accessory' && /Tie finish/.test(row.why)),
  formal3.packingList.find((row) => row.category === 'accessory')?.why ?? 'none',
);

// =========================================================================
// 6. RE-WEAR PLAN
// =========================================================================
console.log('\n================ RE-WEAR PLAN ================');
function validateRewear(label, p) {
  check(`rewear.${label}.coversPacking`, p.rewearPlan.length === p.packingList.length, `${p.rewearPlan.length} vs ${p.packingList.length}`);
  let mismatch = 0;
  let noteMismatch = 0;
  for (const entry of p.rewearPlan) {
    const row = p.packingList.find((x) => x.itemId === entry.itemId);
    if (!row) {
      mismatch++;
      continue;
    }
    if (
      entry.wears !== row.wears ||
      JSON.stringify(entry.days) !== JSON.stringify(row.days) ||
      JSON.stringify(entry.lookIds) !== JSON.stringify(row.lookIds) ||
      entry.repeated !== row.wears > 1 ||
      entry.category !== row.category
    ) {
      mismatch++;
    }
    if (entry.repeated && !/Re-worn on days? /.test(entry.note)) noteMismatch++;
    if (!entry.repeated && !/Worn once on day /.test(entry.note)) noteMismatch++;
  }
  check(`rewear.${label}.entriesMatch`, mismatch === 0, `${mismatch} mismatches`);
  check(`rewear.${label}.notes`, noteMismatch === 0, `${noteMismatch} bad notes`);
  const totalWears = p.rewearPlan.reduce((sum, entry) => sum + entry.wears, 0);
  check(`rewear.${label}.totalWears`, totalWears === allLookIds(p).length, `${totalWears} vs ${allLookIds(p).length}`);
  const repeatedFirst = p.rewearPlan.findIndex((entry) => !entry.repeated);
  check(
    `rewear.${label}.repeatedFirst`,
    repeatedFirst === -1 || p.rewearPlan.slice(repeatedFirst).every((entry) => !entry.repeated),
    repeatedFirst === -1 ? 'all repeated' : `${repeatedFirst} repeated first`,
  );
  check(
    `rewear.${label}.repeatedCount`,
    p.stats.repeatedItems === p.rewearPlan.filter((entry) => entry.repeated).length,
    `${p.stats.repeatedItems}`,
  );
}
validateRewear('mixed5', mixed5);
validateRewear('casual3', casual3);
validateRewear('formal3', formal3);
validateRewear('formal14Owned', formal14Owned);
validateRewear('laundry', laundryPlan);

check(
  'rewear.mixed5Repeats',
  mixed5.stats.repeatedItems > 0 &&
    mixed5.rewearPlan.filter((entry) => entry.repeated).every((entry) => entry.wears >= 2 && entry.days.length >= 2),
  `${mixed5.stats.repeatedItems} repeated pieces`,
);
check(
  'rewear.mixed5DaysChips',
  mixed5.rewearPlan
    .filter((entry) => entry.repeated)
    .every((entry) => entry.note.includes(String(entry.days[0])) && entry.note.includes(String(entry.days[entry.days.length - 1]))),
  'first and last repeated day appear in the note',
);

const warmNoRewear = plan({ days: 3, weather: 'warm', occasions: 'casual', luggage: 'carry-on', rewear: false });
check(
  'rewear.offWarmNoRepeats',
  warmNoRewear.stats.repeatedItems === 0 && warmNoRewear.packingList.every((row) => row.wears === 1),
  `${warmNoRewear.stats.repeatedItems} repeated, ${warmNoRewear.packingList.length} pieces`,
);
const coldNoRewear = plan({ days: 3, weather: 'cold', occasions: 'casual', luggage: 'carry-on', rewear: false });
check(
  'rewear.offColdTopsBottomsFresh',
  coldNoRewear.packingList
    .filter((row) => row.category === 'top' || row.category === 'bottom')
    .every((row) => roleWears(coldNoRewear, row.itemId, row.category) <= 1),
  coldNoRewear.packingList
    .filter((row) => row.category === 'top' || row.category === 'bottom')
    .map((row) => `${row.itemId}:${roleWears(coldNoRewear, row.itemId, row.category)}`)
    .join(' '),
);
check(
  'rewear.offColdLayersMayRepeat',
  coldNoRewear.packingList.some((row) => row.category === 'layer' && row.wears > 1),
  coldNoRewear.packingList.filter((row) => row.category === 'layer').map((row) => `${row.itemId}w${row.wears}`).join(' '),
);
const casual5RewearOn = plan({ days: 5, weather: 'mild', occasions: 'casual', luggage: 'carry-on', rewear: true });
const casual5RewearOff = plan({ days: 5, weather: 'mild', occasions: 'casual', luggage: 'carry-on', rewear: false });
check(
  'rewear.onPacksLighter',
  casual5RewearOn.suitcase.totalPieces < casual5RewearOff.suitcase.totalPieces,
  `on=${casual5RewearOn.suitcase.totalPieces} off=${casual5RewearOff.suitcase.totalPieces}`,
);
check(
  'rewear.offNoTopBottomRepeats',
  casual5RewearOff.packingList
    .filter((row) => row.category === 'top' || row.category === 'bottom')
    .every((row) => roleWears(casual5RewearOff, row.itemId, row.category) <= 1),
  casual5RewearOff.packingList
    .filter((row) => row.category === 'top' || row.category === 'bottom')
    .map((row) => `${row.itemId}:${roleWears(casual5RewearOff, row.itemId, row.category)}`)
    .join(' '),
);

// =========================================================================
// 7. LUGGAGE VERDICT
// =========================================================================
console.log('\n================ LUGGAGE ================');
function validateSuitcase(label, p) {
  const s = p.suitcase;
  const expectedVerdict = s.totalPieces > s.capacity ? 'over' : s.totalPieces === s.capacity ? 'tight' : 'fits';
  check(
    `luggage.${label}.verdict`,
    s.verdict === expectedVerdict &&
      s.overBy === Math.max(0, s.totalPieces - s.capacity) &&
      s.remaining === s.capacity - s.totalPieces,
    `${s.totalPieces}/${s.capacity} ${s.verdict} overBy=${s.overBy} remaining=${s.remaining}`,
  );
  check(
    `luggage.${label}.label`,
    s.verdict === 'over'
      ? s.verdictLabel.startsWith('Over the ')
      : s.verdict === 'tight'
        ? s.verdictLabel.includes('Right at the')
        : s.luggage === 'unlimited'
          ? s.verdictLabel.includes('No luggage limit')
          : s.verdictLabel.startsWith('Fits the '),
    s.verdictLabel,
  );
  check(
    `luggage.${label}.targets`,
    s.luggage === 'unlimited'
      ? s.targets === null
      : JSON.stringify(s.targets) === JSON.stringify(LUGGAGE_SPECS[s.luggage].targets),
    JSON.stringify(s.targets),
  );
}
const formal14Personal = plan({ days: 14, weather: 'cold', occasions: 'formal', luggage: 'personal', rewear: true });
const formal14PersonalOver = plan({ days: 14, weather: 'cold', occasions: 'formal', luggage: 'personal', rewear: false });
const formal14Checked = plan({ days: 14, weather: 'cold', occasions: 'formal', luggage: 'checked', rewear: true });
validateSuitcase('casual3', casual3);
validateSuitcase('mixed5', mixed5);
validateSuitcase('formal14Personal', formal14Personal);
validateSuitcase('formal14PersonalOver', formal14PersonalOver);
validateSuitcase('formal14Checked', formal14Checked);
validateSuitcase('maxDays', maxDays);
validateSuitcase('warmNoRewear', warmNoRewear);
check(
  'luggage.casual3Fits',
  casual3.suitcase.verdict === 'fits' && casual3.suitcase.totalPieces <= 14 && casual3.suitcase.remaining > 0,
  casual3.suitcase.verdictLabel,
);
check(
  'luggage.mixed5FitsCarryOn',
  mixed5.suitcase.verdict === 'fits' && mixed5.suitcase.totalPieces <= 14,
  mixed5.suitcase.verdictLabel,
);
check(
  'luggage.formal14PersonalTight',
  formal14Personal.suitcase.verdict === 'tight' && formal14Personal.suitcase.totalPieces === 8,
  formal14Personal.suitcase.verdictLabel,
);
check(
  'luggage.formal14PersonalOver',
  formal14PersonalOver.suitcase.verdict === 'over' &&
    formal14PersonalOver.suitcase.overBy === formal14PersonalOver.suitcase.totalPieces - 8 &&
    formal14PersonalOver.suitcase.overBy > 0,
  formal14PersonalOver.suitcase.verdictLabel,
);
check(
  'luggage.formal14CheckedFits',
  formal14Checked.suitcase.verdict === 'fits' && formal14Checked.suitcase.totalPieces <= 22,
  formal14Checked.suitcase.verdictLabel,
);
check(
  'luggage.unlimitedNoLimit',
  maxDays.suitcase.capacity === 99 && maxDays.suitcase.targets === null && maxDays.suitcase.verdict === 'fits',
  maxDays.suitcase.verdictLabel,
);
check(
  'luggage.personalCapsCapsule',
  formal14Personal.suitcase.uniqueItems <= 9,
  `${formal14Personal.suitcase.uniqueItems} unique items for 14 days in a personal item`,
);

// =========================================================================
// 8. WARNINGS AND WEATHER NOTES
// =========================================================================
console.log('\n================ WARNINGS & WEATHER ================');
const warningCodes = (p) => p.warnings.map((w) => w.code);
check(
  'warnings.mixed5Bottoms',
  warningCodes(mixed5).length === 1 &&
    warningCodes(mixed5)[0] === 'not-enough-bottoms' &&
    /Navy trousers/.test(mixed5.warnings[0].message),
  warningCodes(mixed5).join(',') + ' :: ' + (mixed5.warnings[0]?.message ?? ''),
);
const cold3 = plan({ days: 3, weather: 'cold', occasions: 'casual', luggage: 'carry-on', rewear: true });
check(
  'warnings.coldWarmLayerPacked',
  !warningCodes(cold3).includes('cold-no-warm-layer') &&
    cold3.weatherNotes.some((note) => /Cold days \(3\): 1 warm layer packed/.test(note)) &&
    cold3.weatherSummary.warmLayers === 1,
  cold3.weatherNotes.join(' | '),
);
const coldNoWarm = plan(
  { days: 3, weather: 'cold', occasions: 'casual', luggage: 'carry-on', rewear: true },
  { laundry: ['06', '07', '18'] },
);
check(
  'warnings.coldNoWarmLayer',
  warningCodes(coldNoWarm).includes('cold-no-warm-layer') &&
    coldNoWarm.weatherNotes.some((note) => /no warm layer packed/.test(note)) &&
    coldNoWarm.weatherSummary.warmLayers === 0,
  warningCodes(coldNoWarm).join(',') + ' :: ' + coldNoWarm.weatherNotes.join(' | '),
);
const formalNoTies = plan(
  { days: 2, weather: 'mild', occasions: 'formal', luggage: 'carry-on', rewear: true },
  { laundry: ['16', '17'] },
);
const missingEvenings = formalNoTies.looks.filter((l) => l.kind === 'evening' && !l.outfit);
check(
  'warnings.formalNeedsTie',
  warningCodes(formalNoTies).includes('formal-needs-tie') &&
    warningCodes(formalNoTies).includes('missing-look') &&
    missingEvenings.length === 2 &&
    missingEvenings.every((l) => /tie/i.test(l.missingReason ?? '')) &&
    !formalNoTies.packingList.some((row) => row.category === 'accessory'),
  warningCodes(formalNoTies).join(',') + ' :: ' + (missingEvenings[0]?.missingReason ?? ''),
);
check(
  'warnings.formalNormalNoTieWarning',
  !warningCodes(formal3).includes('formal-needs-tie') &&
    formal3.packingList.some((row) => row.category === 'accessory'),
  warningCodes(formal3).join(',') || 'none',
);
const outBottoms = ITEMS.filter((i) => i.category === 'bottom' && (i.contexts ?? []).includes('out')).map((i) => i.id);
const outTops = ITEMS.filter((i) => i.category === 'top' && (i.contexts ?? []).includes('out')).map((i) => i.id);
const fewBottoms = plan(
  { days: 5, weather: 'mild', occasions: 'casual', luggage: 'carry-on', rewear: false },
  { laundry: outBottoms.slice(2) },
);
check(
  'warnings.notEnoughBottoms',
  warningCodes(fewBottoms).includes('not-enough-bottoms') &&
    fewBottoms.warnings.some((w) => w.code === 'not-enough-bottoms' && /Not enough clean bottoms for the trip length/.test(w.message)),
  fewBottoms.warnings.map((w) => w.message).join(' | '),
);
const fewTops = plan(
  { days: 5, weather: 'mild', occasions: 'casual', luggage: 'carry-on', rewear: false },
  { laundry: outTops.slice(2) },
);
check(
  'warnings.notEnoughTops',
  warningCodes(fewTops).includes('not-enough-tops') &&
    fewTops.warnings.some((w) => w.code === 'not-enough-tops' && /Not enough clean tops for the trip length/.test(w.message)),
  fewTops.warnings.map((w) => w.message).join(' | '),
);
check(
  'warnings.longTripPersonal',
  warningCodes(formal14PersonalOver).includes('luggage-over') &&
    warningCodes(formal14PersonalOver).includes('not-enough-bottoms') &&
    warningCodes(formal14PersonalOver).includes('not-enough-tops'),
  warningCodes(formal14PersonalOver).join(','),
);
check(
  'warnings.luggageOverMessage',
  formal14PersonalOver.warnings.some(
    (w) => w.code === 'luggage-over' && /Over the personal item limit by \d+ piece/.test(w.message),
  ),
  formal14PersonalOver.warnings.find((w) => w.code === 'luggage-over')?.message ?? 'none',
);
const emptyPlan = plan(
  { days: 2, weather: 'mild', occasions: 'casual', luggage: 'carry-on', rewear: true },
  { items: [] },
);
check(
  'warnings.emptyWardrobe',
  emptyPlan.stats.plannedLooks === 0 &&
    emptyPlan.stats.missingLooks === 2 &&
    emptyPlan.looks.every((l) => l.outfit === null && typeof l.missingReason === 'string' && l.missingReason.length > 10) &&
    warningCodes(emptyPlan).includes('missing-look') &&
    warningCodes(emptyPlan).includes('not-enough-bottoms') &&
    warningCodes(emptyPlan).includes('not-enough-tops') &&
    emptyPlan.packingList.length === 0 &&
    emptyPlan.suitcase.totalPieces === 0 &&
    emptyPlan.suitcase.verdict === 'fits',
  `${emptyPlan.stats.plannedLooks}/${emptyPlan.stats.totalLooks} looks, warnings=${warningCodes(emptyPlan).join(',')}`,
);
const warm4 = plan({ days: 4, weather: 'warm', occasions: 'casual', luggage: 'carry-on', rewear: true });
check(
  'weather.warmNotes',
  warm4.weatherNotes.some((note) => /Warm days \(4\):/.test(note) && /no layers needed/.test(note)) &&
    warm4.weatherSummary.layers === 0 &&
    warm4.weatherSummary.shortLabel === 'Warm' &&
    warm4.weatherSummary.warmDays === 4 &&
    warm4.packingList.every((row) => row.category !== 'layer'),
  warm4.weatherNotes.join(' | '),
);
check(
  'weather.mixedPerDayNotes',
  perDayPlan.weatherSummary.shortLabel === 'Mixed' &&
    perDayPlan.weatherSummary.coldDays === 2 &&
    perDayPlan.weatherSummary.warmDays === 2 &&
    perDayPlan.weatherNotes.some((note) => /Cold days \(2\):/.test(note)) &&
    perDayPlan.weatherNotes.some((note) => /Warm days \(2\):/.test(note)),
  perDayPlan.weatherNotes.join(' | '),
);
check(
  'weather.summaryCounts',
  [casual3, mixed5, warm4, perDayPlan].every((p) => {
    const ws = p.weatherSummary;
    return (
      ws.coldDays + ws.mildDays + ws.warmDays === p.trip.days &&
      ws.modes.length === p.trip.days &&
      ws.layers === p.packingList.filter((row) => row.category === 'layer').length &&
      ws.shorts === p.packingList.filter((row) => row.subcategory === 'shorts').length
    );
  }),
  'counts sum to trip days and match the packing list',
);
check(
  'weather.mildNote',
  mixed5.weatherNotes.some((note) => /Mild days \(5\): 2 layers packed/.test(note)) &&
    mixed5.weatherSummary.shortLabel === 'Mild',
  mixed5.weatherNotes.join(' | '),
);

// =========================================================================
// 9. DETERMINISM
// =========================================================================
console.log('\n================ DETERMINISM ================');
const tripA = { name: 'Lisbon weekend', days: 5, weather: 'mild', occasions: 'mixed', luggage: 'carry-on', rewear: true };
const runA = planTrip({ items: ITEMS, laundry: [], worn: {}, todayIso, rules: allRules, trip: tripA });
const runB = planTrip({ items: ITEMS.map((i) => ({ ...i })), laundry: [], worn: {}, todayIso, rules: allRules, trip: { ...tripA } });
check('determinism.sameJson', JSON.stringify(runA) === JSON.stringify(runB), `${JSON.stringify(runA).length} bytes`);
const runC = planTrip({ items: ITEMS, laundry: [], worn: {}, todayIso, rules: allRules, trip: { ...tripA, occasions: 'formal' } });
check('determinism.differentTripsDiffer', JSON.stringify(runA) !== JSON.stringify(runC), 'mixed vs formal differs');
const runD = planTrip({ items: ITEMS, laundry: [], worn: {}, todayIso, rules: allRules, trip: { ...tripA, days: 6 } });
check('determinism.daysChangeOutput', runD.days.length === 6 && runD.looks.length === 12, `${runD.looks.length} looks`);
check(
  'determinism.nameOnlyChangesName',
  JSON.stringify({ ...runA, trip: { ...runA.trip, name: '' } }) ===
    JSON.stringify(planTrip({ items: ITEMS, laundry: [], worn: {}, todayIso, rules: allRules, trip: { ...tripA, name: '' } })),
  'name does not affect looks',
);
const runSmart = planTrip({ items: ITEMS, laundry: [], worn: {}, todayIso, rules: smartOnly, trip: tripA });
check(
  'determinism.packsChangeOutput',
  JSON.stringify(runA) !== JSON.stringify(runSmart),
  'uniform vs smart-casual pack differs',
);

// =========================================================================
// 10. CHECKLIST TEXT
// =========================================================================
console.log('\n================ CHECKLIST TEXT ================');
const namedPlan = planTrip({ items: ITEMS, laundry: [], worn: {}, todayIso, rules: allRules, trip: tripA });
const textPlain = tripChecklistText(namedPlan);
check(
  'text.header',
  textPlain.startsWith('Wardrobed travel capsule: Lisbon weekend') &&
    textPlain.includes('5 days · Mild · Mixed · Carry-on') &&
    textPlain.includes(`Packing list (${namedPlan.suitcase.totalPieces} pieces`),
  textPlain.split('\n').slice(0, 3).join(' / '),
);
check(
  'text.categories',
  ['Tops', 'Bottoms', 'Layers'].every((heading) => textPlain.includes(`\n${heading}\n`)) &&
    textPlain.includes('- [ ] '),
  'category headings + unchecked boxes',
);
check(
  'text.itemNames',
  namedPlan.packingList.every((row) => textPlain.includes(row.name)),
  `${namedPlan.packingList.length} items listed`,
);
const firstId = namedPlan.packingList[0].itemId;
const textChecked = tripChecklistText(namedPlan, { checklist: { [firstId]: true } });
const firstLine = textChecked.split('\n').find((line) => line.includes(namedPlan.packingList[0].name));
const secondLine = textChecked.split('\n').find((line) => line.includes(namedPlan.packingList[1].name));
check(
  'text.checkboxState',
  Boolean(firstLine && firstLine.includes('- [x] ')) && Boolean(secondLine && secondLine.includes('- [ ] ')),
  `${firstLine ?? 'missing'} | ${secondLine ?? 'missing'}`,
);
check(
  'text.rewearSection',
  textChecked.includes('\nRe-wear plan\n') && textChecked.includes('Re-worn on days'),
  're-wear section present',
);
const warnText = tripChecklistText(formal14PersonalOver);
check(
  'text.warningsSection',
  warnText.includes('\nWarnings\n') && warnText.includes('Over the personal item limit'),
  'warnings section present',
);
const unnamedText = tripChecklistText(plan({ days: 2, weather: 'mild', occasions: 'casual', luggage: 'carry-on', rewear: true }));
check('text.unnamedFallback', unnamedText.startsWith('Wardrobed travel capsule: Trip'), unnamedText.split('\n')[0]);

// =========================================================================
// 11. STORAGE
// =========================================================================
console.log('\n================ STORAGE ================');
check('storage.defaultNoTrips', defaultState('cold').trips === undefined, 'defaultState().trips === undefined');
check(
  'storage.normalizeTripsInvalid',
  normalizeTrips(undefined) === undefined &&
    normalizeTrips(null) === undefined &&
    normalizeTrips('x') === undefined &&
    normalizeTrips([]) === undefined &&
    normalizeTrips({}) === undefined &&
    normalizeTrips({ lastTrip: null }) === undefined &&
    normalizeTrips({ lastTrip: 'x' }) === undefined,
  'absent/corrupt -> undefined',
);
const normalizedTrips = normalizeTrips({
  lastTrip: {
    name: '  City break  ',
    days: 99,
    weather: 'warm',
    occasions: 'formal',
    luggage: 'checked',
    rewear: false,
  },
  checklist: { '04': true, '15': false, '06': 'yes', '': true, '18': true },
});
check(
  'storage.normalizeTripsValid',
  Boolean(normalizedTrips) &&
    normalizedTrips.lastTrip.name === 'City break' &&
    normalizedTrips.lastTrip.days === 14 &&
    normalizedTrips.lastTrip.weather === 'warm' &&
    normalizedTrips.lastTrip.occasions === 'formal' &&
    normalizedTrips.lastTrip.luggage === 'checked' &&
    normalizedTrips.lastTrip.rewear === false &&
    JSON.stringify(normalizedTrips.checklist) === JSON.stringify({ '04': true, '18': true }),
  JSON.stringify(normalizedTrips),
);
const badTrips = normalizeTrips({ lastTrip: { days: 0, weather: 'nope', occasions: 'nope', luggage: 'nope', rewear: 'nope' } });
check(
  'storage.normalizeTripsDefaults',
  Boolean(badTrips) &&
    badTrips.lastTrip.days === 1 &&
    badTrips.lastTrip.weather === 'mild' &&
    badTrips.lastTrip.occasions === 'mixed' &&
    badTrips.lastTrip.luggage === 'carry-on' &&
    badTrips.lastTrip.rewear === true &&
    JSON.stringify(badTrips.checklist) === '{}',
  JSON.stringify(badTrips),
);

const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  },
};
const savedState = {
  laundry: [],
  worn: {},
  plan: {},
  weather: 'cold',
  favorites: [],
  addedItems: [],
  history: [],
  trips: {
    lastTrip: { ...defaults, name: 'Alps', days: 7, weather: 'cold', occasions: 'formal', luggage: 'checked', rewear: false },
    checklist: { '04': true, '15': true },
  },
};
saveState(savedState);
const loaded = loadState('mild');
check(
  'storage.roundTrip',
  Boolean(loaded.trips) &&
    loaded.trips.lastTrip.name === 'Alps' &&
    loaded.trips.lastTrip.days === 7 &&
    loaded.trips.lastTrip.weather === 'cold' &&
    loaded.trips.lastTrip.occasions === 'formal' &&
    loaded.trips.lastTrip.luggage === 'checked' &&
    loaded.trips.lastTrip.rewear === false &&
    JSON.stringify(loaded.trips.checklist) === JSON.stringify({ '04': true, '15': true }),
  JSON.stringify(loaded.trips),
);
store.clear();
store.set('wardrobed-state-v1', JSON.stringify({ laundry: [], weather: 'cold' }));
check('storage.legacyNoTrips', loadState('cold').trips === undefined, 'legacy state -> undefined');
store.clear();
store.set('wardrobed-state-v1', JSON.stringify({ trips: { lastTrip: 'broken', checklist: [] } }));
check('storage.corruptTrips', loadState('cold').trips === undefined, 'corrupt trips -> undefined');
store.clear();
store.set('wardrobed-state-v1', JSON.stringify({ trips: { lastTrip: { days: 3, weather: 'warm' }, checklist: { '04': true, '15': false } } }));
const partial = loadState('cold');
check(
  'storage.partialTripsNormalized',
  Boolean(partial.trips) &&
    partial.trips.lastTrip.days === 3 &&
    partial.trips.lastTrip.weather === 'warm' &&
    partial.trips.lastTrip.occasions === 'mixed' &&
    partial.trips.lastTrip.luggage === 'carry-on' &&
    JSON.stringify(partial.trips.checklist) === JSON.stringify({ '04': true }),
  JSON.stringify(partial.trips),
);

// =========================================================================
// 12. PERFORMANCE
// =========================================================================
console.log('\n================ PERFORMANCE ================');
const time = (fn) => {
  const t0 = performance.now();
  const value = fn();
  return { ms: performance.now() - t0, value };
};
planTrip({ ...base, trip: { days: 5, weather: 'mild', occasions: 'mixed', luggage: 'carry-on', rewear: true } });
const bigRun = time(() =>
  planTrip({ ...base, trip: { days: 14, weather: 'cold', occasions: 'mixed', luggage: 'checked', rewear: true } }),
);
const midRun = time(() =>
  planTrip({ ...base, trip: { days: 5, weather: 'mild', occasions: 'mixed', luggage: 'carry-on', rewear: true } }),
);
const smallRun = time(() =>
  planTrip({ ...base, trip: { days: 3, weather: 'warm', occasions: 'casual', luggage: 'carry-on', rewear: true } }),
);
console.log(
  `  timings: planTrip(14d mixed cold)=${bigRun.ms.toFixed(1)}ms planTrip(5d mixed mild)=${midRun.ms.toFixed(1)}ms planTrip(3d warm casual)=${smallRun.ms.toFixed(1)}ms`,
);
check('perf.14dMixedCold', bigRun.ms < 600, `${bigRun.ms.toFixed(1)}ms < 600ms`);
check('perf.5dMixedMild', midRun.ms < 350, `${midRun.ms.toFixed(1)}ms < 350ms`);
check('perf.3dWarmCasual', smallRun.ms < 120, `${smallRun.ms.toFixed(1)}ms < 120ms`);
check(
  'perf.14dShape',
  bigRun.value.days.length === 14 &&
    bigRun.value.looks.length === 28 &&
    bigRun.value.stats.plannedLooks === 28 &&
    bigRun.value.suitcase.totalPieces <= 22 &&
    bigRun.value.suitcase.verdict === 'fits',
  `looks=${bigRun.value.looks.length} planned=${bigRun.value.stats.plannedLooks} pieces=${bigRun.value.suitcase.totalPieces} verdict=${bigRun.value.suitcase.verdict}`,
);

// =========================================================================
// SUMMARY
// =========================================================================
const fails = results.filter((r) => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} checks passed, ${fails.length} failed`);
if (fails.length) console.log('FAILED: ' + fails.map((f) => f.id).join(', '));
process.exit(fails.length ? 1 : 0);
