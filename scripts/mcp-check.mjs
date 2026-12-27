#!/usr/bin/env node
// Wardrobed MCP smoke test.
// Usage: node scripts/mcp-check.mjs
// Spawns mcp/server.mjs over stdio, sends initialize + tools/list + tools/call
// for every tool, and asserts the responses against the engine core.
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = path.join(ROOT, "mcp", "server.mjs");
const CLI = path.join(ROOT, "bin", "wardrobed.mjs");
const ENGINE = path.join(ROOT, "dist-engine", "wardrobed-engine.mjs");

const results = [];
function check(id, ok, detail = "") {
  results.push({ id, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? "PASS" : "FAIL"} ${id}${detail ? " :: " + detail : ""}`);
}

const build = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build-engine.mjs")], {
  cwd: ROOT,
  encoding: "utf8",
});
if (build.status !== 0) {
  console.error(build.stderr || build.stdout);
  process.exit(2);
}

const engine = await import(pathToFileURL(ENGINE).href);
const core = await import(pathToFileURL(path.join(ROOT, "lib", "core.mjs")).href);
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const CHECK_KEYS = ["colour", "style", "weather", "freshness", "layers"];
const TOOL_NAMES = [
  "wardrobed_list_items",
  "wardrobed_suggest_outfits",
  "wardrobed_score_outfit",
  "wardrobed_plan_week",
  "wardrobed_explain_outfit",
];

class McpClient {
  constructor(args) {
    this.child = spawn(process.execPath, args, { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"] });
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = "";
    this.stderr = "";
    this.badLines = [];
    this.messages = [];
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => this.onData(chunk));
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk) => {
      this.stderr += chunk;
    });
    this.child.on("exit", (code, signal) => {
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`server exited (code=${code}, signal=${signal})`));
      }
      this.pending.clear();
    });
  }

  onData(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        this.badLines.push(line);
        continue;
      }
      this.messages.push(message);
      if (message.id !== undefined && this.pending.has(message.id)) {
        const entry = this.pending.get(message.id);
        clearTimeout(entry.timer);
        this.pending.delete(message.id);
        if (message.error) entry.resolve({ error: message.error });
        else entry.resolve({ result: message.result });
      }
    }
  }

  send(message) {
    this.child.stdin.write(JSON.stringify(message) + "\n");
  }

  request(method, params, timeoutMs = 15000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`timeout waiting for ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method, params) {
    this.send({ jsonrpc: "2.0", method, ...(params ? { params } : {}) });
  }

  async initialize() {
    const res = await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "wardrobed-check", version: "1.0.0" },
    });
    this.notify("notifications/initialized");
    return res;
  }

  async callTool(name, args) {
    const res = await this.request("tools/call", { name, arguments: args });
    const text = res.result?.content?.[0]?.text ?? "";
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ...res, text, json };
  }

  async close() {
    if (this.child.exitCode !== null) return;
    this.child.stdin.end();
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.child.kill("SIGKILL");
        resolve();
      }, 2000);
      this.child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

function hasFiveChecks(checks) {
  return (
    checks &&
    typeof checks === "object" &&
    CHECK_KEYS.every((key) => Number.isInteger(checks[key]) && checks[key] >= 1 && checks[key] <= 5)
  );
}

const client = new McpClient([SERVER]);
try {
  const init = await client.initialize();
  const info = init.result;
  check(
    "mcp.initialize",
    info?.serverInfo?.name === "wardrobed" &&
      info.serverInfo.version === pkg.version &&
      Boolean(info.capabilities?.tools) &&
      typeof info.instructions === "string" &&
      /deterministic/i.test(info.instructions) &&
      /18-piece/i.test(info.instructions) &&
      /packs/i.test(info.instructions) &&
      /five-check/i.test(info.instructions) &&
      /colour, style, weather, freshness and layers/i.test(info.instructions),
    info ? `${info.serverInfo?.name}@${info.serverInfo?.version} protocol=${info.protocolVersion}` : JSON.stringify(init.error),
  );

  const list = await client.request("tools/list", {});
  const tools = list.result?.tools ?? [];
  const names = tools.map((tool) => tool.name);
  check(
    "mcp.toolsList",
    TOOL_NAMES.every((name) => names.includes(name)) && names.length === TOOL_NAMES.length,
    names.join(", "),
  );
  const descriptionsOk = tools.every(
    (tool) =>
      typeof tool.description === "string" &&
      tool.description.length > 40 &&
      tool.inputSchema?.type === "object" &&
      tool.annotations?.readOnlyHint === true,
  );
  check("mcp.toolDescriptions", descriptionsOk);
  const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
  const suggestSchema = byName.wardrobed_suggest_outfits?.inputSchema ?? {};
  const scoreSchema = byName.wardrobed_score_outfit?.inputSchema ?? {};
  const planSchema = byName.wardrobed_plan_week?.inputSchema ?? {};
  const itemsSchema = byName.wardrobed_list_items?.inputSchema ?? {};
  const packsEnum = suggestSchema.properties?.packs?.items?.enum ?? [];
  const schemasOk =
    ["slot", "dayType", "weather"].every((key) => suggestSchema.required?.includes(key)) &&
    ["limit", "laundry", "packs", "detail"].every((key) => key in (suggestSchema.properties ?? {})) &&
    ["top", "bottom", "slot", "dayType", "weather"].every((key) => scoreSchema.required?.includes(key)) &&
    ["layers", "accessory", "inner", "laundry", "packs", "detail"].every((key) => key in (scoreSchema.properties ?? {})) &&
    ["weather", "days", "start", "packs"].every((key) => key in (planSchema.properties ?? {})) &&
    ["category", "clean", "laundry", "detail"].every((key) => key in (itemsSchema.properties ?? {})) &&
    ["uniform", "smart", "casual"].every((id) => packsEnum.includes(id)) &&
    JSON.stringify(suggestSchema.properties?.slot?.enum) === JSON.stringify(["home", "dress", "out"]);
  check("mcp.toolSchemas", schemasOk, `packs enum=${packsEnum.join(",")}`);

  const items = await client.callTool("wardrobed_list_items", { category: "top" });
  check(
    "mcp.listItems",
    items.json?.count === 6 &&
      items.json.items.length === 6 &&
      items.json.items.every(
        (item) =>
          item.category === "top" &&
          typeof item.id === "string" &&
          typeof item.colorLabel === "string" &&
          Array.isArray(item.contexts) &&
          Array.isArray(item.uniform) &&
          typeof item.smartCasual === "boolean",
      ) &&
      !("note" in items.json.items[0]),
    `count=${items.json?.count}`,
  );

  const itemsFull = await client.callTool("wardrobed_list_items", { category: "accessory", detail: "full" });
  check(
    "mcp.listItemsFull",
    itemsFull.json?.count === 2 && itemsFull.json.items.every((item) => typeof item.note === "string" && Array.isArray(item.tags)),
    `count=${itemsFull.json?.count}`,
  );

  const itemsClean = await client.callTool("wardrobed_list_items", { clean: true, laundry: ["12", "05"] });
  const cleanIds = itemsClean.json?.items.map((item) => item.id) ?? [];
  check("mcp.listItemsClean", itemsClean.json?.count === 16 && !cleanIds.includes("12") && !cleanIds.includes("05"), `count=${itemsClean.json?.count}`);

  const suggestArgs = { slot: "dress", dayType: "formal", weather: "cold", limit: 3 };
  const suggest = await client.callTool("wardrobed_suggest_outfits", suggestArgs);
  const outfits = suggest.json?.outfits ?? [];
  const suggestOk =
    suggest.json?.count === 3 &&
    outfits.length === 3 &&
    JSON.stringify(suggest.json?.query?.packs) === JSON.stringify(["uniform", "smart", "casual"]) &&
    outfits.every(
      (outfit, index) =>
        hasFiveChecks(outfit.checks) &&
        typeof outfit.title === "string" &&
        outfit.title.length > 0 &&
        Number.isInteger(outfit.score) &&
        Array.isArray(outfit.pieces) &&
        outfit.pieces.length >= 2 &&
        Array.isArray(outfit.reasons) &&
        outfit.reasons.length >= 1 &&
        (index === 0 || outfits[index - 1].score >= outfit.score),
    );
  check("mcp.suggest", suggestOk, outfits[0] ? `${outfits[0].id} score=${outfits[0].score}` : "no outfits");

  const suggestRef = core.suggestOutfits(suggestArgs);
  check(
    "mcp.suggestMatchesCore",
    JSON.stringify(suggest.json) === JSON.stringify(suggestRef),
    outfits[0]?.id ?? "",
  );

  const suggestOne = await client.callTool("wardrobed_suggest_outfits", { ...suggestArgs, limit: 1 });
  const suggestFull = await client.callTool("wardrobed_suggest_outfits", { ...suggestArgs, limit: 1, detail: "full" });
  const fullOutfit = suggestFull.json?.outfits?.[0];
  check(
    "mcp.suggestFull",
    fullOutfit &&
      Array.isArray(fullOutfit.palette) &&
      Array.isArray(fullOutfit.checkRows) &&
      fullOutfit.checkRows.length === 5 &&
      typeof fullOutfit.topId === "string" &&
      Array.isArray(fullOutfit.layerIds) &&
      fullOutfit.slot === "dress",
  );
  check(
    "mcp.detailSavesTokens",
    suggestOne.text.length < suggestFull.text.length,
    `summary=${suggestOne.text.length}B full=${suggestFull.text.length}B`,
  );

  const smartSuggest = await client.callTool("wardrobed_suggest_outfits", {
    slot: "dress",
    dayType: "formal",
    weather: "cold",
    limit: 3,
    packs: ["smart"],
  });
  const smartOutfits = smartSuggest.json?.outfits ?? [];
  const smartOk =
    JSON.stringify(smartSuggest.json?.query?.packs) === JSON.stringify(["smart"]) &&
    smartOutfits.length > 0 &&
    smartOutfits.every((outfit) => {
      const top = engine.ITEM_BY_ID[outfit.pieces.find((piece) => piece.role === "top")?.id];
      const bottom = engine.ITEM_BY_ID[outfit.pieces.find((piece) => piece.role === "bottom")?.id];
      return (
        !outfit.pieces.some((piece) => piece.role === "accessory") &&
        engine.isSmartCasualTop(top) &&
        engine.isSmartCasualBottom(bottom)
      );
    });
  check("mcp.suggestPacksSmart", smartOk, smartOutfits[0] ? `${smartOutfits[0].id} ${smartOutfits[0].title}` : "no outfits");

  const noPacksSuggest = await client.callTool("wardrobed_suggest_outfits", {
    slot: "dress",
    dayType: "formal",
    weather: "cold",
    packs: [],
  });
  check(
    "mcp.suggestNoPacks",
    JSON.stringify(noPacksSuggest.json?.query?.packs) === JSON.stringify([]) && noPacksSuggest.json?.count === 0,
    `count=${noPacksSuggest.json?.count}`,
  );

  const scoreArgs = {
    top: "04",
    bottom: "15",
    layers: ["18"],
    accessory: "16",
    slot: "dress",
    dayType: "formal",
    weather: "cold",
  };
  const score = await client.callTool("wardrobed_score_outfit", scoreArgs);
  const scoreRef = core.scoreOutfitSelection(scoreArgs);
  const scoreOk =
    score.json?.valid === true &&
    score.json.score === 99 &&
    hasFiveChecks(score.json.checks) &&
    score.json.warnings.length === 0 &&
    score.json.errors.length === 0 &&
    score.json.reasons.length >= 1 &&
    score.json.pieces.length === 4 &&
    JSON.stringify(score.json) === JSON.stringify(scoreRef);
  check("mcp.score", scoreOk, score.json ? `score=${score.json.score} total=${score.json.total}` : "no json");

  const scoreInvalid = await client.callTool("wardrobed_score_outfit", { ...scoreArgs, top: "99" });
  check(
    "mcp.scoreInvalid",
    scoreInvalid.result?.isError !== true &&
      scoreInvalid.json?.valid === false &&
      scoreInvalid.json.outfit === null &&
      scoreInvalid.json.errors.includes("Top item 99 was not found."),
    JSON.stringify(scoreInvalid.json?.errors),
  );

  const scoreVest = await client.callTool("wardrobed_score_outfit", { ...scoreArgs, inner: "vest" });
  check(
    "mcp.scoreInner",
    scoreVest.json?.valid === true && scoreVest.json.outfit.inner === "vest" && scoreVest.json.checks.layers >= 4,
    `inner=${scoreVest.json?.outfit?.inner}`,
  );

  const scoreSmart = await client.callTool("wardrobed_score_outfit", { ...scoreArgs, packs: ["smart"] });
  check(
    "mcp.scorePacksSmart",
    scoreSmart.json?.valid === true &&
      JSON.stringify(scoreSmart.json.query.packs) === JSON.stringify(["smart"]) &&
      scoreSmart.json.warnings.includes("Ties don't belong in the smart-casual slot."),
    JSON.stringify(scoreSmart.json?.warnings),
  );

  const plan = await client.callTool("wardrobed_plan_week", { weather: "cold", days: 7, start: "2026-12-28" });
  const planJson = plan.json;
  const planOk =
    planJson?.dayCount === 7 &&
    planJson.slotCount === 14 &&
    planJson.plannedCount === 14 &&
    planJson.missing.length === 0 &&
    planJson.days.length === 7 &&
    planJson.days[0].date === "2026-12-28" &&
    planJson.days[0].dayKey === "mon" &&
    planJson.days[0].slots.length === 2 &&
    JSON.stringify(planJson.days[0].slots.map((slot) => slot.slot)) === JSON.stringify(["home", "dress"]) &&
    planJson.days.every((day) =>
      day.slots.every(
        (slot) =>
          slot.outfit &&
          typeof slot.outfit.title === "string" &&
          hasFiveChecks(slot.outfit.checks) &&
          Number.isInteger(slot.outfit.score),
      ),
    );
  check("mcp.plan", planOk, planJson ? `days=${planJson.dayCount} slots=${planJson.slotCount} planned=${planJson.plannedCount}` : "no json");

  const planCasual = await client.callTool("wardrobed_plan_week", {
    weather: "cold",
    days: 7,
    start: "2026-12-28",
    packs: ["casual"],
  });
  const planCasualJson = planCasual.json;
  check(
    "mcp.planPacksCasual",
    planCasualJson?.dayCount === 7 &&
      planCasualJson.slotCount === 14 &&
      planCasualJson.plannedCount === 14 &&
      planCasualJson.days.every(
        (day) =>
          day.dayType === "weekend" &&
          JSON.stringify(day.slots.map((slot) => slot.slot)) === JSON.stringify(["home", "out"]),
      ),
    planCasualJson ? planCasualJson.days.map((day) => day.dayType).join(",") : "no json",
  );

  const explain = await client.callTool("wardrobed_explain_outfit", scoreArgs);
  const explainOk =
    explain.json?.valid === true &&
    explain.json.score === score.json.score &&
    Array.isArray(explain.json.checks) &&
    explain.json.checks.length === 5 &&
    CHECK_KEYS.every((key, index) => explain.json.checks[index].key === key) &&
    explain.json.checks.every(
      (row) =>
        typeof row.label === "string" &&
        Number.isInteger(row.score) &&
        (row.verdict === "pass" || row.verdict === "below-bar") &&
        typeof row.measures === "string" &&
        row.measures.length > 0 &&
        typeof row.explanation === "string" &&
        row.explanation.length > 0,
    ) &&
    JSON.stringify(explain.json.reasons) === JSON.stringify(score.json.reasons);
  check("mcp.explain", explainOk, explain.json ? explain.json.checks.map((row) => `${row.key}:${row.score}`).join(" ") : "no json");

  const badArgs = await client.callTool("wardrobed_suggest_outfits", { slot: "moon", dayType: "formal", weather: "cold" });
  check(
    "mcp.invalidArgs",
    badArgs.result?.isError === true && /slot/.test(badArgs.text) && /validation/i.test(badArgs.text),
    badArgs.text.slice(0, 120),
  );

  const badPack = await client.callTool("wardrobed_suggest_outfits", {
    slot: "dress",
    dayType: "formal",
    weather: "cold",
    packs: ["nope"],
  });
  check(
    "mcp.invalidPack",
    badPack.result?.isError === true && /packs/.test(badPack.text) && /validation/i.test(badPack.text),
    badPack.text.slice(0, 160),
  );

  const unknownTool = await client.callTool("wardrobed_nope", {});
  check(
    "mcp.unknownTool",
    unknownTool.result?.isError === true && /not found/i.test(unknownTool.text),
    unknownTool.text.slice(0, 120),
  );

  check("mcp.cleanStdout", client.badLines.length === 0, client.badLines.slice(0, 2).join(" | "));
} catch (error) {
  check("mcp.session", false, error?.message ?? String(error));
} finally {
  await client.close();
}

// --- `wardrobed mcp` subcommand -------------------------------------------
{
  const cliClient = new McpClient([CLI, "mcp"]);
  try {
    const init = await cliClient.initialize();
    const list = await cliClient.request("tools/list", {});
    const names = (list.result?.tools ?? []).map((tool) => tool.name);
    check(
      "mcp.cliCommand",
      init.result?.serverInfo?.name === "wardrobed" && TOOL_NAMES.every((name) => names.includes(name)) && cliClient.badLines.length === 0,
      names.length ? `${names.length} tools` : "no tools",
    );
  } catch (error) {
    check("mcp.cliCommand", false, error?.message ?? String(error));
  } finally {
    await cliClient.close();
  }
}

const passed = results.filter((r) => r.ok).length;
const failed = results.length - passed;
console.log(`\n${passed}/${results.length} checks passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
