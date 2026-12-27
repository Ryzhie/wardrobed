// Wardrobed demo engine check.
// Usage: node scripts/engine-check.mjs
// Bundles the demo wardrobe + deterministic engine + constraint packs with the
// repo's own esbuild and asserts picks, pack toggles, presets, learning and
// storage behaviour.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');

const results = [];
function check(id, ok, detail = '') {
  results.push({ id, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ' :: ' + detail : ''}`);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wardrobed-engine-'));
const bundlePath = path.join(tmpDir, 'bundle.mjs');
const esbuild = await import(pathToFileURL(path.join(ROOT, 'node_modules/esbuild/lib/main.js')).href);
const entry = `
import { BASE_ITEMS, itemById, COLOR_META } from ${JSON.stringify(path.join(ROOT, 'src/data/items.ts'))};
import * as outfits from ${JSON.stringify(path.join(ROOT, 'src/lib/outfits.ts'))};
import * as packs from ${JSON.stringify(path.join(ROOT, 'src/lib/packs.ts'))};
import * as learning from ${JSON.stringify(path.join(ROOT, 'src/lib/learning.ts'))};
import * as priors from ${JSON.stringify(path.join(ROOT, 'src/lib/priors.ts'))};
import * as storage from ${JSON.stringify(path.join(ROOT, 'src/lib/storage.ts'))};
import * as date from ${JSON.stringify(path.join(ROOT, 'src/lib/date.ts'))};
globalThis.__WARDROBED_ENGINE__ = { BASE_ITEMS, itemById, COLOR_META, outfits, packs, learning, priors, storage, date };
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

const { BASE_ITEMS: ITEMS, itemById, outfits, packs, learning, priors, storage, date } = globalThis.__WARDROBED_ENGINE__;
const {
  generateOutfits,
  planWeek,
  buildInsights,
  buildCustomOutfit,
  outfitIsValid,
  outfitItemIds,
  outfitLayerIds,
  outfitChecks,
  outfitSummary,
  withReasons,
  presetToOutfit,
  layerSanityError,
  visibleWarmth,
  isUniformSafe,
  isTie,
  isFormalShirt,
  isFormalTrouser,
  isSmartTop,
  isSmartTrouser,
  isSmartCasualTop,
  isSmartCasualBottom,
  isSmartCasualLayer,
  isPlainTie,
  isLayerEligible,
  outfitInner,
} = outfits;
const { defaultPacks, resolveRules, updatePack, togglePackRule, setPackSchedule, activePackNames } = packs;
const { applyLearningEvent, summarizeLearning } = learning;
const { pretrainedLearning, starterPresets } = priors;
const { getUpcomingDays, getSlotsForDay, getLondonToday, getNextDressDay, slotLabel, defaultWeatherForMonth } = date;

const TODAY = { year: 2026, month: 12, day: 27, weekdayIndex: 6, dayKey: 'sun', isoDate: '2026-12-27' };
const W = { cold: 'cold', mild: 'mild', warm: 'warm' };
const base = { items: ITEMS, laundry: [], worn: {}, todayIso: TODAY.isoDate, learning: pretrainedLearning() };
const gen = (slot, dayType, weather, rules, extra = {}) =>
  generateOutfits({ ...base, slot, dayType, weather, rules, limit: 60, ...extra });

const defaultRules = resolveRules(undefined);
const packsDefault = defaultPacks();

/* ------------------------------------------------------------------ */
/* A. Default rules, schedule and labels                               */
/* ------------------------------------------------------------------ */

check('defaults: dressPack uniform', defaultRules.dressPack === 'uniform', defaultRules.dressPack);
check('defaults: schedule formal Mon/Tue', defaultRules.schedule.mon === 'formal' && defaultRules.schedule.tue === 'formal');
check('defaults: schedule smart Wed-Fri', ['wed', 'thu', 'fri'].every((d) => defaultRules.schedule[d] === 'smart'));
check('defaults: schedule weekend Sat/Sun', defaultRules.schedule.sat === 'weekend' && defaultRules.schedule.sun === 'weekend');
check('defaults: warmth cap 10', defaultRules.warmthCapValue === 10, defaultRules.warmthCapValue);
check('defaults: uniform rules on', ['formalDayRules', 'smartDayRules', 'tiesOnFormalDays', 'tieRules', 'uniformSafeOnly', 'uniformLayerRules'].every((r) => defaultRules[r] === true));
check('defaults: casual rules on except coldNoShorts', ['shirtShorts', 'layersOverShorts', 'joggersSmartTops', 'hoodieTrousers', 'warmthCap', 'noTieCasual'].every((r) => defaultRules[r] === true) && defaultRules.coldNoShorts === false);
check('defaults: smartCasualRules on', defaultRules.smartCasualRules === true);
check('defaults: three packs', packsDefault.length === 3 && packsDefault.map((p) => p.id).join(',') === 'uniform,smart,casual');

check('slots: formal day home+dress', getSlotsForDay('formal').join(',') === 'home,dress');
check('slots: smart day home+dress', getSlotsForDay('smart').join(',') === 'home,dress');
check('slots: weekend home+out', getSlotsForDay('weekend').join(',') === 'home,out');
check('labels: uniform dress slot is At school', slotLabel('dress', 'uniform') === 'At school', slotLabel('dress', 'uniform'));
check('labels: smart dress slot is Smart casual', slotLabel('dress', 'smart') === 'Smart casual', slotLabel('dress', 'smart'));
check('labels: home and out', slotLabel('home', 'uniform') === 'At home' && slotLabel('out', 'uniform') === 'Out & about');

const week = getUpcomingDays(7, TODAY, defaultRules.schedule);
check('week: 7 days', week.length === 7);
check('week: Sunday is weekend', week[0].type === 'weekend' && week[0].key === 'sun');
check('week: Monday is formal', week[1].key === 'mon' && week[1].type === 'formal');
check('week: next dress day is Monday', getNextDressDay(TODAY, defaultRules.schedule).key === 'mon');
check('weather: seasonal defaults', defaultWeatherForMonth(12) === 'cold' && defaultWeatherForMonth(7) === 'warm' && defaultWeatherForMonth(4) === 'mild');

/* ------------------------------------------------------------------ */
/* B. Generation under default rules                                   */
/* ------------------------------------------------------------------ */

const homeOutfits = gen('home', 'weekend', W.mild, defaultRules);
const outOutfits = gen('out', 'weekend', W.mild, defaultRules);
const formalOutfits = gen('dress', 'formal', W.cold, defaultRules);
const smartOutfits = gen('dress', 'smart', W.mild, defaultRules);

check('gen: home has candidates', homeOutfits.length > 0, homeOutfits.length);
check('gen: out has candidates', outOutfits.length > 0, outOutfits.length);
check('gen: formal has candidates', formalOutfits.length > 0, formalOutfits.length);
check('gen: smart has candidates', smartOutfits.length > 0, smartOutfits.length);

const allDefault = [...homeOutfits, ...outOutfits, ...formalOutfits, ...smartOutfits];
check('gen: every default pick is valid', allDefault.every((o) => outfitIsValid(o, ITEMS, [], defaultRules)));
check('gen: home picks are home slot', homeOutfits.every((o) => o.slot === 'home'));
check('gen: out picks are out slot', outOutfits.every((o) => o.slot === 'out'));
check('gen: no ties at home or out', [...homeOutfits, ...outOutfits].every((o) => !o.accessoryId));
check('gen: formal picks all have a tie', formalOutfits.every((o) => Boolean(o.accessoryId) && isTie(itemById(ITEMS, o.accessoryId))));
check('gen: formal picks are formal shirt + formal trousers', formalOutfits.every((o) => isFormalShirt(itemById(ITEMS, o.topId)) && isFormalTrouser(itemById(ITEMS, o.bottomId))));
check('gen: formal layers are uniform-safe', formalOutfits.every((o) => outfitLayerIds(o).every((id) => isUniformSafe(itemById(ITEMS, id)))));
check('gen: smart picks are smart tops + smart trousers', smartOutfits.every((o) => isSmartTop(itemById(ITEMS, o.topId)) && isSmartTrouser(itemById(ITEMS, o.bottomId))));
check('gen: smart layers are uniform-safe', smartOutfits.every((o) => outfitLayerIds(o).every((id) => isUniformSafe(itemById(ITEMS, id)))));
check(
  'gen: smart ties only plain tie + plain formal shirt + formal trousers + no layer',
  smartOutfits.every((o) => {
    if (!o.accessoryId) return true;
    const tie = itemById(ITEMS, o.accessoryId);
    const top = itemById(ITEMS, o.topId);
    const bottom = itemById(ITEMS, o.bottomId);
    return isPlainTie(tie) && isFormalShirt(top) && top.pattern === 'plain' && isFormalTrouser(bottom) && outfitLayerIds(o).length === 0;
  }),
);
check('gen: dress picks only use uniform-safe pieces', [...formalOutfits, ...smartOutfits].every((o) => outfitItemIds(o).every((id) => isUniformSafe(itemById(ITEMS, id)))));
check(
  'gen: warmth cap respected',
  allDefault.every((o) => visibleWarmth(itemById(ITEMS, o.topId), outfitLayerIds(o).map((id) => itemById(ITEMS, id))) <= defaultRules.warmthCapValue),
);
check(
  'gen: no layers over shorts',
  [...homeOutfits, ...outOutfits].every((o) => {
    const bottom = itemById(ITEMS, o.bottomId);
    return !(bottom.subcategory === 'shorts' && outfitLayerIds(o).length > 0);
  }),
);
check(
  'gen: no shirt with shorts',
  [...homeOutfits, ...outOutfits].every((o) => {
    const top = itemById(ITEMS, o.topId);
    const bottom = itemById(ITEMS, o.bottomId);
    return !(bottom.subcategory === 'shorts' && top.subcategory === 'shirt');
  }),
);
check(
  'gen: no joggers with smart tops',
  [...homeOutfits, ...outOutfits].every((o) => {
    const top = itemById(ITEMS, o.topId);
    const bottom = itemById(ITEMS, o.bottomId);
    return !(bottom.subcategory === 'joggers' && ['shirt', 'polo', 'jumper'].includes(top.subcategory));
  }),
);
check(
  'gen: no hoodies with trousers',
  [...homeOutfits, ...outOutfits].every((o) => {
    const top = itemById(ITEMS, o.topId);
    const bottom = itemById(ITEMS, o.bottomId);
    const layers = outfitLayerIds(o).map((id) => itemById(ITEMS, id));
    const hasHoodie = top.subcategory === 'hoodie' || layers.some((l) => l.subcategory === 'hoodie' || l.subcategory === 'trackjacket');
    const smartTrousers = bottom.subcategory === 'trousers' || ['shirt', 'polo', 'jumper'].includes(top.subcategory) || Boolean(top.collaredShirt);
    return !(hasHoodie && smartTrousers);
  }),
);

const again = gen('home', 'weekend', W.mild, defaultRules, { seed: 0 });
const firstA = homeOutfits[0];
const firstB = again[0];
check('gen: deterministic for same seed', firstA && firstB && firstA.id === firstB.id, `${firstA?.id} vs ${firstB?.id}`);
const shuffled = gen('home', 'weekend', W.mild, defaultRules, { seed: 9 });
check('gen: different seed can change picks', shuffled.length > 0 && shuffled[0].id !== firstA.id, `${firstA?.id} vs ${shuffled[0]?.id}`);

const withReasonsList = homeOutfits.slice(0, 3).map((o) => withReasons(o, ITEMS, {}, TODAY.isoDate, defaultRules));
check('gen: withReasons adds reasons', withReasonsList.every((o) => Array.isArray(o.reasons) && o.reasons.length > 0));
check('gen: outfitSummary is non-empty', withReasonsList.every((o) => typeof outfitSummary(o, ITEMS, defaultRules) === 'string' && outfitSummary(o, ITEMS, defaultRules).length > 0));

const planResult = planWeek({ items: ITEMS, laundry: [], weather: W.mild, worn: {}, todayIso: TODAY.isoDate, days: week, seed: 0, learning: pretrainedLearning(), rules: defaultRules });
const plannedSlots = Object.values(planResult.plan).reduce((n, day) => n + Object.keys(day).length, 0);
check('planWeek: 14 slots planned', plannedSlots === 14 && planResult.missing.length === 0, `${plannedSlots} planned, ${planResult.missing.length} missing`);
check('planWeek: every planned look valid', Object.values(planResult.plan).every((day) => Object.values(day).every((o) => outfitIsValid(o, ITEMS, [], defaultRules))));
const planKeys = Object.values(planResult.plan).flatMap((day) => Object.values(day).map((o) => `${o.topId}|${o.bottomId}|${outfitLayerIds(o).join('+')}|${o.accessoryId ?? ''}`));
check('planWeek: no repeated look in the week', new Set(planKeys).size === planKeys.length, `${new Set(planKeys).size}/${planKeys.length}`);

/* ------------------------------------------------------------------ */
/* C. Constraint pack toggles                                          */
/* ------------------------------------------------------------------ */

// Uniform off -> smart casual governs weekdays.
const noUniform = updatePack(packsDefault, 'uniform', { enabled: false });
const noUniformRules = resolveRules(noUniform);
check('pack uniform off: dressPack smart', noUniformRules.dressPack === 'smart', noUniformRules.dressPack);
check('pack uniform off: Mon-Fri smart', ['mon', 'tue', 'wed', 'thu', 'fri'].every((d) => noUniformRules.schedule[d] === 'smart'));
check('pack uniform off: weekend stays weekend', noUniformRules.schedule.sat === 'weekend' && noUniformRules.schedule.sun === 'weekend');
check('pack uniform off: dress label Smart casual', slotLabel('dress', noUniformRules.dressPack) === 'Smart casual');
check('pack uniform off: uniform rules off', ['formalDayRules', 'smartDayRules', 'tiesOnFormalDays', 'tieRules', 'uniformSafeOnly', 'uniformLayerRules'].every((r) => noUniformRules[r] === false));
const smartCasualOutfits = gen('dress', 'smart', W.mild, noUniformRules);
check('pack uniform off: smart-casual picks exist', smartCasualOutfits.length > 0, smartCasualOutfits.length);
check('pack uniform off: picks are valid', smartCasualOutfits.every((o) => outfitIsValid(o, ITEMS, [], noUniformRules)));
check('pack uniform off: no ties', smartCasualOutfits.every((o) => !o.accessoryId));
check('pack uniform off: smart-casual tops + bottoms', smartCasualOutfits.every((o) => isSmartCasualTop(itemById(ITEMS, o.topId)) && isSmartCasualBottom(itemById(ITEMS, o.bottomId))));
check('pack uniform off: layers are smart-casual', smartCasualOutfits.every((o) => outfitLayerIds(o).every((id) => isSmartCasualLayer(itemById(ITEMS, id)))));
const weekSmart = getUpcomingDays(7, TODAY, noUniformRules.schedule);
check('pack uniform off: Monday becomes smart', weekSmart[1].key === 'mon' && weekSmart[1].type === 'smart');
check('pack uniform off: active packs list', activePackNames(noUniformRules).includes('Smart casual') && !activePackNames(noUniformRules).includes('School uniform'), activePackNames(noUniformRules).join(', '));

// Uniform + smart off -> no dress pack, every day weekend.
const noDress = updatePack(noUniform, 'smart', { enabled: false });
const noDressRules = resolveRules(noDress);
check('pack dress off: dressPack null', noDressRules.dressPack === null, String(noDressRules.dressPack));
check('pack dress off: all days weekend', Object.values(noDressRules.schedule).every((t) => t === 'weekend'));
const weekNoDress = getUpcomingDays(7, TODAY, noDressRules.schedule);
check('pack dress off: week has no dress days', weekNoDress.every((d) => d.type === 'weekend' && getSlotsForDay(d.type).join(',') === 'home,out'));
check('pack dress off: no dress picks generated', gen('dress', 'formal', W.mild, noDressRules).length === 0);
check('pack dress off: home/out still work', gen('home', 'weekend', W.mild, noDressRules).length > 0 && gen('out', 'weekend', W.mild, noDressRules).length > 0);
check('pack dress off: active packs exclude dress packs', !activePackNames(noDressRules).some((n) => n === 'School uniform' || n === 'Smart casual'), activePackNames(noDressRules).join(', '));

// tiesOnFormalDays off -> formal picks may skip the tie.
const noTieRequired = togglePackRule(packsDefault, 'uniform', 'tiesOnFormalDays', false);
const noTieRules = resolveRules(noTieRequired);
const formalNoTie = gen('dress', 'formal', W.cold, noTieRules);
check('rule tiesOnFormalDays off: formal picks exist', formalNoTie.length > 0, formalNoTie.length);
check('rule tiesOnFormalDays off: some picks skip the tie', formalNoTie.some((o) => !o.accessoryId), `${formalNoTie.filter((o) => !o.accessoryId).length}/${formalNoTie.length} without tie`);
check('rule tiesOnFormalDays off: top pick skips the tie', !formalNoTie[0]?.accessoryId, String(formalNoTie[0]?.accessoryId));
check('rule tiesOnFormalDays on: top pick keeps the tie', Boolean(formalOutfits[0]?.accessoryId), String(formalOutfits[0]?.accessoryId));
check('rule tiesOnFormalDays off: picks valid', formalNoTie.every((o) => outfitIsValid(o, ITEMS, [], noTieRules)));

// tieRules off -> tie with a layer on a smart day becomes valid.
const tieRulesOff = resolveRules(togglePackRule(packsDefault, 'uniform', 'tieRules', false));
const tieWithLayer = { id: 'x', slot: 'dress', dayType: 'smart', topId: '04', bottomId: '15', layerIds: ['18'], accessoryId: '16', weather: W.mild, score: 0, reasons: [], palette: [] };
check('rule tieRules on: tie + layer on smart day invalid', !outfitIsValid(tieWithLayer, ITEMS, [], defaultRules));
check('rule tieRules off: tie + layer on smart day valid', outfitIsValid(tieWithLayer, ITEMS, [], tieRulesOff));

// uniformSafeOnly off + relaxed dress mode -> non-uniform pieces allowed in the dress slot.
const relaxedDress = resolveRules(
  updatePack(togglePackRule(togglePackRule(packsDefault, 'uniform', 'formalDayRules', false), 'uniform', 'smartDayRules', false), 'uniform', { enabled: true }),
);
const relaxedDressOpen = resolveRules(
  updatePack(
    togglePackRule(togglePackRule(togglePackRule(packsDefault, 'uniform', 'formalDayRules', false), 'uniform', 'smartDayRules', false), 'uniform', 'uniformSafeOnly', false),
    'uniform',
    { enabled: true },
  ),
);
const casualInDress = { id: 'y', slot: 'dress', dayType: 'formal', topId: '01', bottomId: '10', weather: W.mild, score: 0, reasons: [], palette: [] };
check('rule uniformSafeOnly on: casual tee + jeans invalid in dress slot', !outfitIsValid(casualInDress, ITEMS, [], relaxedDress));
check('rule uniformSafeOnly off: casual tee + jeans valid in relaxed dress slot', outfitIsValid(casualInDress, ITEMS, [], relaxedDressOpen));
const relaxedPicks = gen('dress', 'formal', W.mild, relaxedDressOpen);
check('rule uniformSafeOnly off: relaxed dress picks include non-uniform pieces', relaxedPicks.some((o) => outfitItemIds(o).some((id) => !isUniformSafe(itemById(ITEMS, id)))), `${relaxedPicks.length} picks`);

// layersOverShorts off -> shorts + layer allowed.
const layersOverShortsOff = resolveRules(togglePackRule(packsDefault, 'casual', 'layersOverShorts', false));
const shortsLayer = { id: 'z', slot: 'out', dayType: 'weekend', topId: '01', bottomId: '14', layerIds: ['09'], weather: W.mild, score: 0, reasons: [], palette: [] };
check('rule layersOverShorts on: shorts + layer invalid', !outfitIsValid(shortsLayer, ITEMS, [], defaultRules));
check('rule layersOverShorts off: shorts + layer valid', outfitIsValid(shortsLayer, ITEMS, [], layersOverShortsOff));
const shortsLayerPicks = gen('out', 'weekend', W.mild, layersOverShortsOff, { limit: 200 });
check('rule layersOverShorts off: generator can pick shorts + layer', shortsLayerPicks.some((o) => itemById(ITEMS, o.bottomId).subcategory === 'shorts' && outfitLayerIds(o).length > 0), `${shortsLayerPicks.length} picks`);

// shirtShorts / joggersSmartTops / hoodieTrousers / noTieCasual toggles.
const shirtShortsOutfit = { id: 'a', slot: 'out', dayType: 'weekend', topId: '04', bottomId: '14', weather: W.mild, score: 0, reasons: [], palette: [] };
check('rule shirtShorts on: shirt + shorts invalid', !outfitIsValid(shirtShortsOutfit, ITEMS, [], defaultRules));
check('rule shirtShorts off: shirt + shorts valid', outfitIsValid(shirtShortsOutfit, ITEMS, [], resolveRules(togglePackRule(packsDefault, 'casual', 'shirtShorts', false))));
const joggersSmart = { id: 'b', slot: 'out', dayType: 'weekend', topId: '05', bottomId: '12', weather: W.mild, score: 0, reasons: [], palette: [] };
check('rule joggersSmartTops on: polo + joggers invalid', !outfitIsValid(joggersSmart, ITEMS, [], defaultRules));
check('rule joggersSmartTops off: polo + joggers valid', outfitIsValid(joggersSmart, ITEMS, [], resolveRules(togglePackRule(packsDefault, 'casual', 'joggersSmartTops', false))));
const hoodieTrousers = { id: 'c', slot: 'out', dayType: 'weekend', topId: '01', bottomId: '15', layerIds: ['07'], weather: W.mild, score: 0, reasons: [], palette: [] };
check('rule hoodieTrousers on: hoodie layer + trousers invalid', !outfitIsValid(hoodieTrousers, ITEMS, [], defaultRules));
check('rule hoodieTrousers off: hoodie layer + trousers valid', outfitIsValid(hoodieTrousers, ITEMS, [], resolveRules(togglePackRule(packsDefault, 'casual', 'hoodieTrousers', false))));
const tieAtHome = { id: 'd', slot: 'out', dayType: 'weekend', topId: '04', bottomId: '15', accessoryId: '16', weather: W.mild, score: 0, reasons: [], palette: [] };
check('rule noTieCasual on: tie out & about invalid', !outfitIsValid(tieAtHome, ITEMS, [], defaultRules));
check('rule noTieCasual off: tie out & about valid', outfitIsValid(tieAtHome, ITEMS, [], resolveRules(togglePackRule(packsDefault, 'casual', 'noTieCasual', false))));

// coldNoShorts on -> no shorts in cold weather.
const coldNoShortsRules = resolveRules(togglePackRule(packsDefault, 'casual', 'coldNoShorts', true));
const coldHome = gen('home', 'weekend', W.cold, coldNoShortsRules, { limit: 200 });
const coldHomeDefault = gen('home', 'weekend', W.cold, defaultRules, { limit: 200 });
check('rule coldNoShorts on: no shorts in cold picks', coldHome.every((o) => itemById(ITEMS, o.bottomId).subcategory !== 'shorts'), `${coldHome.length} picks`);
check('rule coldNoShorts off: shorts can appear in cold picks', coldHomeDefault.some((o) => itemById(ITEMS, o.bottomId).subcategory === 'shorts'), `${coldHomeDefault.length} picks`);

// warmthCap off / tighter cap.
const tightCap = resolveRules(updatePack(packsDefault, 'casual', { warmthCap: 6 }));
const tightHome = gen('home', 'weekend', W.cold, tightCap, { limit: 200 });
check('rule warmthCap 6: picks respect cap', tightHome.length > 0 && tightHome.every((o) => visibleWarmth(itemById(ITEMS, o.topId), outfitLayerIds(o).map((id) => itemById(ITEMS, id))) <= 6), `${tightHome.length} picks`);
const capOff = resolveRules(togglePackRule(packsDefault, 'casual', 'warmthCap', false));
const warmLayers = { id: 'e', slot: 'out', dayType: 'weekend', topId: '01', bottomId: '10', layerIds: ['06', '18'], weather: W.cold, score: 0, reasons: [], palette: [] };
const warmLayersWarmth = visibleWarmth(itemById(ITEMS, '01'), [itemById(ITEMS, '06'), itemById(ITEMS, '18')]);
check('warmth: tee + jumper + puffer exceeds cap 10', warmLayersWarmth > 10, `warmth ${warmLayersWarmth}`);
check('rule warmthCap on: over-cap layers rejected', layerSanityError(itemById(ITEMS, '01'), [itemById(ITEMS, '06'), itemById(ITEMS, '18')], defaultRules) !== null);
check('rule warmthCap off: over-cap layers allowed', layerSanityError(itemById(ITEMS, '01'), [itemById(ITEMS, '06'), itemById(ITEMS, '18')], capOff) === null);
check('rule warmthCap off: over-cap outfit valid', outfitIsValid(warmLayers, ITEMS, [], capOff));
check('rule warmthCap on: over-cap outfit invalid', !outfitIsValid(warmLayers, ITEMS, [], defaultRules));
const capOffPicks = gen('out', 'weekend', W.cold, capOff, { limit: 300 });
check('rule warmthCap off: generator can exceed cap', capOffPicks.some((o) => visibleWarmth(itemById(ITEMS, o.topId), outfitLayerIds(o).map((id) => itemById(ITEMS, id))) > 10), `${capOffPicks.length} picks`);
const capOnPicks = gen('out', 'weekend', W.cold, defaultRules, { limit: 300 });
check('rule warmthCap on: generator stays within cap', capOnPicks.length > 0 && capOnPicks.every((o) => visibleWarmth(itemById(ITEMS, o.topId), outfitLayerIds(o).map((id) => itemById(ITEMS, id))) <= 10), `${capOnPicks.length} picks`);

// Schedule editing.
const editedSchedule = setPackSchedule(packsDefault, 'uniform', 'wed', 'formal');
const editedRules = resolveRules(editedSchedule);
check('schedule edit: Wednesday becomes formal', editedRules.schedule.wed === 'formal');
const editedWeek = getUpcomingDays(7, TODAY, editedRules.schedule);
const wed = editedWeek.find((d) => d.key === 'wed');
check('schedule edit: upcoming Wednesday is formal', wed?.type === 'formal');
const satSmart = resolveRules(setPackSchedule(packsDefault, 'uniform', 'sat', 'smart'));
const satDay = getUpcomingDays(7, TODAY, satSmart.schedule).find((d) => d.key === 'sat');
check('schedule edit: Saturday can become a smart dress day', satDay?.type === 'smart' && getSlotsForDay(satDay.type).includes('dress'));

// smartCasualRules off -> relaxed smart dress picks.
const smartRelaxed = resolveRules(togglePackRule(noUniform, 'smart', 'smartCasualRules', false));
const smartRelaxedPicks = gen('dress', 'smart', W.mild, smartRelaxed);
check('rule smartCasualRules off: relaxed dress picks exist', smartRelaxedPicks.length > 0, smartRelaxedPicks.length);
check('rule smartCasualRules off: picks valid', smartRelaxedPicks.every((o) => outfitIsValid(o, ITEMS, [], smartRelaxed)));

/* ------------------------------------------------------------------ */
/* D. Insights                                                         */
/* ------------------------------------------------------------------ */

const insights = buildInsights(ITEMS, [], {}, W.mild, defaultRules);
check('insights: totals', insights.total === 18 && insights.uniformSafe === 8 && insights.clean === 18, `${insights.total}/${insights.uniformSafe}/${insights.clean}`);
check('insights: dressPack uniform', insights.dressPack === 'uniform');
check('insights: active packs', insights.activePacks.includes('School uniform') && insights.activePacks.includes('Casual'), insights.activePacks.join(', '));
check('insights: combos positive', insights.combos.formalCore > 0 && insights.combos.smartCore > 0 && insights.combos.home > 0 && insights.combos.out > 0 && insights.combos.dress > 0, JSON.stringify(insights.combos));
check('insights: smartCasual combos only with smart pack', insights.combos.smartCasual === 0);
check('insights: bottlenecks + actions', insights.bottlenecks.length > 0 && insights.actions.length > 0);
check('insights: gaps include shoes/belt/socks', ['Shoes', 'Belt', 'Socks'].every((g) => insights.gaps.includes(g)), insights.gaps.join(', '));
check('insights: palette + versatile', insights.colorCounts.length > 0 && insights.mostVersatile.length > 0);
check('insights: tie rules present with uniform pack', insights.tieRules.length > 0);
check('insights: condition check flags worn joggers', insights.conditionChecks.some((c) => c.item.id === '12'));

const insightsSmart = buildInsights(ITEMS, [], {}, W.mild, noUniformRules);
check('insights smart: dressPack smart', insightsSmart.dressPack === 'smart');
check('insights smart: smartCasual combos positive', insightsSmart.combos.smartCasual > 0 && insightsSmart.combos.dress > 0, JSON.stringify(insightsSmart.combos));
check('insights smart: active packs include Smart casual', insightsSmart.activePacks.includes('Smart casual'));

const insightsNone = buildInsights(ITEMS, [], {}, W.mild, noDressRules);
check('insights none: dressPack null + no dress combos', insightsNone.dressPack === null && insightsNone.combos.dress === 0 && insightsNone.combos.smartCasual === 0, JSON.stringify(insightsNone.combos));
check('insights none: only Casual pack active', insightsNone.activePacks.join(',') === 'Casual', insightsNone.activePacks.join(', '));

const insightsLaundry = buildInsights(ITEMS, ['01', '10'], {}, W.mild, defaultRules);
check('insights laundry: counts clean vs in laundry', insightsLaundry.inLaundry === 2 && insightsLaundry.clean === 16);

/* ------------------------------------------------------------------ */
/* E. Custom outfit, layers, presets, learning, storage                */
/* ------------------------------------------------------------------ */

const custom = buildCustomOutfit({ items: ITEMS, slot: 'home', dayType: 'weekend', weather: W.mild, topId: '01', bottomId: '10', rules: defaultRules });
check('custom: valid manual pick builds', Boolean(custom.outfit) && custom.errors.length === 0, custom.errors.join('; '));
check('custom: outfit is marked custom', custom.outfit?.custom === true);
check('custom: score in range', typeof custom.outfit?.score === 'number' && custom.outfit.score >= 0 && custom.outfit.score <= 100, String(custom.outfit?.score));
const customChecks = custom.outfit ? outfitChecks(custom.outfit, ITEMS, {}, TODAY.isoDate, {}, undefined, defaultRules) : [];
check('custom: five-check scorecard', customChecks.length === 5 && customChecks.every((c) => c.score >= 1 && c.score <= 5), customChecks.map((c) => `${c.key}:${c.score}`).join(' '));
check('custom: missing top errors', buildCustomOutfit({ items: ITEMS, slot: 'home', dayType: 'weekend', weather: W.mild, bottomId: '10', rules: defaultRules }).errors.includes('Pick a top.'));
check('custom: missing bottom errors', buildCustomOutfit({ items: ITEMS, slot: 'home', dayType: 'weekend', weather: W.mild, topId: '01', rules: defaultRules }).errors.includes('Pick a bottom.'));
const customLaundry = buildCustomOutfit({ items: ITEMS, laundry: ['01'], slot: 'home', dayType: 'weekend', weather: W.mild, topId: '01', bottomId: '10', rules: defaultRules });
check('custom: laundry item rejected', customLaundry.outfit === null && customLaundry.errors.length > 0, customLaundry.errors.join('; '));
const customLayers = buildCustomOutfit({ items: ITEMS, slot: 'home', dayType: 'weekend', weather: W.cold, topId: '06', bottomId: '12', layerIds: ['08', '18'], rules: defaultRules });
check('custom: over-cap layers rejected', customLayers.outfit === null && customLayers.errors.length > 0, customLayers.errors.join('; '));
const customThermal = buildCustomOutfit({ items: ITEMS, slot: 'home', dayType: 'weekend', weather: W.cold, topId: '01', bottomId: '10', inner: 'thermal', rules: defaultRules });
check('custom: thermal inner layer accepted', Boolean(customThermal.outfit) && outfitInner(customThermal.outfit) === 'thermal');
const customVest = buildCustomOutfit({ items: ITEMS, slot: 'home', dayType: 'weekend', weather: W.cold, topId: '01', bottomId: '10', inner: 'vest', rules: defaultRules });
check('custom: vest inner layer accepted', Boolean(customVest.outfit) && outfitInner(customVest.outfit) === 'vest');
check('custom: layer eligibility', isLayerEligible(itemById(ITEMS, '08')) && !isLayerEligible(itemById(ITEMS, '01')));

const presets = starterPresets();
check('presets: four starter presets', presets.length === 4, presets.map((p) => p.name).join(', '));
for (const preset of presets) {
  const slot = preset.slot ?? 'home';
  const dayType = slot === 'dress' ? (preset.name.toLowerCase().includes('formal') ? 'formal' : 'smart') : 'weekend';
  const res = presetToOutfit(preset, ITEMS, { slot, dayType, weather: W.mild, laundry: [], worn: {}, todayIso: TODAY.isoDate, learning: pretrainedLearning(), rules: defaultRules });
  check(`preset "${preset.name}": applies cleanly`, Boolean(res.outfit) && res.errors.length === 0, res.errors.join('; '));
}
const formalPreset = presets.find((p) => p.name.toLowerCase().includes('formal'));
const formalPresetOnSmart = presetToOutfit(formalPreset, ITEMS, { slot: 'dress', dayType: 'smart', weather: W.mild, rules: defaultRules });
check('presets: formal preset warns on smart day (tie + layer)', formalPresetOnSmart.outfit === null || formalPresetOnSmart.warnings.length > 0, [...formalPresetOnSmart.errors, ...formalPresetOnSmart.warnings].join('; '));

const priorsProfile = pretrainedLearning();
check('priors: zero events with affinities', priorsProfile.events === 0 && Object.keys(priorsProfile.itemAffinity).length > 0 && Object.keys(priorsProfile.pairAffinity).length > 0);
const priorSummary = summarizeLearning(priorsProfile);
check('priors: summary reports pretrained priors', priorSummary.hasPriors === true && priorSummary.hasSignal === false);
const emptySummary = summarizeLearning(undefined);
check('learning: empty profile has no signal', emptySummary.hasSignal === false && emptySummary.hasPriors === false);
const learned = applyLearningEvent({ laundry: [], worn: {}, plan: {}, weather: 'mild', favorites: [], addedItems: [], history: [], learning: priorsProfile }, { kind: 'wear', slot: 'home', dayType: 'weekend', topId: '01', bottomId: '10' }, ITEMS);
const learnedSummary = summarizeLearning(learned.learning);
check('learning: wear event recorded', learned.learning.events === 1 && learnedSummary.hasSignal === true && learnedSummary.events === 1, `events ${learned.learning.events}`);
check('learning: wear boosts item affinity', (learned.learning.itemAffinity['01'] ?? 0) > (priorsProfile.itemAffinity['01'] ?? 0));

// Storage round-trip with a minimal localStorage mock.
const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  },
};
const fresh = storage.loadState('cold');
check('storage: default state has packs', Array.isArray(fresh.packs) && fresh.packs.length === 3);
check('storage: default state has starter presets', Array.isArray(fresh.presets) && fresh.presets.length === 4);
check('storage: default learning is pretrained', fresh.learning?.events === 0 && Object.keys(fresh.learning?.itemAffinity ?? {}).length > 0);
const editedState = { ...fresh, packs: noUniform, weather: 'warm' };
storage.saveState(editedState);
const reloaded = storage.loadState('cold');
check('storage: round-trips pack edits', reloaded.packs.find((p) => p.id === 'uniform')?.enabled === false && reloaded.weather === 'warm');
store.set('wardrobed-state-v1', '{not json');
const recovered = storage.loadState('mild');
check('storage: corrupt state falls back to defaults', recovered.packs.length === 3 && recovered.weather === 'mild');

/* ------------------------------------------------------------------ */

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.error('FAIL');
  for (const f of failed) console.error(` - ${f.id}${f.detail ? ' :: ' + f.detail : ''}`);
  process.exit(1);
}
console.log('OK');
