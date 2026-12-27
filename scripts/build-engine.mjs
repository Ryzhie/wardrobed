#!/usr/bin/env node
// Bundles the deterministic Wardrobed demo engine (outfits + items + packs +
// priors + learning + storage + date) into a standalone ESM module at
// dist-engine/wardrobed-engine.mjs. The CLI, MCP server and Vercel API
// functions import that bundle, so they run in plain Node without Vite.
// src/data/items.ts uses import.meta.glob (Vite only), so it is stubbed here
// the same way scripts/engine-check.mjs does.
//
// Usage: node scripts/build-engine.mjs [--if-possible]
//   --if-possible  exit 0 without a bundle when esbuild is not installed
//                  (used by postinstall so production installs never fail).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "dist-engine");
const OUT_FILE = path.join(OUT_DIR, "wardrobed-engine.mjs");
const IF_POSSIBLE = process.argv.includes("--if-possible");

let esbuild;
try {
  esbuild = await import("esbuild");
} catch {
  if (IF_POSSIBLE) {
    console.error("wardrobed: esbuild not installed; skipping engine bundle.");
    process.exit(0);
  }
  console.error("wardrobed: esbuild is required to build the engine bundle. Run `npm install` first.");
  process.exit(1);
}

const src = (rel) => path.join(ROOT, rel);
const itemsPath = src("src/data/items.ts");
const outfitsPath = src("src/lib/outfits.ts");
const packsPath = src("src/lib/packs.ts");
const priorsPath = src("src/lib/priors.ts");
const learningPath = src("src/lib/learning.ts");
const storagePath = src("src/lib/storage.ts");
const datePath = src("src/lib/date.ts");

for (const file of [itemsPath, outfitsPath, packsPath, priorsPath, learningPath, storagePath, datePath]) {
  if (!fs.existsSync(file)) {
    console.error(`wardrobed: missing engine source ${path.relative(ROOT, file)}`);
    process.exit(1);
  }
}

const itemExports = [
  "BASE_ITEMS",
  "ITEM_BY_ID",
  "REFINED_IDS",
  "itemById",
  "itemLabel",
  "COLOR_META",
  "CATEGORY_LABELS",
  "SUBCATEGORY_LABELS",
  "PATTERN_LABELS",
  "FORMALITY_LABELS",
  "UNIFORM_LABELS",
  "FIT_LABELS",
  "FABRIC_LABELS",
  "STYLE_LABELS",
  "NECKLINE_LABELS",
];
const outfitExports = [
  "DEFAULT_RULES",
  "generateOutfits",
  "scoreOutfit",
  "buildCustomOutfit",
  "planWeek",
  "outfitChecks",
  "withReasons",
  "buildReasons",
  "outfitTitle",
  "outfitShortTitle",
  "outfitSummary",
  "outfitItems",
  "outfitItemIds",
  "outfitLayerIds",
  "orderLayers",
  "outfitInner",
  "layerSanityError",
  "layerSelectionIssues",
  "isMidlayer",
  "isOuterLayer",
  "isMidlayerWeightTop",
  "maxVisibleLayers",
  "visibleWarmth",
  "allValidOutfits",
  "comboCountForItem",
  "presetFromOutfit",
  "presetToOutfit",
  "buildInsights",
  "colorPairScore",
  "colorTheoryScore",
  "colorTheoryBreakdown",
  "hexToHsl",
  "outfitIsValid",
  "outfitMissingItems",
  "dressModeFor",
  "slotAllowsItem",
  "isLayerEligible",
  "isUniformSafe",
  "hasUniformRole",
  "isFormalTrouser",
  "isSmartTrouser",
  "isDressTrouser",
  "isFormalShirt",
  "isSmartTop",
  "isTie",
  "isUniformLayer",
  "isFormalLayer",
  "isSmartLayer",
  "isPlainTie",
  "isSmartCasualTop",
  "isSmartCasualBottom",
  "isSmartCasualLayer",
  "MAX_LAYERS_DEFAULT",
  "MAX_LAYERS_MANUAL",
  "MAX_VISIBLE_WARMTH",
];
const packsExports = [
  "DEFAULT_SCHEDULE",
  "SMART_WEEK_SCHEDULE",
  "WEEKEND_SCHEDULE",
  "RULE_IDS",
  "RULE_META",
  "DEFAULT_PACKS",
  "defaultPacks",
  "normalizePacks",
  "resolveRules",
  "updatePack",
  "togglePackRule",
  "setPackSchedule",
  "packRules",
  "activePackNames",
];
const priorsExports = ["PRETRAINED_LEARNING", "pretrainedLearning", "starterPresets"];
const learningExports = [
  "emptyLearningProfile",
  "normalizeLearningProfile",
  "isEmptyLearningProfile",
  "pairKeysForSelection",
  "recordLearning",
  "learningBonus",
  "summarizeLearning",
  "learningEventFromOutfit",
  "applyLearningEvent",
];
const storageExports = ["defaultState", "loadState", "saveState", "clearStoredState"];
const dateExports = [
  "DAY_KEYS",
  "DAY_SHORT",
  "DAY_LONG",
  "DAY_TYPE",
  "DAY_TYPE_LABEL",
  "DAY_TYPE_SHORT",
  "dayTypeDescription",
  "slotLabel",
  "slotShort",
  "slotDescription",
  "getSlotsForDay",
  "getLondonToday",
  "addDaysToIso",
  "isoToUtcDate",
  "formatDateLabel",
  "formatLongDate",
  "dayKeyForIso",
  "getUpcomingDays",
  "getNextDressDay",
  "getTodayInfo",
  "getSeasonLabel",
  "defaultWeatherForMonth",
  "weatherLabel",
  "weatherDescription",
  "daysSince",
];

const lines = [
  `import { ${itemExports.join(", ")} } from ${JSON.stringify(itemsPath)};`,
  `import * as outfits from ${JSON.stringify(outfitsPath)};`,
  `import * as packs from ${JSON.stringify(packsPath)};`,
  `import * as priors from ${JSON.stringify(priorsPath)};`,
  `import * as learning from ${JSON.stringify(learningPath)};`,
  `import * as storage from ${JSON.stringify(storagePath)};`,
  `import * as date from ${JSON.stringify(datePath)};`,
  `export { ${itemExports.join(", ")} };`,
  ...outfitExports.map((name) => `export const ${name} = outfits.${name};`),
  ...packsExports.map((name) => `export const ${name} = packs.${name};`),
  ...priorsExports.map((name) => `export const ${name} = priors.${name};`),
  ...learningExports.map((name) => `export const ${name} = learning.${name};`),
  ...storageExports.map((name) => `export const ${name} = storage.${name};`),
  ...dateExports.map((name) => `export const ${name} = date.${name};`),
  `export const ENGINE_API_VERSION = 1;`,
];

const stubGlobPlugin = {
  name: "stub-import-meta-glob",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]data[\\/]items\.ts$/ }, (args) => {
      const original = fs.readFileSync(args.path, "utf8");
      const code = original.replace(/import\.meta\.glob\([\s\S]*?\n\}\)/g, "({} as Record<string, string>)");
      if (code === original || code.includes("import.meta.glob")) {
        throw new Error(`Could not stub import.meta.glob in ${args.path}; update scripts/build-engine.mjs`);
      }
      return { contents: code, loader: "ts" };
    });
  },
};

let built;
try {
  built = await esbuild.build({
    stdin: { contents: lines.join("\n"), resolveDir: ROOT, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    logLevel: "silent",
    legalComments: "none",
    banner: {
      js: "// Generated by scripts/build-engine.mjs — do not edit. Run `npm run build:engine` to regenerate.",
    },
    plugins: [stubGlobPlugin],
  });
} catch (error) {
  console.error(`wardrobed: engine bundle failed — ${error?.message ?? error}`);
  process.exit(1);
}

const output = built.outputFiles[0].text;
fs.mkdirSync(OUT_DIR, { recursive: true });
const tmpFile = `${OUT_FILE}.tmp-${process.pid}`;
fs.writeFileSync(tmpFile, output);
fs.renameSync(tmpFile, OUT_FILE);

const mod = await import(`${pathToFileURL(OUT_FILE).href}?t=${Date.now()}`);
if (!Array.isArray(mod.BASE_ITEMS) || mod.BASE_ITEMS.length === 0) {
  console.error("wardrobed: engine bundle sanity check failed — BASE_ITEMS is empty.");
  process.exit(1);
}
if (
  typeof mod.generateOutfits !== "function" ||
  typeof mod.buildCustomOutfit !== "function" ||
  typeof mod.resolveRules !== "function" ||
  typeof mod.pretrainedLearning !== "function"
) {
  console.error("wardrobed: engine bundle sanity check failed — missing engine functions.");
  process.exit(1);
}

const kb = (Buffer.byteLength(output) / 1024).toFixed(1);
console.log(`Built ${path.relative(ROOT, OUT_FILE)} (${kb} KB, ${mod.BASE_ITEMS.length} items, engine API v${mod.ENGINE_API_VERSION})`);
