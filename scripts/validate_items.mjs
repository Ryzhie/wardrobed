#!/usr/bin/env node
// Validates the procedural demo wardrobe in src/data/items.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const itemsPath = path.join(root, "src/data/items.ts");
const source = fs.readFileSync(itemsPath, "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});

const assetDir = path.join(root, "src/assets/wardrobe-opt");
const assetFiles = fs.existsSync(assetDir) ? fs.readdirSync(assetDir).filter((f) => f.endsWith(".webp")) : [];
const fakeModules = Object.fromEntries(assetFiles.map((f) => [`../assets/wardrobe-opt/${f}`, `/assets/wardrobe-opt/${f}`]));

const body = outputText
  .replace(/const imageModules = import\.meta\.glob\([\s\S]*?\n\}\);/, `const imageModules = ${JSON.stringify(fakeModules)};`)
  .replace(/import\s+type[\s\S]*?from\s+["'][^"']+["'];?/g, "")
  .replace(/export\s+const\s+/g, "const ")
  .replace(/export\s+function\s+/g, "function ");

const fn = new Function(`${body}\nreturn { BASE_ITEMS, ITEM_BY_ID, REFINED_IDS, itemById, itemLabel, COLOR_META };`);
const mod = fn();
const items = mod.BASE_ITEMS;

const errors = [];
const ids = items.map((i) => i.id);
const uniqueIds = new Set(ids);
if (items.length !== 18) errors.push(`expected 18 items, got ${items.length}`);
if (uniqueIds.size !== 18) errors.push(`expected 18 unique ids, got ${uniqueIds.size}`);
const expectedIds = Array.from({ length: 18 }, (_, i) => String(i + 1).padStart(2, "0"));
for (const id of expectedIds) if (!uniqueIds.has(id)) errors.push(`missing id ${id}`);
for (const id of ids) if (!expectedIds.includes(id)) errors.push(`unexpected id ${id}`);

const CATEGORIES = ["top", "bottom", "layer", "accessory"];
const SUBCATEGORIES = {
  top: ["shirt", "polo", "jumper", "sweatshirt", "tshirt", "longsleeve"],
  bottom: ["trousers", "jeans", "joggers", "shorts"],
  layer: ["jacket", "puffer", "hoodie", "trackjacket"],
  accessory: ["tie"],
};
const CONTEXTS = ["home", "out", "dress"];
const COLORS = Object.keys(mod.COLOR_META);

for (const item of items) {
  if (!CATEGORIES.includes(item.category)) errors.push(`${item.id} invalid category ${item.category}`);
  if (!SUBCATEGORIES[item.category]?.includes(item.subcategory)) errors.push(`${item.id} invalid subcategory ${item.subcategory}`);
  if (!COLORS.includes(item.color)) errors.push(`${item.id} invalid color ${item.color}`);
  if (typeof item.colorLabel !== "string" || !item.colorLabel) errors.push(`${item.id} missing colorLabel`);
  if (!/^#[0-9a-f]{6}$/i.test(item.colorHex ?? "")) errors.push(`${item.id} invalid colorHex ${item.colorHex}`);
  if (!Array.isArray(item.uniform)) errors.push(`${item.id} uniform must be an array`);
  for (const role of item.uniform ?? []) if (!["formal", "smart"].includes(role)) errors.push(`${item.id} invalid uniform role ${role}`);
  if (typeof item.smartCasual !== "boolean") errors.push(`${item.id} smartCasual must be boolean`);
  if (!Array.isArray(item.contexts) || item.contexts.length === 0) errors.push(`${item.id} missing contexts`);
  for (const c of item.contexts ?? []) if (!CONTEXTS.includes(c)) errors.push(`${item.id} invalid context ${c}`);
  if (!["everyday", "occasional"].includes(item.useType)) errors.push(`${item.id} invalid useType ${item.useType}`);
  if (!["like-new", "good", "worn"].includes(item.condition)) errors.push(`${item.id} invalid condition ${item.condition}`);
  if (!item.note || !item.tags?.length) errors.push(`${item.id} missing note/tags`);
  if (!item.image) errors.push(`${item.id} missing image`);
  if (item.image) {
    const file = path.join(assetDir, path.basename(item.image));
    if (!fs.existsSync(file)) errors.push(`${item.id} image file missing: ${item.image}`);
  }
  if ((item.uniform?.length ?? 0) > 0 && !item.contexts?.includes("dress")) {
    errors.push(`${item.id} uniform-safe piece must include the dress context`);
  }
  if (item.smartCasual && !item.contexts?.includes("dress")) {
    errors.push(`${item.id} smart-casual piece must include the dress context`);
  }
  if (item.tie && item.category !== "accessory") errors.push(`${item.id} tie flag on non-accessory`);
  if (item.formalTrouser && !(item.category === "bottom" && item.subcategory === "trousers")) {
    errors.push(`${item.id} formalTrouser flag on non-trousers`);
  }
  if (item.collaredShirt && !(item.category === "top" && item.subcategory === "shirt")) {
    errors.push(`${item.id} collaredShirt flag on non-shirt`);
  }
}

const ties = items.filter((i) => i.tie);
if (ties.length !== 2) errors.push(`expected 2 ties, got ${ties.length}`);
const uniformSafe = items.filter((i) => (i.uniform?.length ?? 0) > 0);
if (uniformSafe.length !== 8) errors.push(`expected 8 uniform-safe, got ${uniformSafe.length}`);
const smartCasual = items.filter((i) => i.smartCasual);
if (smartCasual.length !== 8) errors.push(`expected 8 smart-casual, got ${smartCasual.length}`);
const physical = items.reduce((sum, i) => sum + (i.quantity ?? 1), 0);
if (physical !== 18) errors.push(`expected 18 physical pieces, got ${physical}`);
const worn = items.filter((i) => i.condition === "worn").map((i) => i.id).join(",");
if (worn !== "12") errors.push(`worn expected 12 got ${worn}`);
const everyday = items.filter((i) => i.useType === "everyday").length;
const occasional = items.filter((i) => i.useType === "occasional").length;
const contexts = { home: 0, out: 0, dress: 0 };
for (const item of items) for (const c of item.contexts ?? []) contexts[c] += 1;
const categories = {};
for (const item of items) categories[item.category] = (categories[item.category] ?? 0) + 1;

console.log(`items=${items.length} unique=${uniqueIds.size} physical=${physical} ties=${ties.length} uniformSafe=${uniformSafe.length} smartCasual=${smartCasual.length}`);
console.log(`everyday=${everyday} occasional=${occasional} contexts=${JSON.stringify(contexts)} categories=${JSON.stringify(categories)}`);
console.log(`images=${items.filter((i) => i.image).length} assetFiles=${assetFiles.length}`);
if (errors.length) {
  console.error("FAIL");
  for (const e of errors) console.error(" - " + e);
  process.exit(1);
}
console.log("OK");
