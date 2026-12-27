#!/usr/bin/env node
// Wardrobed MCP server — read-only tools over stdio for the deterministic
// demo outfit engine. Run directly (`node mcp/server.mjs`) or via `wardrobed mcp`.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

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
    throw new Error("Could not build dist-engine/wardrobed-engine.mjs. Run `npm run build:engine`.");
  }
}

export const SERVER_INSTRUCTIONS = `Wardrobed is a deterministic, rule-based outfit engine for the 18-piece public demo wardrobe (no AI, no network, no paid APIs). Same inputs always give the same output.

Concepts:
- slot: "home" (casual pool), "dress" (dress-code slot: At school with the School uniform pack, Smart casual with the Smart casual pack, or no dress picks when both are off), "out" (weekend casual pool).
- dayType: "formal" (Mon/Tue with the School uniform pack: white shirt + formal trousers + tie), "smart" (Wed-Fri with the School uniform pack: smart trousers + collared shirt or jumper), "weekend" (home/out).
- weather: "cold" | "mild" | "warm" — drives warmth and layer choice.
- packs: constraint packs from src/lib/packs.ts — "uniform" (School uniform), "smart" (Smart casual), "casual" (Casual). All three are enabled by default (same as the app); pass packs: ["smart"] to choose a subset or packs: [] for none.
- Item ids are strings like "04", "15", "18", "16".

Five-check scorecard: every outfit is scored 1-5 on colour, style, weather, freshness and layers (total out of 25; pass when every check is 4 or above). The overall outfit score is 0-99.

All tools are read-only. Responses are compact JSON by default; pass detail="full" when you need raw ids, palette, labelled check rows or full item metadata. Use wardrobed_suggest_outfits for "what should I wear", wardrobed_score_outfit or wardrobed_explain_outfit for "does this work / why", wardrobed_plan_week for a multi-day plan, and wardrobed_list_items to look up item ids.`;

const SLOT_VALUES = ["home", "dress", "out"];
const DAY_TYPE_VALUES = ["formal", "smart", "weekend"];
const WEATHER_VALUES = ["cold", "mild", "warm"];
const CATEGORY_VALUES = ["top", "bottom", "layer", "accessory"];
const INNER_VALUES = ["thermal", "vest"];
const DETAIL_VALUES = ["summary", "full"];
const PACK_VALUES = ["uniform", "smart", "casual"];

const laundrySchema = z
  .union([z.array(z.string()), z.string()])
  .optional()
  .describe("Item ids currently in laundry (excluded from suggestions, flagged in scoring). Array or comma-separated string.");
const detailSchema = z
  .enum(DETAIL_VALUES)
  .optional()
  .describe('"summary" (default) returns compact fields; "full" adds raw ids, palette, labelled check rows and full item metadata.');
const packsSchema = z
  .array(z.enum(PACK_VALUES))
  .optional()
  .describe(
    'Constraint packs to enable: "uniform" (School uniform), "smart" (Smart casual), "casual" (Casual). Defaults to all three (same as the app); pass [] for none.',
  );

const outfitInputShape = {
  top: z.string().describe('Top item id, e.g. "04".'),
  bottom: z.string().describe('Bottom item id, e.g. "15".'),
  layers: z.array(z.string()).optional().describe('Layer item ids inner-to-outer, max 2, e.g. ["18"] or ["06", "08"].'),
  accessory: z.string().optional().describe('Accessory (tie) item id, e.g. "16" or "17".'),
  inner: z.enum(INNER_VALUES).optional().describe('Hidden inner layer worn under the top: "thermal" or "vest".'),
  slot: z.enum(SLOT_VALUES).describe("Outfit slot: home, dress or out."),
  dayType: z.enum(DAY_TYPE_VALUES).describe("Day type: formal, smart or weekend."),
  weather: z.enum(WEATHER_VALUES).describe("Weather mode: cold, mild or warm."),
  laundry: laundrySchema,
  packs: packsSchema,
  detail: detailSchema,
};

export async function createWardrobedServer() {
  ensureEngine();
  const core = await import("../lib/core.mjs");
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

  const server = new McpServer(
    { name: "wardrobed", version: pkg.version },
    { instructions: SERVER_INSTRUCTIONS },
  );

  const ok = (payload) => ({ content: [{ type: "text", text: JSON.stringify(payload) }] });
  const fail = (error) => ({
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify({
          error: error?.message ?? String(error),
          ...(error?.details?.length ? { details: error.details } : {}),
        }),
      },
    ],
  });
  const run = (operation) => async (args) => {
    try {
      return ok(operation(args ?? {}));
    } catch (error) {
      if (error?.name === "WardrobedError") return fail(error);
      console.error("wardrobed-mcp: tool error —", error?.stack ?? error);
      return fail(error);
    }
  };

  server.registerTool(
    "wardrobed_list_items",
    {
      title: "List wardrobe items",
      description:
        'List the 18-piece Wardrobed demo wardrobe (read-only). Summary returns id, name, shortName, category, subcategory, colour, warmth, contexts, uniform-safe roles, smartCasual and formality. Filter by category; pass clean=true with laundry ids to hide items in the wash. detail="full" adds note, tags, fit, fabric, pattern, style, neckline, quantity, useType and condition.',
      inputSchema: {
        category: z.enum(CATEGORY_VALUES).optional().describe("Filter by category: top, bottom, layer or accessory."),
        clean: z.boolean().optional().describe("When true, exclude items listed in laundry (default false)."),
        laundry: laundrySchema,
        detail: detailSchema,
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    run((args) => core.listItems(args)),
  );

  server.registerTool(
    "wardrobed_suggest_outfits",
    {
      title: "Suggest outfits",
      description:
        'Rank the best outfits for a slot, day type and weather with the deterministic engine. Each outfit has rank, id, title, score (0-99), total (/25), pass, checks {colour, style, weather, freshness, layers} (each 1-5), pieces [{id, name, role}] and plain-English reasons. packs selects the active constraint packs (default all three: uniform, smart, casual). detail="full" adds slot, dayType, weather, raw ids, palette, labelled checkRows and styling.',
      inputSchema: {
        slot: z.enum(SLOT_VALUES).describe("Outfit slot: home (casual pool), dress (dress-code slot) or out (weekend casual)."),
        dayType: z.enum(DAY_TYPE_VALUES).describe("Day type: formal (Mon/Tue with School uniform), smart (Wed-Fri with School uniform) or weekend (home/out)."),
        weather: z.enum(WEATHER_VALUES).describe("Weather mode: cold, mild or warm."),
        limit: z.number().int().min(1).max(24).optional().describe("Number of outfits to return (default 3, max 24)."),
        laundry: laundrySchema,
        packs: packsSchema,
        detail: detailSchema,
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    run((args) => core.suggestOutfits(args)),
  );

  server.registerTool(
    "wardrobed_score_outfit",
    {
      title: "Score an outfit",
      description:
        'Score a manually picked outfit with buildCustomOutfit. Returns valid, score (0-99), total (/25), pass, checks {colour, style, weather, freshness, layers}, pieces, reasons, warnings (style/dress-code mismatches) and errors (missing/invalid pieces, duplicates, laundry, layer-sanity violations). Unknown item ids come back in errors with valid=false. packs selects the active constraint packs (default all three: uniform, smart, casual).',
      inputSchema: outfitInputShape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    run((args) => core.scoreOutfitSelection(args)),
  );

  server.registerTool(
    "wardrobed_plan_week",
    {
      title: "Plan the week",
      description:
        'Plan upcoming days as home + dress (weekdays) or home + out (weekends) looks, rotating pieces to avoid repeats. 7 days = 14 slots. With no dress pack enabled (packs without "uniform" and "smart") every day is a weekend day. Each day lists date, dayKey, dayType and slots [{slot, missing, outfit}] where outfit has title, score, total, pass, checks and pieces. Defaults: weather "cold", days 7, start today (Europe/London), all packs enabled.',
      inputSchema: {
        weather: z.enum(WEATHER_VALUES).optional().describe('Weather mode for every day (default "cold").'),
        days: z.number().int().min(1).max(7).optional().describe("Number of days from start (default 7; 7 days = 14 slots)."),
        start: z.string().optional().describe("First day as YYYY-MM-DD (default today, Europe/London)."),
        laundry: laundrySchema,
        packs: packsSchema,
        detail: detailSchema,
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    run((args) => core.planWeekRange(args)),
  );

  server.registerTool(
    "wardrobed_explain_outfit",
    {
      title: "Explain an outfit",
      description:
        'Explain a manually picked outfit in plain English: the five-check breakdown (key, label, score 1-5, verdict pass/below-bar, what the check measures, and why it scored that way), the engine reasons, plus warnings and errors. Same inputs as wardrobed_score_outfit, including packs.',
      inputSchema: outfitInputShape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    run((args) => core.explainOutfit(args)),
  );

  return server;
}

export async function startMcpServer() {
  const server = await createWardrobedServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

const isMain =
  Boolean(process.argv[1]) && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  startMcpServer().catch((error) => {
    console.error("wardrobed-mcp: failed to start —", error?.stack ?? error);
    process.exit(1);
  });
}
