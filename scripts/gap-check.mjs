// Wardrobed public demo — gap analyzer + wishlist sandbox check.
// Usage: node scripts/gap-check.mjs [--root /path/to/wardrobed-public]
// Bundles src/data/items.ts + src/lib/outfits.ts + src/lib/gaps.ts +
// src/lib/packs.ts + src/lib/storage.ts + src/lib/learning.ts + src/lib/date.ts
// with the repo's own esbuild, then checks the ROI maths, pack awareness,
// orphans, bottlenecks, wishlist simulation, determinism, storage and speed.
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

if (!fs.existsSync(path.join(ROOT, 'src/lib/gaps.ts'))) {
  console.error(`No src/lib/gaps.ts under ${ROOT}`);
  process.exit(2);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wardrobed-gaps-'));
const bundlePath = path.join(tmpDir, 'bundle.mjs');
const esbuild = await import(pathToFileURL(path.join(ROOT, 'node_modules/esbuild/lib/main.js')).href);
const entry = `
import { BASE_ITEMS, itemById } from ${JSON.stringify(path.join(ROOT, 'src/data/items.ts'))};
import * as outfits from ${JSON.stringify(path.join(ROOT, 'src/lib/outfits.ts'))};
import * as gaps from ${JSON.stringify(path.join(ROOT, 'src/lib/gaps.ts'))};
import * as packs from ${JSON.stringify(path.join(ROOT, 'src/lib/packs.ts'))};
import * as storage from ${JSON.stringify(path.join(ROOT, 'src/lib/storage.ts'))};
import * as learning from ${JSON.stringify(path.join(ROOT, 'src/lib/learning.ts'))};
import * as date from ${JSON.stringify(path.join(ROOT, 'src/lib/date.ts'))};
globalThis.__WARDROBED_GAPS__ = { BASE_ITEMS, itemById, outfits, gaps, packs, storage, learning, date };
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

const { BASE_ITEMS: ITEMS, outfits, gaps, packs, storage, learning, date } = globalThis.__WARDROBED_GAPS__;
const {
  analyzeGaps,
  simulateWishlistItem,
  countNewOutfitsForDraft,
  wishlistDraftToItem,
  wishlistItemToItem,
  wishlistDraftFromArchetype,
  defaultWishlistDraft,
  defaultWishlistName,
  GAP_ARCHETYPES,
  SUBCATEGORIES_BY_CATEGORY,
  WISHLIST_CONTEXTS,
} = gaps;
const { generateOutfits, allValidOutfits, outfitItemIds, outfitIsValid } = outfits;
const { defaultPacks, resolveRules, updatePack } = packs;
const { normalizeWishlist, defaultState, loadState, saveState } = storage;
const { getLondonToday } = date;

const today = getLondonToday(new Date('2026-12-27T10:00:00Z'));
const todayIso = today.isoDate;
const defaultRules = resolveRules(undefined);
const noUniformRules = resolveRules(updatePack(defaultPacks(), 'uniform', { enabled: false }));
const noDressRules = resolveRules(updatePack(updatePack(defaultPacks(), 'uniform', { enabled: false }), 'smart', { enabled: false }));
const POOL_KEYS = ['home', 'out', 'dressFormal', 'dressSmart', 'dressSmartCasual'];

// Independent slow count: run the engine on the augmented wardrobe and count
// outfits that contain the hypothetical item.
function slowNewCount(items, candidate, laundry, weather, rules) {
  let total = 0;
  const by = { home: 0, out: 0, dressFormal: 0, dressSmart: 0, dressSmartCasual: 0 };
  const pools = [
    ['home', 'weekend', 'home'],
    ['out', 'weekend', 'out'],
  ];
  if (rules.dressPack === 'uniform') {
    pools.push(['dress', 'formal', 'dressFormal'], ['dress', 'smart', 'dressSmart']);
  } else if (rules.dressPack === 'smart') {
    pools.push(['dress', 'smart', 'dressSmartCasual']);
  }
  for (const [slot, dayType, key] of pools) {
    const list = generateOutfits({
      items: [...items, candidate],
      laundry,
      slot,
      dayType,
      weather,
      worn: {},
      todayIso,
      seed: 0,
      limit: 50000,
      rules,
    });
    const n = list.filter((outfit) => outfitItemIds(outfit).includes(candidate.id)).length;
    by[key] = n;
    total += n;
  }
  return { total, by };
}

function draft(overrides) {
  return {
    name: 'Test piece',
    category: 'top',
    subcategory: 'jumper',
    color: 'navy',
    warmth: 4,
    contexts: ['dress'],
    ...overrides,
  };
}

function poolSum(byPool) {
  return POOL_KEYS.reduce((sum, key) => sum + byPool[key], 0);
}

// =========================================================================
// 1. EXPORTS + ARCHETYPES
// =========================================================================
console.log('\n================ EXPORTS ================');
check(
  'gaps.exports',
  typeof analyzeGaps === 'function' &&
    typeof simulateWishlistItem === 'function' &&
    typeof countNewOutfitsForDraft === 'function' &&
    typeof wishlistDraftToItem === 'function' &&
    typeof wishlistItemToItem === 'function' &&
    typeof wishlistDraftFromArchetype === 'function' &&
    typeof defaultWishlistDraft === 'function' &&
    Array.isArray(GAP_ARCHETYPES) &&
    GAP_ARCHETYPES.length >= 20,
  `archetypes=${GAP_ARCHETYPES.length}`,
);
check(
  'gaps.taxonomyExports',
  SUBCATEGORIES_BY_CATEGORY.top.includes('shirt') &&
    SUBCATEGORIES_BY_CATEGORY.bottom.includes('trousers') &&
    SUBCATEGORIES_BY_CATEGORY.layer.includes('jacket') &&
    SUBCATEGORIES_BY_CATEGORY.accessory.includes('tie') &&
    WISHLIST_CONTEXTS.join(',') === 'home,out,dress',
  `contexts=${WISHLIST_CONTEXTS.join(',')}`,
);

const archetypeIds = GAP_ARCHETYPES.map((a) => a.id);
check('archetypes.uniqueIds', new Set(archetypeIds).size === archetypeIds.length, `${archetypeIds.length} ids`);
check(
  'archetypes.validTaxonomy',
  GAP_ARCHETYPES.every(
    (a) =>
      SUBCATEGORIES_BY_CATEGORY[a.category]?.includes(a.subcategory) &&
      a.warmth >= 1 &&
      a.warmth <= 5 &&
      a.contexts.length > 0 &&
      a.contexts.every((c) => WISHLIST_CONTEXTS.includes(c)) &&
      (a.uniform === undefined || a.uniform.every((r) => r === 'formal' || r === 'smart')) &&
      (a.smartCasual === undefined || typeof a.smartCasual === 'boolean') &&
      typeof a.why === 'string' &&
      a.why.length > 10 &&
      typeof a.label === 'string' &&
      a.label.length > 2,
  ),
  'category/subcategory/warmth/contexts/why valid',
);
const hasArchetype = (pred) => GAP_ARCHETYPES.some(pred);
check(
  'archetypes.coversDemoWardrobe',
  hasArchetype((a) => a.category === 'top' && a.subcategory === 'shirt' && a.color === 'white' && a.contexts.includes('dress')) &&
    hasArchetype((a) => a.category === 'top' && a.subcategory === 'jumper' && a.color === 'navy' && a.contexts.includes('dress')) &&
    hasArchetype((a) => a.category === 'layer' && a.subcategory === 'jacket' && a.color === 'black' && a.contexts.includes('dress')) &&
    hasArchetype((a) => a.category === 'layer' && a.subcategory === 'hoodie' && a.color === 'grey' && a.contexts.includes('home')) &&
    hasArchetype((a) => a.category === 'bottom' && a.subcategory === 'jeans' && a.color === 'blue' && a.contexts.includes('out')) &&
    hasArchetype((a) => a.category === 'bottom' && a.subcategory === 'jeans' && a.color === 'black') &&
    hasArchetype((a) => a.category === 'bottom' && a.subcategory === 'joggers' && a.color === 'grey') &&
    hasArchetype((a) => a.category === 'bottom' && a.subcategory === 'trousers' && a.color === 'beige') &&
    hasArchetype((a) => a.category === 'bottom' && a.subcategory === 'shorts' && a.color === 'black') &&
    hasArchetype((a) => a.category === 'bottom' && a.subcategory === 'trousers' && a.color === 'navy' && a.contexts.includes('dress')) &&
    hasArchetype((a) => a.category === 'accessory' && a.subcategory === 'tie' && a.contexts.includes('dress')) &&
    hasArchetype((a) => a.category === 'layer' && a.subcategory === 'puffer' && a.warmth >= 4 && a.contexts.includes('out')),
  'white shirt, navy jumper, black jacket, grey hoodie, jeans, joggers, chinos, shorts, navy trousers, tie, puffer',
);

// =========================================================================
// 2. ANALYZE GAPS — MISSING CANDIDATES (default packs: School uniform on)
// =========================================================================
console.log('\n================ MISSING CANDIDATES ================');
const cold = analyzeGaps(ITEMS, [], {}, 'cold', todayIso, undefined, defaultRules);
const mild = analyzeGaps(ITEMS, [], {}, 'mild', todayIso, undefined, defaultRules);
const warm = analyzeGaps(ITEMS, [], {}, 'warm', todayIso, undefined, defaultRules);

check('baseline.totalMatchesEngine', cold.totalOutfits === allValidOutfits(ITEMS, [], 'cold', defaultRules).length, `${cold.totalOutfits} vs ${allValidOutfits(ITEMS, [], 'cold', defaultRules).length}`);
check(
  'baseline.pools',
  cold.byPool.home === 21 && cold.byPool.out === 199 && cold.byPool.dressFormal === 4 && cold.byPool.dressSmart === 14 && cold.byPool.dressSmartCasual === 0 && cold.totalOutfits === 238,
  JSON.stringify(cold.byPool),
);
check('baseline.dressPack', cold.dressPack === 'uniform', String(cold.dressPack));

for (const [weather, analysis] of [['cold', cold], ['mild', mild], ['warm', warm]]) {
  const { missing } = analysis;
  check(`missing.${weather}.top5`, missing.length === 5, `got ${missing.length}`);
  check(
    `missing.${weather}.rankedDesc`,
    missing.every((c, i) => c.newCount > 0 && (i === 0 || missing[i - 1].newCount >= c.newCount)),
    missing.map((c) => `${c.id}:${c.newCount}`).join(' > '),
  );
  check(
    `missing.${weather}.shape`,
    missing.every(
      (c) =>
        c.item &&
        c.item.id === `gap-${c.id}` &&
        c.item.category === c.category &&
        c.item.subcategory === c.subcategory &&
        c.item.color === c.color &&
        c.item.warmth === c.warmth &&
        c.contexts.length > 0 &&
        c.examples.length >= 1 &&
        c.examples.length <= 4 &&
        c.examples.every((o) => outfitItemIds(o).includes(c.item.id)) &&
        typeof c.reason === 'string' &&
        c.reason.length > 20 &&
        /^\+\d+ new look/.test(c.reason.replace(/^.*unlocking /, '')) &&
        typeof c.why === 'string' &&
        c.why.length > 10,
    ),
    missing.map((c) => `${c.label} +${c.newCount} (${c.examples.length} ex)`).join(' | '),
  );
  check(
    `missing.${weather}.poolBreakdown`,
    missing.every((c) => poolSum(c.byPool) === c.newCount),
    missing.map((c) => `${c.id}:${JSON.stringify(c.byPool)}`).join(' '),
  );
}

// Exact ROI maths against the slow engine run for the top 5 in every weather.
for (const [weather, analysis] of [['cold', cold], ['mild', mild], ['warm', warm]]) {
  const mismatches = [];
  for (const candidate of analysis.missing) {
    const slow = slowNewCount(ITEMS, candidate.item, [], weather, defaultRules);
    if (slow.total !== candidate.newCount) mismatches.push(`${candidate.id}: fast ${candidate.newCount} vs slow ${slow.total}`);
    for (const key of POOL_KEYS) {
      if (slow.by[key] !== candidate.byPool[key]) mismatches.push(`${candidate.id}.${key}: ${candidate.byPool[key]} vs ${slow.by[key]}`);
    }
  }
  check(`missing.${weather}.exactCounts`, mismatches.length === 0, mismatches.join('; ') || 'fast enumeration matches generateOutfits');
}

check(
  'missing.cold.topIsHighRoi',
  cold.missing[0].id === 'grey-sweatshirt' && cold.missing[0].newCount === 127,
  `${cold.missing[0].label} +${cold.missing[0].newCount}`,
);
check(
  'missing.cold.rankedList',
  cold.missing.map((c) => `${c.id}:${c.newCount}`).join(',') ===
    'grey-sweatshirt:127,black-sweatshirt:127,grey-jumper:102,navy-jumper:102,black-jumper:102',
  cold.missing.map((c) => `${c.id}:${c.newCount}`).join(','),
);
check(
  'missing.cold.hasExamplesFromMultiplePools',
  cold.missing.some((c) => c.byPool.home > 0 && c.byPool.out > 0) &&
    cold.missing.some((c) => c.byPool.dressSmart > 0 && c.byPool.out > 0),
  cold.missing.map((c) => `${c.id}:${c.byPool.home}/${c.byPool.out}/${c.byPool.dressSmart}`).join(' '),
);
check(
  'missing.mild.matchesCold',
  JSON.stringify(mild.missing.map((c) => [c.id, c.newCount])) === JSON.stringify(cold.missing.map((c) => [c.id, c.newCount])),
  'cold and mild allow the same layers',
);
check(
  'missing.cold.dressGaps',
  cold.dressGaps.length === 5 &&
    cold.dressGaps.every((c, i) => c.contexts.includes('dress') && c.newCount > 0 && (i === 0 || cold.dressGaps[i - 1].newCount >= c.newCount)) &&
    cold.dressGaps.every((c) => !cold.missing.some((m) => m.id === c.id)) &&
    cold.dressGaps.some((c) => c.id === 'charcoal-formal-trousers') &&
    cold.dressGaps.some((c) => c.id === 'navy-blazer') &&
    cold.dressGaps.every((c) => c.uniform.length > 0) &&
    cold.dressGaps.every((c) => c.examples.length >= 1 && c.examples.length <= 4),
  cold.dressGaps.map((c) => `${c.id}:${c.newCount}`).join(' > '),
);
check(
  'missing.cold.dressGapExactCounts',
  cold.dressGaps.every((candidate) => {
    const slow = slowNewCount(ITEMS, candidate.item, [], 'cold', defaultRules);
    return slow.total === candidate.newCount && POOL_KEYS.every((key) => slow.by[key] === candidate.byPool[key]);
  }),
  cold.dressGaps.map((c) => `${c.id}:${c.newCount}`).join(' '),
);
check(
  'missing.cold.duplicateDetection',
  cold.dressGaps.find((c) => c.id === 'second-navy-trousers')?.duplicate === true &&
    cold.dressGaps.find((c) => c.id === 'second-black-jacket')?.duplicate === true &&
    cold.missing.find((c) => c.id === 'navy-jumper')?.duplicate === true &&
    cold.missing.find((c) => c.id === 'grey-jumper')?.duplicate === false &&
    cold.missing.find((c) => c.id === 'grey-sweatshirt')?.duplicate === false,
  cold.missing.map((c) => `${c.id}:${c.duplicate ? 'second' : 'new'}`).join(' '),
);
check(
  'missing.warm.noLayers',
  warm.missing.every((c) => c.category !== 'layer') && warm.missing.every((c) => poolSum(c.byPool) > 0),
  warm.missing.map((c) => `${c.id}:${c.newCount}`).join(' '),
);
check(
  'missing.warm.smallerThanCold',
  warm.missing[0].newCount === 12 && warm.missing[0].newCount < cold.missing[0].newCount,
  `warm top ${warm.missing[0].newCount} vs cold top ${cold.missing[0].newCount}`,
);

// When the only formal shirt is in laundry, the formal pool is blocked and a
// hypothetical white shirt unblocks it (0 -> 4 formal looks).
const laundryShirt = analyzeGaps(ITEMS, ['04'], {}, 'cold', todayIso, undefined, defaultRules);
check(
  'missing.laundry.stillRanked',
  laundryShirt.missing.length === 5 &&
    laundryShirt.missing.every((c, i) => c.newCount > 0 && (i === 0 || laundryShirt.missing[i - 1].newCount >= c.newCount)) &&
    laundryShirt.byPool.dressFormal === 0 &&
    laundryShirt.totalOutfits === 200,
  `${laundryShirt.missing.map((c) => `${c.id}:${c.newCount}`).join(' > ')} total=${laundryShirt.totalOutfits}`,
);
const laundryShirtDraft = draft({ name: 'White shirt', category: 'top', subcategory: 'shirt', color: 'white', warmth: 2, contexts: ['dress', 'out'] });
const laundryShirtSim = simulateWishlistItem(ITEMS, ['04'], {}, 'cold', todayIso, undefined, laundryShirtDraft, defaultRules);
const laundryShirtSlow = slowNewCount(ITEMS, laundryShirtSim.item, ['04'], 'cold', defaultRules);
check(
  'missing.laundry.formalShirtRoi',
  laundryShirtSim.newCount === 38 &&
    laundryShirtSlow.total === 38 &&
    laundryShirtSim.byPool.dressFormal === 4 &&
    laundryShirtSim.byPool.dressSmart === 6 &&
    laundryShirtSim.byPool.out === 28 &&
    laundryShirtSim.fillsGaps.some((f) => f.kind === 'bottleneck' && f.id === 'formal-shirts') &&
    laundryShirtSim.fillsGaps.some((f) => f.kind === 'bottleneck' && f.id === 'pool-dressFormal'),
  `+${laundryShirtSim.newCount} (slow ${laundryShirtSlow.total}) fills=${laundryShirtSim.fillsGaps.map((f) => `${f.kind}:${f.id}`).join(',')}`,
);

// =========================================================================
// 3. PACK AWARENESS — School uniform off (smart casual), then both off
// =========================================================================
console.log('\n================ PACK AWARENESS ================');
const smart = analyzeGaps(ITEMS, [], {}, 'cold', todayIso, undefined, noUniformRules);
check(
  'packs.smart.dressPackAndPools',
  smart.dressPack === 'smart' &&
    smart.byPool.dressFormal === 0 &&
    smart.byPool.dressSmart === 0 &&
    smart.byPool.dressSmartCasual === 39 &&
    smart.totalOutfits === 259 &&
    smart.totalOutfits === allValidOutfits(ITEMS, [], 'cold', noUniformRules).length,
  `${smart.dressPack} ${JSON.stringify(smart.byPool)} total=${smart.totalOutfits}`,
);
check(
  'packs.smart.missing',
  smart.missing.length === 5 &&
    smart.missing[0].id === 'grey-sweatshirt' &&
    smart.missing[0].newCount === 127 &&
    smart.missing.some((c) => c.id === 'grey-jumper' && c.newCount === 116 && c.byPool.dressSmartCasual === 21),
  smart.missing.map((c) => `${c.id}:${c.newCount}`).join(' '),
);
check(
  'packs.smart.dressGaps',
  smart.dressGaps.length === 5 &&
    smart.dressGaps.every((c) => c.contexts.includes('dress') && c.smartCasual === true && c.newCount > 0) &&
    smart.dressGaps.some((c) => c.id === 'navy-blazer' && c.newCount === 65) &&
    smart.dressGaps.some((c) => c.id === 'second-black-jeans' && c.newCount === 64) &&
    smart.dressGaps.every((c) => c.byPool.dressSmartCasual > 0),
  smart.dressGaps.map((c) => `${c.id}:${c.newCount}`).join(' > '),
);
check(
  'packs.smart.exactCounts',
  [...smart.missing, ...smart.dressGaps].every((candidate) => {
    const slow = slowNewCount(ITEMS, candidate.item, [], 'cold', noUniformRules);
    return slow.total === candidate.newCount && POOL_KEYS.every((key) => slow.by[key] === candidate.byPool[key]);
  }),
  'fast enumeration matches generateOutfits under the Smart casual pack',
);
check(
  'packs.smart.orphansExplainTies',
  smart.orphans.length === 2 &&
    smart.orphans.every((o) => o.count === 0 && /Smart casual pack doesn't use ties/.test(o.reason)),
  smart.orphans.map((o) => `${o.item.id}:${o.reason}`).join(' | '),
);
const smartBn = smart.bottlenecks.map((b) => b.id);
check(
  'packs.smart.bottlenecks',
  smartBn.length === 9 &&
    ['smart-casual-tops', 'smart-casual-bottoms', 'smart-casual-layers', 'home-tops', 'home-bottoms', 'home-layers', 'out-tops', 'out-bottoms', 'out-layers'].every((id) => smartBn.includes(id)) &&
    !smartBn.includes('formal-shirts') &&
    !smartBn.includes('ties'),
  smartBn.join(', '),
);

const noDress = analyzeGaps(ITEMS, [], {}, 'cold', todayIso, undefined, noDressRules);
check(
  'packs.none.dressPackAndPools',
  noDress.dressPack === null &&
    noDress.byPool.dressFormal === 0 &&
    noDress.byPool.dressSmart === 0 &&
    noDress.byPool.dressSmartCasual === 0 &&
    noDress.totalOutfits === 220 &&
    noDress.totalOutfits === allValidOutfits(ITEMS, [], 'cold', noDressRules).length,
  `${noDress.dressPack} ${JSON.stringify(noDress.byPool)} total=${noDress.totalOutfits}`,
);
check(
  'packs.none.noDressGaps',
  noDress.dressGaps.length === 0 && noDress.missing.every((c) => c.byPool.dressFormal === 0 && c.byPool.dressSmart === 0 && c.byPool.dressSmartCasual === 0),
  noDress.missing.map((c) => `${c.id}:${c.newCount}`).join(' '),
);
check(
  'packs.none.exactCounts',
  noDress.missing.every((candidate) => {
    const slow = slowNewCount(ITEMS, candidate.item, [], 'cold', noDressRules);
    return slow.total === candidate.newCount && POOL_KEYS.every((key) => slow.by[key] === candidate.byPool[key]);
  }),
  'fast enumeration matches generateOutfits with no dress pack',
);
check(
  'packs.none.orphansExplainNoPack',
  noDress.orphans.length === 2 && noDress.orphans.every((o) => o.count === 0 && /No dress-code pack is on/.test(o.reason)),
  noDress.orphans.map((o) => `${o.item.id}:${o.reason}`).join(' | '),
);
check(
  'packs.none.bottlenecks',
  noDress.bottlenecks.length === 6 &&
    noDress.bottlenecks.every((b) => ['home-tops', 'home-bottoms', 'home-layers', 'out-tops', 'out-bottoms', 'out-layers'].includes(b.id)),
  noDress.bottlenecks.map((b) => b.id).join(', '),
);

// =========================================================================
// 4. ORPHANS
// =========================================================================
console.log('\n================ ORPHANS ================');
function validateOrphans(label, analysis, items, laundry, rules) {
  const orphans = analysis.orphans;
  check(
    `orphans.${label}.countBound`,
    orphans.every((o) => o.count >= 0 && o.count <= 2),
    orphans.map((o) => `${o.item.id}:${o.count}`).join(', ') || 'none',
  );
  check(
    `orphans.${label}.outfitsValid`,
    orphans.every(
      (o) =>
        o.outfits.length === Math.min(3, o.count) &&
        o.outfits.every(
          (outfit) =>
            outfitItemIds(outfit).includes(o.item.id) &&
            outfitIsValid(outfit, items, laundry, rules) &&
            !laundry.includes(o.item.id),
        ) &&
        typeof o.reason === 'string' &&
        o.reason.length > 8,
    ),
    orphans.map((o) => `${o.item.id}:${o.outfits.length}/${o.count}`).join(', ') || 'none',
  );
  check(
    `orphans.${label}.noLaundryItems`,
    orphans.every((o) => !laundry.includes(o.item.id)),
    laundry.length ? `laundry=${laundry.length}` : 'no laundry',
  );
}

validateOrphans('cold', cold, ITEMS, [], defaultRules);
validateOrphans('mild', mild, ITEMS, [], defaultRules);
validateOrphans('warm', warm, ITEMS, [], defaultRules);
validateOrphans('smart', smart, ITEMS, [], noUniformRules);
validateOrphans('noDress', noDress, ITEMS, [], noDressRules);
check(
  'orphans.cold.burgundyTie',
  cold.orphans.length === 1 &&
    cold.orphans[0].item.id === '17' &&
    cold.orphans[0].count === 2 &&
    cold.orphans[0].outfits.length === 2 &&
    /Only 2 clean looks right now/.test(cold.orphans[0].reason) &&
    /\(formal\)/.test(cold.orphans[0].reason),
  cold.orphans.map((o) => `${o.item.id}:${o.count}:${o.reason}`).join(' | '),
);
check(
  'orphans.mild.sameAsCold',
  mild.orphans.length === 1 && mild.orphans[0].item.id === '17' && mild.orphans[0].count === 2,
  mild.orphans.map((o) => `${o.item.id}:${o.count}`).join(', '),
);
const warmOrphans = new Map(warm.orphans.map((o) => [o.item.id, o]));
check(
  'orphans.warm.ties',
  warm.orphans.length === 2 &&
    warmOrphans.get('16')?.count === 2 &&
    warmOrphans.get('16')?.outfits.length === 2 &&
    /\(smart\)/.test(warmOrphans.get('16')?.reason ?? '') &&
    /\(formal\)/.test(warmOrphans.get('16')?.reason ?? '') &&
    warmOrphans.get('17')?.count === 1 &&
    warmOrphans.get('17')?.outfits.length === 1 &&
    /Only 1 clean look right now/.test(warmOrphans.get('17')?.reason ?? ''),
  warm.orphans.map((o) => `${o.item.id}:${o.count}`).join(', '),
);
check(
  'orphans.warm.layersExcluded',
  warm.orphans.every((o) => o.item.category !== 'layer'),
  warm.orphans.map((o) => o.item.id).join(','),
);

// Wash day: leave only 04, 15 and 16 clean -> the tie has 2 looks (formal + smart).
const washKeep = new Set(['04', '15', '16']);
const washLaundry = ITEMS.filter((item) => !washKeep.has(item.id)).map((item) => item.id);
const washAnalysis = analyzeGaps(ITEMS, washLaundry, {}, 'cold', todayIso, undefined, defaultRules);
validateOrphans('washDay', washAnalysis, ITEMS, washLaundry, defaultRules);
check(
  'orphans.washDay.twoLooks',
  washAnalysis.totalOutfits === 4 &&
    washAnalysis.orphans.length === 1 &&
    washAnalysis.orphans[0].item.id === '16' &&
    washAnalysis.orphans[0].count === 2 &&
    washAnalysis.orphans[0].outfits.length === 2 &&
    /Only 2 clean looks right now/.test(washAnalysis.orphans[0].reason) &&
    /\(smart\)/.test(washAnalysis.orphans[0].reason) &&
    /\(formal\)/.test(washAnalysis.orphans[0].reason),
  `${washAnalysis.orphans.map((o) => `${o.item.id}:${o.count}`).join(',')} :: ${washAnalysis.orphans[0]?.reason}`,
);

// Wash day with no clean formal shirt: the tie and trousers have 0 looks.
const washKeep2 = new Set(['15', '16']);
const washLaundry2 = ITEMS.filter((item) => !washKeep2.has(item.id)).map((item) => item.id);
const washAnalysis2 = analyzeGaps(ITEMS, washLaundry2, {}, 'cold', todayIso, undefined, defaultRules);
validateOrphans('washDayZero', washAnalysis2, ITEMS, washLaundry2, defaultRules);
check(
  'orphans.washDay.zeroLooks',
  washAnalysis2.totalOutfits === 0 &&
    washAnalysis2.orphans.length === 2 &&
    washAnalysis2.orphans.every((o) => o.count === 0 && o.outfits.length === 0 && /No clean formal shirt to pair with it right now/.test(o.reason)),
  washAnalysis2.orphans.map((o) => `${o.item.id}:${o.reason}`).join(' | '),
);

// =========================================================================
// 5. BOTTLENECKS
// =========================================================================
console.log('\n================ BOTTLENECKS ================');
const bn = new Map(cold.bottlenecks.map((b) => [b.id, b]));
check(
  'bottlenecks.groupsPresent',
  cold.bottlenecks.length === 11 &&
    ['formal-shirts', 'dress-trousers', 'ties', 'smart-tops', 'dress-layers', 'home-tops', 'home-bottoms', 'home-layers', 'out-tops', 'out-bottoms', 'out-layers'].every((id) => bn.has(id)),
  cold.bottlenecks.map((b) => `${b.id}:${b.severity}`).join(' '),
);
const formalShirts = bn.get('formal-shirts');
check(
  'bottlenecks.formalShirts',
  formalShirts?.cleanCount === 1 &&
    formalShirts?.totalCount === 1 &&
    formalShirts?.severity === 'high' &&
    formalShirts?.laundryImpact?.itemId === '04' &&
    formalShirts?.laundryImpact?.blocksPool === true &&
    formalShirts?.laundryImpact?.pools[0]?.key === 'dressFormal' &&
    formalShirts?.laundryImpact?.pools[0]?.before === 4 &&
    formalShirts?.laundryImpact?.pools[0]?.after === 0 &&
    /formal 4 → 0 \(blocked\)/.test(formalShirts?.detail ?? '') &&
    /out 199 → 171/.test(formalShirts?.detail ?? ''),
  formalShirts ? `${formalShirts.title} :: ${formalShirts.detail}` : 'missing',
);
const ties = bn.get('ties');
check(
  'bottlenecks.ties',
  ties?.cleanCount === 2 &&
    ties?.totalCount === 2 &&
    ties?.severity === 'medium' &&
    ties?.laundryImpact?.itemId === '16' &&
    ties?.laundryImpact?.totalLost === 3 &&
    ties?.laundryImpact?.pools[0]?.key === 'dressFormal' &&
    ties?.laundryImpact?.pools[0]?.before === 4 &&
    ties?.laundryImpact?.pools[0]?.after === 2 &&
    ties?.laundryImpact?.pools[0]?.lost === 2 &&
    /formal 4 → 2/.test(ties?.detail ?? '') &&
    /smart 14 → 13/.test(ties?.detail ?? ''),
  ties ? `${ties.title} :: ${ties.detail}` : 'missing',
);
const dressTrousers = bn.get('dress-trousers');
check(
  'bottlenecks.dressTrousers',
  dressTrousers?.cleanCount === 1 &&
    dressTrousers?.totalCount === 1 &&
    dressTrousers?.severity === 'high' &&
    dressTrousers?.laundryImpact?.itemId === '15' &&
    dressTrousers?.laundryImpact?.blocksPool === true &&
    /formal 4 → 0 \(blocked\)/.test(dressTrousers?.detail ?? ''),
  dressTrousers ? `${dressTrousers.title} :: ${dressTrousers.detail}` : 'missing',
);
const smartTops = bn.get('smart-tops');
check(
  'bottlenecks.smartTops',
  smartTops?.cleanCount === 3 &&
    smartTops?.totalCount === 3 &&
    smartTops?.severity === 'medium' &&
    smartTops?.laundryImpact?.itemId === '06' &&
    /smart 14 → 7/.test(smartTops?.detail ?? ''),
  smartTops ? `${smartTops.title} :: ${smartTops.detail}` : 'missing',
);
const dressLayers = bn.get('dress-layers');
check(
  'bottlenecks.dressLayers',
  dressLayers?.cleanCount === 3 &&
    dressLayers?.totalCount === 3 &&
    dressLayers?.severity === 'medium' &&
    dressLayers?.laundryImpact?.itemId === '18' &&
    /formal 4 → 2/.test(dressLayers?.detail ?? ''),
  dressLayers ? `${dressLayers.title} :: ${dressLayers.detail}` : 'missing',
);
const homeLayers = bn.get('home-layers');
check(
  'bottlenecks.homeLayers',
  homeLayers?.cleanCount === 1 &&
    homeLayers?.totalCount === 1 &&
    homeLayers?.severity === 'medium' &&
    homeLayers?.laundryImpact?.itemId === '07' &&
    /home 21 → 12/.test(homeLayers?.detail ?? ''),
  homeLayers ? `${homeLayers.title} :: ${homeLayers.detail}` : 'missing',
);
check(
  'bottlenecks.sorted',
  cold.bottlenecks.every((b, i) => {
    if (i === 0) return true;
    const rank = { high: 0, medium: 1, good: 2 };
    return rank[cold.bottlenecks[i - 1].severity] <= rank[b.severity];
  }),
  cold.bottlenecks.map((b) => b.severity).join(','),
);
check(
  'bottlenecks.impactConsistent',
  cold.bottlenecks.every(
    (b) =>
      !b.laundryImpact ||
      b.laundryImpact.pools.every((p) => p.before - p.lost === p.after && p.after >= 0 && p.lost > 0),
  ),
  'before - lost === after for every impact pool',
);
check(
  'bottlenecks.detailMentionsLaundry',
  cold.bottlenecks.filter((b) => b.severity !== 'good').every((b) => /laundry|blocked/i.test(b.detail)),
  cold.bottlenecks.filter((b) => b.severity !== 'good').map((b) => b.id).join(','),
);
const warmHomeLayers = warm.bottlenecks.find((b) => b.id === 'home-layers');
check(
  'bottlenecks.warm.layersOff',
  warmHomeLayers?.severity === 'good' &&
    warmHomeLayers?.laundryImpact === undefined &&
    /Layers are off in warm weather/.test(warmHomeLayers?.detail ?? ''),
  warmHomeLayers ? `${warmHomeLayers.title} :: ${warmHomeLayers.detail}` : 'missing',
);

const laundryBn = new Map(laundryShirt.bottlenecks.map((b) => [b.id, b]));
check(
  'bottlenecks.laundry.noCleanFormalShirt',
  laundryBn.get('formal-shirts')?.cleanCount === 0 &&
    laundryBn.get('formal-shirts')?.severity === 'high' &&
    /No clean formal shirts/i.test(laundryBn.get('formal-shirts')?.title ?? ''),
  laundryBn.get('formal-shirts')?.title ?? 'missing',
);
check(
  'bottlenecks.laundry.tiesBlocked',
  /blocked/i.test(laundryBn.get('ties')?.detail ?? '') && laundryBn.get('ties')?.cleanCount === 2,
  laundryBn.get('ties')?.detail ?? 'missing',
);

// =========================================================================
// 6. WISHLIST SIMULATION
// =========================================================================
console.log('\n================ WISHLIST ================');
const hoodieDraft = draft({ name: 'Navy hoodie', category: 'layer', subcategory: 'hoodie', color: 'navy', warmth: 4, contexts: ['home', 'out'] });
const hoodieSim = simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, hoodieDraft, defaultRules);
check(
  'wishlist.hoodie.useful',
  hoodieSim.newCount === 27 &&
    hoodieSim.byPool.home === 9 &&
    hoodieSim.byPool.out === 18 &&
    hoodieSim.newOutfits.length === 6,
  `+${hoodieSim.newCount} new outfits, ${hoodieSim.newOutfits.length} examples`,
);
check(
  'wishlist.hoodie.fillsGap',
  hoodieSim.fillsGaps.some((f) => f.kind === 'missing' && f.id === 'navy-hoodie') &&
    hoodieSim.fillsGaps.some((f) => f.kind === 'bottleneck' && f.id === 'home-layers') &&
    hoodieSim.fillsGaps.some((f) => f.kind === 'bottleneck' && f.id === 'out-layers'),
  hoodieSim.fillsGaps.map((f) => `${f.kind}:${f.id}`).join(', '),
);
check(
  'wishlist.hoodie.examplesUseItem',
  hoodieSim.newOutfits.every(
    (o) => outfitItemIds(o).includes('wishlist-preview') && outfitIsValid(o, [...ITEMS, hoodieSim.item], [], defaultRules),
  ),
  hoodieSim.newOutfits.map((o) => o.id).join(' | ').slice(0, 160),
);
const hoodieSlow = slowNewCount(ITEMS, hoodieSim.item, [], 'cold', defaultRules);
check(
  'wishlist.hoodie.exactCount',
  hoodieSlow.total === hoodieSim.newCount && POOL_KEYS.every((k) => hoodieSlow.by[k] === hoodieSim.byPool[k]),
  `slow=${hoodieSlow.total} fast=${hoodieSim.newCount} ${JSON.stringify(hoodieSim.byPool)}`,
);
const baselineTotal = allValidOutfits(ITEMS, [], 'cold', defaultRules).length;
const withHoodieTotal = allValidOutfits([...ITEMS, hoodieSim.item], [], 'cold', defaultRules).length;
check(
  'wishlist.hoodie.increasesWardrobeTotal',
  withHoodieTotal === baselineTotal + hoodieSim.newCount && baselineTotal === 238,
  `${baselineTotal} + ${hoodieSim.newCount} = ${withHoodieTotal} (got ${withHoodieTotal})`,
);

const shirtDraft = draft({ name: 'White shirt', category: 'top', subcategory: 'shirt', color: 'white', warmth: 2, contexts: ['dress', 'out'] });
const shirtSim = simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, shirtDraft, defaultRules);
check(
  'wishlist.whiteShirt.roi',
  shirtSim.newCount === 38 && shirtSim.byPool.dressFormal === 4 && shirtSim.byPool.dressSmart === 6 && shirtSim.byPool.out === 28,
  `+${shirtSim.newCount} ${JSON.stringify(shirtSim.byPool)}`,
);
check(
  'wishlist.whiteShirt.fillsMissingAndBottleneck',
  shirtSim.fillsGaps.some((f) => f.kind === 'missing' && f.id === 'white-formal-shirt') &&
    shirtSim.fillsGaps.some((f) => f.kind === 'bottleneck' && f.id === 'formal-shirts') &&
    shirtSim.fillsGaps.some((f) => f.kind === 'orphan' && f.id === '17'),
  shirtSim.fillsGaps.map((f) => `${f.kind}:${f.id}`).join(', '),
);
check(
  'wishlist.whiteShirt.duplicateFlag',
  shirtSim.duplicate === true && shirtSim.reason.startsWith('Second white shirt'),
  shirtSim.reason,
);
const shirtSlow = slowNewCount(ITEMS, shirtSim.item, [], 'cold', defaultRules);
check('wishlist.whiteShirt.exactCount', shirtSlow.total === shirtSim.newCount, `slow=${shirtSlow.total} fast=${shirtSim.newCount}`);

const jumperDraft = draft({ name: 'Navy jumper', category: 'top', subcategory: 'jumper', color: 'navy', warmth: 4, contexts: ['dress', 'out'] });
const jumperSim = simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, jumperDraft, defaultRules);
check(
  'wishlist.navyJumper.roi',
  jumperSim.newCount === 102 && jumperSim.byPool.dressSmart === 7 && jumperSim.byPool.out === 95,
  `+${jumperSim.newCount} ${JSON.stringify(jumperSim.byPool)}`,
);
check(
  'wishlist.navyJumper.worksAsTopAndLayer',
  /Also works as a layer over 5 tops/.test(jumperSim.reason),
  jumperSim.reason,
);
const jumperSlow = slowNewCount(ITEMS, jumperSim.item, [], 'cold', defaultRules);
check('wishlist.navyJumper.exactCount', jumperSlow.total === jumperSim.newCount, `slow=${jumperSlow.total} fast=${jumperSim.newCount}`);

const tieDraft = draft({ name: 'Plain burgundy tie', category: 'accessory', subcategory: 'tie', color: 'burgundy', warmth: 1, contexts: ['dress'] });
const tieSim = simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, tieDraft, defaultRules);
check(
  'wishlist.tie.roi',
  tieSim.newCount === 3 && tieSim.byPool.dressFormal === 2 && tieSim.byPool.dressSmart === 1 && tieSim.newOutfits.length === 3,
  `+${tieSim.newCount} ${JSON.stringify(tieSim.byPool)}`,
);
check(
  'wishlist.tie.fillsGap',
  tieSim.fillsGaps.some((f) => f.kind === 'missing' && f.id === 'plain-burgundy-tie') &&
    tieSim.fillsGaps.some((f) => f.kind === 'bottleneck' && f.id === 'ties'),
  tieSim.fillsGaps.map((f) => `${f.kind}:${f.id}`).join(', '),
);
const tieSlow = slowNewCount(ITEMS, tieSim.item, [], 'cold', defaultRules);
check('wishlist.tie.exactCount', tieSlow.total === tieSim.newCount, `slow=${tieSlow.total} fast=${tieSim.newCount}`);

const warmLayerSim = simulateWishlistItem(ITEMS, [], {}, 'warm', todayIso, undefined, hoodieDraft, defaultRules);
check(
  'wishlist.warmLayer.useless',
  warmLayerSim.newCount === 0 && warmLayerSim.newOutfits.length === 0 && warmLayerSim.fillsGaps.length === 0,
  `+${warmLayerSim.newCount} fills=${warmLayerSim.fillsGaps.length}`,
);
const homeTieSim = simulateWishlistItem(
  ITEMS,
  [],
  {},
  'cold',
  todayIso,
  undefined,
  draft({ name: 'Home tie', category: 'accessory', subcategory: 'tie', color: 'navy', warmth: 1, contexts: ['home', 'out'] }),
  defaultRules,
);
check(
  'wishlist.homeTie.useless',
  homeTieSim.newCount === 0 && homeTieSim.newOutfits.length === 0,
  `+${homeTieSim.newCount}`,
);
const smartTieSim = simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, tieDraft, noUniformRules);
check(
  'wishlist.smartPackTie.useless',
  smartTieSim.newCount === 0 && smartTieSim.newOutfits.length === 0 && smartTieSim.fillsGaps.length === 0,
  `+${smartTieSim.newCount}`,
);

const smartTrouserDraft = draft({
  name: 'Black smart trousers',
  category: 'bottom',
  subcategory: 'trousers',
  color: 'black',
  warmth: 3,
  contexts: ['dress', 'out'],
  uniform: ['smart'],
  smartCasual: true,
});
const smartTrouserSim = simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, smartTrouserDraft, defaultRules);
check(
  'wishlist.smartTrouser.override',
  smartTrouserSim.newCount === 52 &&
    smartTrouserSim.byPool.dressFormal === 0 &&
    smartTrouserSim.byPool.dressSmart === 13 &&
    smartTrouserSim.byPool.out === 39 &&
    smartTrouserSim.fillsGaps.some((f) => f.kind === 'missing' && f.id === 'black-smart-trousers') &&
    smartTrouserSim.fillsGaps.some((f) => f.kind === 'bottleneck' && f.id === 'dress-trousers'),
  `+${smartTrouserSim.newCount} ${JSON.stringify(smartTrouserSim.byPool)}`,
);
const plainTrouserSim = simulateWishlistItem(
  ITEMS,
  [],
  {},
  'cold',
  todayIso,
  undefined,
  draft({ name: 'Black trousers', category: 'bottom', subcategory: 'trousers', color: 'black', warmth: 3, contexts: ['dress', 'out'] }),
  defaultRules,
);
check(
  'wishlist.trouser.derivedFormal',
  plainTrouserSim.newCount === 57 && plainTrouserSim.byPool.dressFormal === 4 && plainTrouserSim.byPool.dressSmart === 14,
  `+${plainTrouserSim.newCount} ${JSON.stringify(plainTrouserSim.byPool)}`,
);

const lightDraft = countNewOutfitsForDraft(ITEMS, [], 'cold', hoodieDraft, defaultRules);
check(
  'wishlist.lightCountMatches',
  lightDraft.newCount === hoodieSim.newCount && JSON.stringify(lightDraft.byPool) === JSON.stringify(hoodieSim.byPool),
  `light=${lightDraft.newCount} full=${hoodieSim.newCount}`,
);

const previewItem = wishlistDraftToItem(hoodieDraft, 'wishlist-preview');
check(
  'wishlist.draftToItem',
  previewItem.id === 'wishlist-preview' &&
    previewItem.category === 'layer' &&
    previewItem.subcategory === 'hoodie' &&
    previewItem.color === 'navy' &&
    previewItem.warmth === 4 &&
    previewItem.contexts.join(',') === 'home,out' &&
    previewItem.uniform.length === 0 &&
    previewItem.smartCasual === false &&
    previewItem.outerwear === true &&
    previewItem.image === '',
  `${previewItem.name} · ${previewItem.category}/${previewItem.subcategory} · ${previewItem.colorLabel}`,
);
const dressShirtItem = wishlistDraftToItem(shirtDraft, 'wishlist-preview');
check(
  'wishlist.uniformDerivation',
  dressShirtItem.uniform.join(',') === 'formal,smart' &&
    dressShirtItem.collaredShirt === true &&
    dressShirtItem.smartCasualTop === true &&
    dressShirtItem.smartCasual === true,
  `uniform=${dressShirtItem.uniform.join(',')} collared=${dressShirtItem.collaredShirt} smartCasual=${dressShirtItem.smartCasual}`,
);
const dressTeeDraft = draft({ name: 'Dress tee', category: 'top', subcategory: 'tshirt', color: 'white', warmth: 1, contexts: ['dress'] });
const dressTeeItem = wishlistDraftToItem(dressTeeDraft, 'wishlist-preview');
check(
  'wishlist.dressTeeNotEligible',
  dressTeeItem.uniform.length === 0 &&
    dressTeeItem.smartCasual === false &&
    simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, dressTeeDraft, defaultRules).newCount === 0,
  `uniform=${dressTeeItem.uniform.length} smartCasual=${dressTeeItem.smartCasual}`,
);
const converted = wishlistItemToItem(
  {
    id: 'wish-1',
    name: 'Navy hoodie',
    category: 'layer',
    subcategory: 'hoodie',
    color: 'navy',
    warmth: 4,
    contexts: ['home', 'out'],
    createdAt: '2026-12-27T10:00:00.000Z',
  },
  'custom-test-1',
);
check(
  'wishlist.convertToWardrobeItem',
  converted.id === 'custom-test-1' &&
    converted.name === 'Navy hoodie' &&
    converted.custom === true &&
    converted.tags.includes('wishlist') &&
    converted.note.includes('wishlist sandbox') &&
    converted.category === 'layer' &&
    converted.uniform.length === 0,
  `${converted.id} ${converted.name} tags=${converted.tags.join('+')}`,
);
const convertedSmart = wishlistItemToItem(
  {
    id: 'wish-2',
    name: 'Black smart trousers',
    category: 'bottom',
    subcategory: 'trousers',
    color: 'black',
    warmth: 3,
    contexts: ['dress', 'out'],
    uniform: ['smart'],
    smartCasual: true,
    createdAt: '2026-12-27T10:00:00.000Z',
  },
  'custom-test-2',
);
check(
  'wishlist.convertPreservesOverrides',
  convertedSmart.uniform.join(',') === 'smart' && convertedSmart.smartCasual === true && convertedSmart.formalTrouser === true,
  `uniform=${convertedSmart.uniform.join(',')} smartCasual=${convertedSmart.smartCasual}`,
);
const convertedSim = simulateWishlistItem([...ITEMS, converted], [], {}, 'cold', todayIso, undefined, hoodieDraft, defaultRules);
check(
  'wishlist.convertedItemCountsAsDuplicate',
  convertedSim.duplicate === true && convertedSim.newCount === hoodieSim.newCount,
  `duplicate=${convertedSim.duplicate} +${convertedSim.newCount}`,
);

const topCandidate = cold.missing[0];
const fromArchetype = wishlistDraftFromArchetype(topCandidate);
check(
  'wishlist.draftFromArchetype',
  fromArchetype.name === topCandidate.label &&
    fromArchetype.category === topCandidate.category &&
    fromArchetype.subcategory === topCandidate.subcategory &&
    fromArchetype.color === topCandidate.color &&
    fromArchetype.warmth === topCandidate.warmth &&
    fromArchetype.contexts.join(',') === topCandidate.contexts.join(','),
  JSON.stringify(fromArchetype),
);
const fromArchetypeSim = simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, fromArchetype, defaultRules);
check(
  'wishlist.archetypeRoundTrip',
  fromArchetypeSim.newCount === topCandidate.newCount && fromArchetypeSim.archetypeId === topCandidate.id,
  `+${fromArchetypeSim.newCount} archetype=${fromArchetypeSim.archetypeId}`,
);
const trouserCandidate = cold.dressGaps.find((c) => c.id === 'black-smart-trousers');
const trouserDraftFromArchetype = wishlistDraftFromArchetype(trouserCandidate);
const trouserRoundTrip = simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, trouserDraftFromArchetype, defaultRules);
check(
  'wishlist.archetypeRoundTripWithOverrides',
  trouserDraftFromArchetype.uniform?.join(',') === 'smart' &&
    trouserDraftFromArchetype.smartCasual === true &&
    trouserRoundTrip.newCount === trouserCandidate.newCount &&
    trouserRoundTrip.archetypeId === 'black-smart-trousers',
  `+${trouserRoundTrip.newCount} vs ${trouserCandidate.newCount} uniform=${trouserDraftFromArchetype.uniform?.join(',')}`,
);
check(
  'wishlist.defaults',
  defaultWishlistDraft().category === 'top' &&
    defaultWishlistDraft().subcategory === 'jumper' &&
    defaultWishlistDraft().contexts.join(',') === 'dress' &&
    defaultWishlistName({ color: 'navy', subcategory: 'jumper' }) === 'Navy jumper',
  defaultWishlistName(defaultWishlistDraft()),
);

// =========================================================================
// 7. DETERMINISM
// =========================================================================
console.log('\n================ DETERMINISM ================');
const coldAgain = analyzeGaps(ITEMS, [], {}, 'cold', todayIso, undefined, defaultRules);
check('determinism.analyzeGaps', JSON.stringify(cold) === JSON.stringify(coldAgain), 'same inputs -> identical JSON');
const warmAgain = analyzeGaps(ITEMS, [], {}, 'warm', todayIso, undefined, defaultRules);
check('determinism.analyzeGapsWarm', JSON.stringify(warm) === JSON.stringify(warmAgain), 'warm identical');
const washAgain = analyzeGaps(ITEMS, washLaundry, {}, 'cold', todayIso, undefined, defaultRules);
check('determinism.analyzeGapsLaundry', JSON.stringify(washAnalysis) === JSON.stringify(washAgain), 'laundry identical');
const smartAgain = analyzeGaps(ITEMS, [], {}, 'cold', todayIso, undefined, noUniformRules);
check('determinism.analyzeGapsSmart', JSON.stringify(smart) === JSON.stringify(smartAgain), 'smart pack identical');
const hoodieAgain = simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, hoodieDraft, defaultRules);
check('determinism.simulateWishlist', JSON.stringify(hoodieSim) === JSON.stringify(hoodieAgain), 'same draft -> identical JSON');
const learned = learning.recordLearning(learning.emptyLearningProfile(), { kind: 'favorite', at: '2026-12-27T10:05:00Z', itemId: '06' }, ITEMS);
const learnedA = analyzeGaps(ITEMS, [], {}, 'cold', todayIso, learned, defaultRules);
const learnedB = analyzeGaps(ITEMS, [], {}, 'cold', todayIso, learned, defaultRules);
check('determinism.learning', JSON.stringify(learnedA) === JSON.stringify(learnedB), `events=${learned.events}`);
check(
  'determinism.inputsNotMutated',
  ITEMS.length === 18 && ITEMS.every((item) => item.id !== 'gap-grey-sweatshirt' && item.id !== 'wishlist-preview'),
  `items=${ITEMS.length}`,
);

// =========================================================================
// 8. STORAGE
// =========================================================================
console.log('\n================ STORAGE ================');
check('storage.defaultWishlist', Array.isArray(defaultState('cold').wishlist) && defaultState('cold').wishlist.length === 0, JSON.stringify(defaultState('cold').wishlist));
const rawWishlist = [
  {
    id: 'w1',
    name: '  Navy hoodie  ',
    category: 'layer',
    subcategory: 'hoodie',
    color: 'navy',
    warmth: 4,
    contexts: ['home', 'out', 'home'],
    uniform: ['smart', 'formal', 'smart'],
    smartCasual: true,
    createdAt: '2026-12-27T10:00:00.000Z',
  },
  { id: 'w2', name: 'White shirt', category: 'top', subcategory: 'shirt', color: 'white', warmth: 2, contexts: ['dress'] },
  { id: 'w3', name: 'No contexts', category: 'top', subcategory: 'tshirt', color: 'black', warmth: 1, contexts: [] },
  { id: 'w1', name: 'Duplicate id', category: 'top', subcategory: 'tshirt', color: 'black', warmth: 1, contexts: ['home'] },
  { id: 'bad1', name: 'Bad category', category: 'hat', subcategory: 'tie', color: 'navy', warmth: 1, contexts: ['home'] },
  { id: 'bad2', name: 'Mismatch', category: 'top', subcategory: 'tie', color: 'navy', warmth: 1, contexts: ['home'] },
  { id: 'bad3', name: 'Bad colour', category: 'top', subcategory: 'tshirt', color: 'purple', warmth: 1, contexts: ['home'] },
  { id: 'bad4', name: 'Bad warmth', category: 'top', subcategory: 'tshirt', color: 'black', warmth: 9, contexts: ['home'] },
  { id: 'bad5', name: 'Fractional warmth', category: 'top', subcategory: 'tshirt', color: 'black', warmth: 2.5, contexts: ['home'] },
  { id: 'bad6', name: '', category: 'top', subcategory: 'tshirt', color: 'black', warmth: 1, contexts: ['home'] },
  { id: '', name: 'No id', category: 'top', subcategory: 'tshirt', color: 'black', warmth: 1, contexts: ['home'] },
  null,
  'nope',
];
const normalized = normalizeWishlist(rawWishlist);
check(
  'storage.normalizeWishlist',
  normalized.length === 3 &&
    normalized[0].id === 'w1' &&
    normalized[0].name === 'Navy hoodie' &&
    normalized[0].contexts.join(',') === 'home,out' &&
    normalized[0].uniform.join(',') === 'formal,smart' &&
    normalized[0].smartCasual === true &&
    normalized[0].createdAt === '2026-12-27T10:00:00.000Z' &&
    normalized[1].id === 'w2' &&
    normalized[1].contexts.join(',') === 'dress' &&
    normalized[1].uniform === undefined &&
    normalized[1].smartCasual === undefined &&
    normalized[1].createdAt === '' &&
    normalized[2].id === 'w3' &&
    normalized[2].contexts.join(',') === 'home,out',
  normalized.map((w) => `${w.id}:${w.name}:${w.contexts.join('+')}:${w.uniform?.join('+') ?? '-'}`).join(' | '),
);
check('storage.normalizeWishlistNonArray', normalizeWishlist(undefined).length === 0 && normalizeWishlist({}).length === 0 && normalizeWishlist('x').length === 0, 'non-arrays -> []');
const legacyContext = normalizeWishlist([{ id: 'old', name: 'Old school piece', category: 'top', subcategory: 'shirt', color: 'white', warmth: 2, contexts: ['school'] }]);
check('storage.legacySchoolContextFallsBack', legacyContext.length === 1 && legacyContext[0].contexts.join(',') === 'home,out', legacyContext[0]?.contexts.join(','));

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
  wishlist: normalized,
};
saveState(savedState);
const loaded = loadState('mild');
check(
  'storage.roundTripWishlist',
  JSON.stringify(loaded.wishlist) === JSON.stringify(normalized),
  `${loaded.wishlist?.length} items`,
);
store.clear();
store.set('wardrobed-state-v1', JSON.stringify({ laundry: [], weather: 'cold' }));
const legacy = loadState('cold');
check('storage.legacyStateWishlistEmpty', Array.isArray(legacy.wishlist) && legacy.wishlist.length === 0, JSON.stringify(legacy.wishlist));
store.clear();
store.set('wardrobed-state-v1', JSON.stringify({ wishlist: [{ id: 'x', name: 'Bad', category: 'top', subcategory: 'tie', color: 'navy', warmth: 1, contexts: ['home'] }] }));
const corrupt = loadState('cold');
check('storage.corruptWishlistFiltered', corrupt.wishlist.length === 0, JSON.stringify(corrupt.wishlist));

// =========================================================================
// 9. PERFORMANCE
// =========================================================================
console.log('\n================ PERFORMANCE ================');
const time = (fn) => {
  const t0 = performance.now();
  const value = fn();
  return { ms: performance.now() - t0, value };
};
analyzeGaps(ITEMS, [], {}, 'cold', todayIso, undefined, defaultRules);
const coldRun = time(() => analyzeGaps(ITEMS, [], {}, 'cold', todayIso, undefined, defaultRules));
const warmRun = time(() => analyzeGaps(ITEMS, [], {}, 'warm', todayIso, undefined, defaultRules));
const laundryRun = time(() => analyzeGaps(ITEMS, washLaundry, {}, 'cold', todayIso, undefined, defaultRules));
const simRun = time(() => simulateWishlistItem(ITEMS, [], {}, 'cold', todayIso, undefined, hoodieDraft, defaultRules));
const lightRun = time(() => countNewOutfitsForDraft(ITEMS, [], 'cold', hoodieDraft, defaultRules));
console.log(
  `  timings: analyzeGaps(cold)=${coldRun.ms.toFixed(1)}ms analyzeGaps(warm)=${warmRun.ms.toFixed(1)}ms analyzeGaps(laundry)=${laundryRun.ms.toFixed(1)}ms simulateWishlist=${simRun.ms.toFixed(1)}ms countNew=${lightRun.ms.toFixed(1)}ms`,
);
check('perf.analyzeGapsCold', coldRun.ms < 300, `${coldRun.ms.toFixed(1)}ms < 300ms`);
check('perf.analyzeGapsWarm', warmRun.ms < 150, `${warmRun.ms.toFixed(1)}ms < 150ms`);
check('perf.analyzeGapsLaundry', laundryRun.ms < 300, `${laundryRun.ms.toFixed(1)}ms < 300ms`);
check('perf.simulateWishlist', simRun.ms < 200, `${simRun.ms.toFixed(1)}ms < 200ms`);
check('perf.countNewOutfits', lightRun.ms < 50, `${lightRun.ms.toFixed(1)}ms < 50ms`);
check(
  'perf.coldRunShape',
  coldRun.value.missing.length === 5 && coldRun.value.bottlenecks.length === 11 && coldRun.value.orphans.length === 1,
  `missing=${coldRun.value.missing.length} bottlenecks=${coldRun.value.bottlenecks.length} orphans=${coldRun.value.orphans.length}`,
);

// =========================================================================
// SUMMARY
// =========================================================================
const fails = results.filter((r) => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} checks passed, ${fails.length} failed`);
if (fails.length) console.log('FAILED: ' + fails.map((f) => f.id).join(', '));
process.exit(fails.length ? 1 : 0);
