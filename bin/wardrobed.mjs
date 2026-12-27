#!/usr/bin/env node
// Wardrobed CLI — deterministic outfit engine in the terminal.
// Usage: wardrobed <items|suggest|score|explain|plan|mcp|help> [options] [--json]
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const ENGINE_FILE = path.join(ROOT, "dist-engine", "wardrobed-engine.mjs");
const BUILD_SCRIPT = path.join(ROOT, "scripts", "build-engine.mjs");

function ensureEngine() {
  if (fs.existsSync(ENGINE_FILE)) return;
  const result = spawnSync(process.execPath, [BUILD_SCRIPT], {
    cwd: ROOT,
    stdio: ["ignore", "ignore", "inherit"],
  });
  if (result.status !== 0 || !fs.existsSync(ENGINE_FILE)) {
    console.error("wardrobed: could not build the engine bundle. Run `npm run build:engine`.");
    process.exit(1);
  }
}

const COMMANDS = ["items", "suggest", "score", "explain", "plan", "mcp", "help"];
const BOOLEAN_FLAGS = new Set(["json", "clean", "help", "version", "no-packs"]);
const REPEATABLE_FLAGS = new Set(["layer"]);
const VALUE_FLAGS = new Set([
  "category",
  "laundry",
  "detail",
  "slot",
  "day-type",
  "weather",
  "limit",
  "top",
  "bottom",
  "accessory",
  "inner",
  "days",
  "start",
  "packs",
]);
const FLAG_ALIASES = {
  dayType: "day-type",
  day_type: "day-type",
  noPacks: "no-packs",
  h: "help",
  v: "version",
};
const PACK_FLAGS = ["packs", "no-packs"];
const ALLOWED_FLAGS = {
  items: new Set(["category", "clean", "laundry", "detail", "json", "help"]),
  suggest: new Set(["slot", "day-type", "weather", "limit", "laundry", "detail", ...PACK_FLAGS, "json", "help"]),
  score: new Set(["top", "bottom", "layer", "accessory", "inner", "slot", "day-type", "weather", "laundry", "detail", ...PACK_FLAGS, "json", "help"]),
  explain: new Set(["top", "bottom", "layer", "accessory", "inner", "slot", "day-type", "weather", "laundry", "detail", ...PACK_FLAGS, "json", "help"]),
  plan: new Set(["weather", "days", "start", "laundry", "detail", ...PACK_FLAGS, "json", "help"]),
  mcp: new Set(["help"]),
  help: new Set(["json"]),
};

class CliError extends Error {
  constructor(message, exitCode = 2) {
    super(message);
    this.name = "CliError";
    this.exitCode = exitCode;
  }
}

function parseArgs(command, argv) {
  const allowed = ALLOWED_FLAGS[command];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("-")) {
      throw new CliError(`Unexpected argument "${token}" for \`wardrobed ${command}\`.`);
    }
    if (token === "-h") {
      flags.help = true;
      continue;
    }
    if (token === "-v") {
      flags.version = true;
      continue;
    }
    if (!token.startsWith("--")) {
      throw new CliError(`Unknown option "${token}" for \`wardrobed ${command}\`.`);
    }
    const eq = token.indexOf("=");
    const rawName = eq === -1 ? token.slice(2) : token.slice(2, eq);
    const name = FLAG_ALIASES[rawName] ?? rawName;
    if (!allowed.has(name)) {
      throw new CliError(`Unknown option "--${rawName}" for \`wardrobed ${command}\`. Run \`wardrobed help ${command}\`.`);
    }
    if (BOOLEAN_FLAGS.has(name)) {
      if (eq !== -1) flags[name] = token.slice(eq + 1);
      else flags[name] = true;
      continue;
    }
    let value;
    if (eq !== -1) {
      value = token.slice(eq + 1);
    } else {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new CliError(`Option "--${rawName}" needs a value.`);
      }
      value = next;
      i += 1;
    }
    if (REPEATABLE_FLAGS.has(name)) {
      if (!Array.isArray(flags[name])) flags[name] = [];
      flags[name].push(value);
    } else if (VALUE_FLAGS.has(name)) {
      flags[name] = value;
    }
  }
  return flags;
}

function packsFromFlags(flags) {
  const noPacks = flags["no-packs"] === true || (typeof flags["no-packs"] === "string" && flags["no-packs"] !== "false" && flags["no-packs"] !== "0");
  if (noPacks && flags.packs !== undefined) {
    throw new CliError("Use either --packs or --no-packs, not both.");
  }
  if (noPacks) return [];
  return flags.packs;
}

function printJson(payload) {
  process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0) {
    ensureEngine();
    const { formatHelp } = await import("../lib/format.mjs");
    process.stdout.write(formatHelp());
    return 0;
  }

  const first = argv[0];
  if (first === "--version" || first === "-v" || first === "version") {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    process.stdout.write(`${pkg.version}\n`);
    return 0;
  }
  if (first === "--help" || first === "-h") {
    ensureEngine();
    const { formatHelp } = await import("../lib/format.mjs");
    process.stdout.write(formatHelp(argv[1]));
    return 0;
  }
  if (!COMMANDS.includes(first)) {
    throw new CliError(`Unknown command "${first}". Run \`wardrobed help\` for the command list.`);
  }

  const command = first;

  if (command === "help") {
    ensureEngine();
    const { formatHelp } = await import("../lib/format.mjs");
    const topic = argv[1] && !argv[1].startsWith("-") ? argv[1] : undefined;
    if (topic && !COMMANDS.includes(topic)) {
      throw new CliError(`Unknown help topic "${topic}". Run \`wardrobed help\` for the command list.`);
    }
    process.stdout.write(formatHelp(topic));
    return 0;
  }

  const flags = parseArgs(command, argv.slice(1));
  const json = flags.json === true || (typeof flags.json === "string" && flags.json !== "false" && flags.json !== "0");

  if (flags.help) {
    ensureEngine();
    const { formatHelp } = await import("../lib/format.mjs");
    process.stdout.write(formatHelp(command));
    return 0;
  }

  ensureEngine();

  if (command === "mcp") {
    const { startMcpServer } = await import("../mcp/server.mjs");
    await startMcpServer();
    return null;
  }

  const core = await import("../lib/core.mjs");
  const format = await import("../lib/format.mjs");

  try {
    if (command === "items") {
      const result = core.listItems({
        category: flags.category,
        clean: flags.clean,
        laundry: flags.laundry,
        detail: flags.detail,
      });
      if (json) printJson(result);
      else process.stdout.write(format.formatItems(result, { detail: flags.detail ?? "summary" }));
      return 0;
    }

    const packs = packsFromFlags(flags);

    if (command === "suggest") {
      const result = core.suggestOutfits({
        slot: flags.slot,
        dayType: flags["day-type"],
        weather: flags.weather,
        limit: flags.limit,
        laundry: flags.laundry,
        packs,
        detail: flags.detail,
      });
      if (json) printJson(result);
      else process.stdout.write(format.formatSuggest(result));
      return 0;
    }

    if (command === "score" || command === "explain") {
      const options = {
        top: flags.top,
        bottom: flags.bottom,
        layers: flags.layer,
        accessory: flags.accessory,
        inner: flags.inner,
        slot: flags.slot,
        dayType: flags["day-type"],
        weather: flags.weather,
        laundry: flags.laundry,
        packs,
        detail: flags.detail,
      };
      if (command === "score") {
        const result = core.scoreOutfitSelection(options);
        if (json) printJson(result);
        else process.stdout.write(format.formatScore(result));
      } else {
        const result = core.explainOutfit(options);
        if (json) printJson(result);
        else process.stdout.write(format.formatExplain(result));
      }
      return 0;
    }

    if (command === "plan") {
      const result = core.planWeekRange({
        weather: flags.weather,
        days: flags.days,
        start: flags.start,
        laundry: flags.laundry,
        packs,
        detail: flags.detail,
      });
      if (json) printJson(result);
      else process.stdout.write(format.formatPlan(result));
      return 0;
    }
  } catch (error) {
    if (error && error.name === "WardrobedError") {
      if (json) printJson({ error: error.message, code: error.code, details: error.details });
      console.error(`wardrobed: ${error.message}`);
      return 2;
    }
    throw error;
  }
  return 0;
}

main()
  .then((code) => {
    if (typeof code === "number") process.exitCode = code;
  })
  .catch((error) => {
    if (error instanceof CliError) {
      const wantsJson = process.argv.includes("--json");
      if (wantsJson) printJson({ error: error.message, code: "USAGE" });
      console.error(`wardrobed: ${error.message}`);
      process.exitCode = error.exitCode;
      return;
    }
    console.error(error?.stack ?? String(error));
    process.exitCode = 1;
  });
