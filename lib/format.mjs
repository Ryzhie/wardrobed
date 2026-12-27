// Human-readable renderers for the Wardrobed CLI. Machine output (--json) is
// produced by lib/core.mjs directly; nothing here is used by the MCP server or
// the HTTP API.
import * as engine from "../dist-engine/wardrobed-engine.mjs";
import { CHECK_KEYS, CHECK_LABELS, SLOTS, DAY_TYPES, WEATHERS, CATEGORIES, INNERS, PACK_IDS } from "./core.mjs";

const CHECK_SHORT = { colour: "C", style: "S", weather: "W", freshness: "F", layers: "L" };

function pad(value, width) {
  return String(value).padEnd(width);
}

function table(headers, rows) {
  const widths = headers.map((header, index) =>
    Math.max(String(header).length, ...rows.map((row) => String(row[index] ?? "").length)),
  );
  const line = (cells) => cells.map((cell, index) => pad(cell ?? "", widths[index])).join("  ").trimEnd();
  return [line(headers), ...rows.map(line)].join("\n");
}

function wrap(text, width = 96, indent = "   ", hanging = indent) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    if (!current) current = word;
    else if ((current + " " + word).length <= width - indent.length) current += " " + word;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.map((line, index) => (index === 0 ? indent : hanging) + line).join("\n");
}

function bullet(text, width = 96, indent = "   ") {
  return wrap(`- ${text}`, width, indent, `${indent}  `);
}

function checksLine(checks) {
  return CHECK_KEYS.map((key) => `${CHECK_LABELS[key]} ${checks?.[key] ?? "?"}`).join(" · ");
}

function checksShort(checks) {
  return CHECK_KEYS.map((key) => `${CHECK_SHORT[key]}${checks?.[key] ?? "?"}`).join(" ");
}

function scoreLine(outfit) {
  const verdict = outfit.pass ? "Pass" : "Below bar";
  return `Score ${outfit.score}/99 · Scorecard ${outfit.total}/25 · ${verdict}`;
}

function piecesLine(pieces) {
  return pieces.map((piece) => `${piece.id} ${piece.name} (${piece.role})`).join(" · ");
}

function packsLabel(packs) {
  return packs?.length ? packs.join(", ") : "none";
}

const PACK_OPTIONS = `  --packs <id,id>         Constraint packs to enable (${PACK_IDS.join(", ")})
  --no-packs              Disable every constraint pack (same as --packs none)`;

export function formatHelp(topic) {
  const commands = {
    items: `wardrobed items [options]

List the demo wardrobe (18 distinct pieces, 18 physical).

Options:
  --category top|bottom|layer|accessory   Filter by category
  --clean                                 Exclude items in laundry (use with --laundry)
  --laundry <id,id>                       Item ids currently in laundry
  --detail summary|full                   summary (default) or full item metadata
  --json                                  Machine-readable JSON

Examples:
  wardrobed items
  wardrobed items --category layer --json
  wardrobed items --clean --laundry 12,04`,
    suggest: `wardrobed suggest --slot <slot> --day-type <dayType> --weather <weather> [options]

Top outfits from the deterministic engine, with score, five-check scorecard,
pieces and plain-English reasons.

Required:
  --slot home|dress|out
  --day-type formal|smart|weekend
  --weather cold|mild|warm

Options:
  --limit <1-24>          Number of outfits (default 3)
  --laundry <id,id>       Item ids currently in laundry
${PACK_OPTIONS}
  --detail summary|full   summary (default) or full outfit fields
  --json                  Machine-readable JSON

Examples:
  wardrobed suggest --slot dress --day-type formal --weather cold
  wardrobed suggest --slot home --day-type weekend --weather mild --limit 5 --json
  wardrobed suggest --slot dress --day-type formal --weather cold --packs smart`,
    score: `wardrobed score --top <id> --bottom <id> [options]

Score a manually picked outfit with buildCustomOutfit: score, five-check
scorecard, pieces, reasons, warnings and errors.

Required:
  --top <id>              Top item id
  --bottom <id>           Bottom item id
  --slot home|dress|out
  --day-type formal|smart|weekend
  --weather cold|mild|warm

Options:
  --layer <id>            Layer item id (repeatable, or comma-separated; max 2)
  --accessory <id>        Accessory (tie) item id
  --inner thermal|vest    Hidden inner layer
  --laundry <id,id>       Item ids currently in laundry
${PACK_OPTIONS}
  --detail summary|full   summary (default) or full outfit fields
  --json                  Machine-readable JSON

Examples:
  wardrobed score --top 04 --bottom 15 --layer 18 --accessory 16 \\
    --slot dress --day-type formal --weather cold
  wardrobed score --top 04 --bottom 15 --inner vest \\
    --slot dress --day-type smart --weather cold --json`,
    explain: `wardrobed explain --top <id> --bottom <id> [options]

Plain-English reasons plus the five-check breakdown (what each check measures
and why it scored what it did). Same flags as score.

Examples:
  wardrobed explain --top 04 --bottom 15 --layer 18 --accessory 16 \\
    --slot dress --day-type formal --weather cold`,
    plan: `wardrobed plan [options]

Plan the next days as home + dress (weekdays) or home + out (weekends) looks.
7 days = 14 slots. With no dress pack enabled every day is a weekend day.

Options:
  --weather cold|mild|warm   Weather mode for every day (default cold)
  --days <1-7>               Number of days from --start (default 7)
  --start <YYYY-MM-DD>       First day (default today, Europe/London)
  --laundry <id,id>          Item ids currently in laundry
${PACK_OPTIONS}
  --detail summary|full      summary (default) or full outfit fields
  --json                     Machine-readable JSON

Examples:
  wardrobed plan --weather cold --days 7
  wardrobed plan --weather mild --days 3 --start 2026-12-28 --json
  wardrobed plan --weather cold --packs smart`,
    mcp: `wardrobed mcp

Start the Wardrobed MCP server over stdio (same as \`node mcp/server.mjs\`).
Tools: wardrobed_list_items, wardrobed_suggest_outfits, wardrobed_score_outfit,
wardrobed_plan_week, wardrobed_explain_outfit.`,
    help: `wardrobed help [command]

Show general help or help for one command.`,
  };
  if (topic) {
    if (!commands[topic]) return `Unknown help topic "${topic}". Run \`wardrobed help\` for the command list.`;
    return `Wardrobed — ${topic}\n\n${commands[topic]}\n`;
  }
  return `Wardrobed — deterministic outfit engine CLI (public demo wardrobe)

Usage:
  wardrobed <command> [options] [--json]
  wardrobed help [command]
  wardrobed --version

Commands:
  items     List the 18-piece demo wardrobe (id, name, category, colour, warmth, contexts)
  suggest   Top outfits for a slot, day type and weather
  score     Score a manually picked outfit (buildCustomOutfit)
  explain   Plain-English reasons + five-check breakdown for an outfit
  plan      Plan the next days (7 days = 14 slots)
  mcp       Start the MCP server over stdio
  help      Show this help

Global options:
  --json       Machine-readable JSON on stdout
  --version    Print the version
  -h, --help   Show help

Enums:
  slot      ${SLOTS.join(" | ")}
  day-type  ${DAY_TYPES.join(" | ")}
  weather   ${WEATHERS.join(" | ")}
  category  ${CATEGORIES.join(" | ")}
  inner     ${INNERS.join(" | ")}
  packs     ${PACK_IDS.join(" | ")} (default: all enabled; --no-packs for none)

Run \`wardrobed help <command>\` for command details.
`;
}

export function formatItems(result, { detail = "summary" } = {}) {
  const lines = [];
  const filterBits = [];
  if (result.filters.category) filterBits.push(`category ${result.filters.category}`);
  if (result.filters.clean) filterBits.push(`clean${result.filters.laundry.length ? ` (laundry: ${result.filters.laundry.join(", ")})` : ""}`);
  const suffix = filterBits.length ? ` · ${filterBits.join(" · ")}` : "";
  lines.push(`Wardrobed wardrobe — ${result.count} of ${result.total} items (${result.physicalPieces} physical pieces)${suffix}`);
  lines.push("");
  if (detail === "full") {
    for (const item of result.items) {
      lines.push(`${item.id} — ${item.name} (${item.category} · ${item.subcategory})`);
      lines.push(`  colour: ${item.colorLabel} (${item.colorHex ?? item.color}) · pattern: ${item.pattern} · warmth: ${item.warmth}`);
      lines.push(`  formality: ${item.formality} · uniform: ${(item.uniform ?? []).join(", ") || "none"} · smart-casual: ${item.smartCasual ? "yes" : "no"} · contexts: ${(item.contexts ?? []).join(", ")}`);
      lines.push(`  fit: ${item.fit} · fabric: ${item.fabric} · style: ${(item.style ?? []).join(", ")} · neckline: ${item.neckline}`);
      lines.push(`  quantity: ${item.quantity ?? 1} · use: ${item.useType ?? "everyday"} · condition: ${item.condition ?? "good"}`);
      if (item.note) lines.push(`  note: ${item.note}`);
      if (item.tags?.length) lines.push(`  tags: ${item.tags.join(", ")}`);
      lines.push("");
    }
    return lines.join("\n").trimEnd() + "\n";
  }
  const rows = result.items.map((item) => [
    item.id,
    item.shortName || item.name,
    item.category,
    item.colorLabel,
    item.warmth,
    (item.contexts ?? []).join(", "),
  ]);
  lines.push(table(["ID", "NAME", "CATEGORY", "COLOUR", "WARMTH", "CONTEXTS"], rows));
  return lines.join("\n") + "\n";
}

export function formatSuggest(result) {
  const { query, outfits } = result;
  const lines = [];
  lines.push(`Wardrobed suggest — ${query.slot} · ${query.dayType} · ${query.weather} · packs: ${packsLabel(query.packs)} (${outfits.length} ${outfits.length === 1 ? "look" : "looks"})`);
  if (outfits.length === 0) {
    lines.push("");
    lines.push("No clean outfit matches this slot, day type, weather and active packs. Check laundry, packs or add pieces.");
    return lines.join("\n") + "\n";
  }
  for (const outfit of outfits) {
    lines.push("");
    lines.push(`${outfit.rank}. ${outfit.title}`);
    lines.push(`   ${scoreLine(outfit)}`);
    lines.push(`   Checks: ${checksLine(outfit.checks)}`);
    lines.push(`   Pieces: ${piecesLine(outfit.pieces)}`);
    if (outfit.reasons.length) {
      lines.push("   Why:");
      for (const reason of outfit.reasons) lines.push(bullet(reason, 96, "   "));
    }
  }
  return lines.join("\n") + "\n";
}

export function formatScore(result) {
  const { query } = result;
  const lines = [];
  lines.push(`Wardrobed score — ${query.slot} · ${query.dayType} · ${query.weather} · packs: ${packsLabel(query.packs)}`);
  if (!result.outfit) {
    lines.push("");
    lines.push(`Invalid outfit — ${result.errors.length} ${result.errors.length === 1 ? "error" : "errors"}:`);
    for (const error of result.errors) lines.push(`  - ${error}`);
    if (result.warnings.length) {
      lines.push("Warnings:");
      for (const warning of result.warnings) lines.push(`  - ${warning}`);
    }
    return lines.join("\n") + "\n";
  }
  lines.push(`Outfit: ${result.outfit.title}`);
  lines.push(scoreLine(result));
  lines.push(`Checks: ${checksLine(result.checks)}`);
  lines.push(`Pieces: ${piecesLine(result.pieces)}`);
  if (result.outfit.inner) lines.push(`Inner layer: ${result.outfit.inner}`);
  lines.push(`Warnings: ${result.warnings.length ? "" : "none"}`);
  for (const warning of result.warnings) lines.push(`  - ${warning}`);
  lines.push(`Errors: ${result.errors.length ? "" : "none"}`);
  for (const error of result.errors) lines.push(`  - ${error}`);
  if (result.reasons.length) {
    lines.push("Why:");
    for (const reason of result.reasons) lines.push(bullet(reason, 96, "  "));
  }
  return lines.join("\n") + "\n";
}

export function formatExplain(result) {
  const { query } = result;
  const lines = [];
  lines.push(`Wardrobed explain — ${query.slot} · ${query.dayType} · ${query.weather} · packs: ${packsLabel(query.packs)}`);
  if (!result.outfit) {
    lines.push("");
    lines.push(`Invalid outfit — ${result.errors.length} ${result.errors.length === 1 ? "error" : "errors"}:`);
    for (const error of result.errors) lines.push(`  - ${error}`);
    return lines.join("\n") + "\n";
  }
  lines.push(`Outfit: ${result.outfit.title}`);
  lines.push(scoreLine(result));
  lines.push("");
  lines.push("Five-check breakdown:");
  result.checks.forEach((check, index) => {
    lines.push(`${index + 1}. ${check.label} — ${check.score}/5 (${check.verdict})`);
    lines.push(`   Measures: ${check.measures}`);
    lines.push(wrap(check.explanation, 96, "   "));
  });
  lines.push("");
  lines.push("Plain-English reasons:");
  for (const reason of result.reasons) lines.push(bullet(reason, 96, "  "));
  lines.push("");
  lines.push(`Warnings: ${result.warnings.length ? "" : "none"}`);
  for (const warning of result.warnings) lines.push(`  - ${warning}`);
  lines.push(`Errors: ${result.errors.length ? "" : "none"}`);
  for (const error of result.errors) lines.push(`  - ${error}`);
  return lines.join("\n") + "\n";
}

export function formatPlan(result) {
  const lines = [];
  const first = result.days[0];
  const last = result.days[result.days.length - 1];
  const range = first && last ? `${first.dateLabel} ${first.date.slice(0, 4)} → ${last.dateLabel} ${last.date.slice(0, 4)}` : "";
  lines.push(`Wardrobed plan — ${result.dayCount} ${result.dayCount === 1 ? "day" : "days"} (${range}) · ${result.weather} · packs: ${packsLabel(result.query.packs)} · ${result.plannedCount}/${result.slotCount} looks planned`);
  for (const day of result.days) {
    lines.push("");
    lines.push(`${day.dateLabel} ${day.date.slice(0, 4)} — ${day.dayType}`);
    for (const slot of day.slots) {
      if (!slot.outfit) {
        lines.push(`  ${pad(slot.slot, 7)} — no clean look available`);
        continue;
      }
      const outfit = slot.outfit;
      const verdict = outfit.pass ? "Pass" : "Below bar";
      lines.push(`  ${pad(slot.slot, 7)} [${outfit.score}] ${outfit.title}`);
      lines.push(`          ${checksShort(outfit.checks)} · ${outfit.total}/25 ${verdict}`);
    }
  }
  if (result.missing.length) {
    lines.push("");
    lines.push(`Missing slots: ${result.missing.map((entry) => `${entry.dayKey}/${entry.slot}`).join(", ")}`);
  }
  return lines.join("\n") + "\n";
}

export function formatEngineInfo(info) {
  const packs = (info.packs ?? []).map((pack) => `${pack.id} (${pack.name})`).join(", ");
  return [
    `Wardrobed engine — ${info.name} v${info.apiVersion}`,
    `Items: ${info.items} · deterministic: ${info.deterministic ? "yes" : "no"}`,
    `Slots: ${info.slots.join(", ")}`,
    `Day types: ${info.dayTypes.join(", ")}`,
    `Weather: ${info.weathers.join(", ")}`,
    `Checks: ${info.checks.join(", ")}`,
    `Packs: ${packs}`,
  ].join("\n") + "\n";
}

export { engine };
