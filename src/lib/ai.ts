import type { AiSettings, Category, ColorFamily, Fabric, Fit, Formality, Neckline, Pattern, StyleTag, Subcategory } from "../types";
import { providerMeta } from "./settings";

/**
 * Optional BYOK AI helpers.
 *
 * Nothing here runs unless the user has saved an API key in Settings → AI.
 * The key lives in localStorage only and requests go directly from the
 * browser to the provider the user picked — never to Wardrobed's servers.
 */

export type AiTextPart = { type: "text"; text: string };
export type AiImagePart = { type: "image_url"; image_url: { url: string } };
export type AiContent = string | Array<AiTextPart | AiImagePart>;
export type AiMessage = { role: "system" | "user" | "assistant"; content: AiContent };

export class AiError extends Error {}

function baseUrlFor(settings: AiSettings): string {
  const meta = providerMeta(settings.provider);
  const raw = (settings.baseUrl || meta.defaultBaseUrl || "").trim().replace(/\/+$/, "");
  if (!raw) throw new AiError("Add a base URL for the custom provider in Settings → AI.");
  return raw;
}

function splitDataUrl(dataUrl: string): { mediaType: string; data: string } {
  const match = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
  if (!match) throw new AiError("That image could not be read.");
  return { mediaType: match[1], data: match[2] };
}

function extractOpenAiText(payload: unknown): string {
  const data = payload as { choices?: Array<{ message?: { content?: unknown } }> };
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === "object" && "text" in part ? String((part as { text: unknown }).text) : ""))
      .join("");
  }
  return "";
}

function extractAnthropicText(payload: unknown): string {
  const data = payload as { content?: Array<{ type?: string; text?: string }> };
  if (!Array.isArray(data?.content)) return "";
  return data.content
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("");
}

export async function aiChat(
  settings: AiSettings,
  messages: AiMessage[],
  opts: { maxTokens?: number; temperature?: number; signal?: AbortSignal } = {},
): Promise<string> {
  const key = settings.apiKey.trim();
  if (!key) throw new AiError("Add an API key in Settings → AI first.");
  const model = settings.model.trim() || providerMeta(settings.provider).defaultModel;
  if (!model) throw new AiError("Add a model name in Settings → AI.");
  const base = baseUrlFor(settings);
  const maxTokens = opts.maxTokens ?? 500;
  const temperature = opts.temperature ?? 0.4;

  if (settings.provider === "anthropic") {
    const system = messages
      .filter((m) => m.role === "system")
      .map((m) => (typeof m.content === "string" ? m.content : m.content.map((p) => ("text" in p ? p.text : "")).join("\n")))
      .join("\n");
    const converted = messages
      .filter((m) => m.role !== "system")
      .map((m) => {
        if (typeof m.content === "string") return { role: m.role, content: m.content };
        const parts = m.content.map((part) => {
          if (part.type === "text") return { type: "text", text: part.text };
          const { mediaType, data } = splitDataUrl(part.image_url.url);
          return { type: "image", source: { type: "base64", media_type: mediaType, data } };
        });
        return { role: m.role, content: parts };
      });
    const res = await fetch(`${base}/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({ model, max_tokens: maxTokens, temperature, system: system || undefined, messages: converted }),
      signal: opts.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new AiError(`Anthropic returned ${res.status}${detail ? `: ${detail.slice(0, 180)}` : ""}`);
    }
    const payload = await res.json();
    return extractAnthropicText(payload).trim();
  }

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
    signal: opts.signal,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new AiError(`${providerMeta(settings.provider).label} returned ${res.status}${detail ? `: ${detail.slice(0, 180)}` : ""}`);
  }
  const payload = await res.json();
  return extractOpenAiText(payload).trim();
}

/* ------------------------------------------------------------------ */
/* Auto-tagging                                                        */
/* ------------------------------------------------------------------ */

export type AiTagResult = {
  name?: string;
  category?: Category;
  subcategory?: Subcategory;
  color?: ColorFamily;
  formality?: Formality;
  fit?: Fit;
  fabric?: Fabric;
  style?: StyleTag;
  neckline?: Neckline;
  warmth?: 1 | 2 | 3 | 4 | 5;
  pattern?: Pattern;
  note?: string;
};

const CATEGORIES: Category[] = ["top", "bottom", "layer", "accessory"];
const SUBCATEGORIES: Subcategory[] = [
  "shirt",
  "polo",
  "jumper",
  "sweatshirt",
  "tshirt",
  "longsleeve",
  "trousers",
  "jeans",
  "joggers",
  "shorts",
  "jacket",
  "hoodie",
  "puffer",
  "trackjacket",
  "tie",
];
const COLORS: ColorFamily[] = [
  "black",
  "navy",
  "white",
  "grey",
  "brown",
  "beige",
  "blue",
  "teal",
  "sage",
  "rust",
  "burgundy",
  "red",
  "orange",
  "multi",
];
const FORMALITIES: Formality[] = ["formal", "smart", "casual"];
const FITS: Fit[] = ["tailored", "straight", "relaxed", "wide", "baggy", "boxy", "regular"];
const FABRICS: Fabric[] = [
  "poplin",
  "oxford",
  "knit",
  "rib-knit",
  "waffle-knit",
  "fleece",
  "jersey",
  "twill",
  "denim",
  "chino",
  "nylon",
  "terry",
  "poly",
];
const STYLES: StyleTag[] = [
  "classic",
  "minimal",
  "smart",
  "preppy",
  "heritage",
  "street",
  "sport",
  "lounge",
  "graphic",
  "utility",
  "statement",
];
const NECKLINES: Neckline[] = ["collar", "polo", "crew", "quarter-zip", "henley", "hood", "stand-collar", "none"];
const PATTERNS: Pattern[] = ["plain", "check", "stripe", "graphic", "texture", "colourblock", "camo", "speckle", "watercolour"];

function pick<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function aiAutoTag(settings: AiSettings, imageDataUrl: string, hint = ""): Promise<AiTagResult> {
  const system =
    "You tag single wardrobe garments from a photo or flat-lay. Reply with ONLY a JSON object, no prose. " +
    "Keys: name (short human name), category, subcategory, color, formality, fit, fabric, style, neckline, warmth (1-5), pattern, note (one short sentence). " +
    `category one of ${CATEGORIES.join("|")}; subcategory one of ${SUBCATEGORIES.join("|")}; color one of ${COLORS.join("|")}; ` +
    `formality one of ${FORMALITIES.join("|")}; fit one of ${FITS.join("|")}; fabric one of ${FABRICS.join("|")}; ` +
    `style one of ${STYLES.join("|")}; neckline one of ${NECKLINES.join("|")}; pattern one of ${PATTERNS.join("|")}.`;
  const text = hint.trim()
    ? `Tag this garment. Extra context from the user: ${hint.trim()}`
    : "Tag this garment.";
  const reply = await aiChat(settings, [
    { role: "system", content: system },
    {
      role: "user",
      content: [
        { type: "text", text },
        { type: "image_url", image_url: { url: imageDataUrl } },
      ],
    },
  ]);
  const obj = parseJsonObject(reply);
  if (!obj) throw new AiError("The model didn't return readable tags — try again or fill the fields in by hand.");
  const result: AiTagResult = {};
  if (typeof obj.name === "string" && obj.name.trim()) result.name = obj.name.trim().slice(0, 60);
  result.category = pick(obj.category, CATEGORIES);
  result.subcategory = pick(obj.subcategory, SUBCATEGORIES);
  result.color = pick(obj.color, COLORS);
  result.formality = pick(obj.formality, FORMALITIES);
  result.fit = pick(obj.fit, FITS);
  result.fabric = pick(obj.fabric, FABRICS);
  result.style = pick(obj.style, STYLES);
  result.neckline = pick(obj.neckline, NECKLINES);
  result.pattern = pick(obj.pattern, PATTERNS);
  if (typeof obj.warmth === "number" && Number.isFinite(obj.warmth)) {
    result.warmth = Math.max(1, Math.min(5, Math.round(obj.warmth))) as 1 | 2 | 3 | 4 | 5;
  }
  if (typeof obj.note === "string" && obj.note.trim()) result.note = obj.note.trim().slice(0, 200);
  return result;
}

/* ------------------------------------------------------------------ */
/* Outfit captions                                                     */
/* ------------------------------------------------------------------ */

export async function aiCaption(settings: AiSettings, outfitText: string): Promise<string> {
  const reply = await aiChat(
    settings,
    [
      {
        role: "system",
        content:
          "You are a concise wardrobe stylist. Write one or two short sentences (max 32 words) on why the outfit works: colour, fit and occasion. No emojis, no lists, no preamble.",
      },
      { role: "user", content: `Outfit: ${outfitText}` },
    ],
    { maxTokens: 120, temperature: 0.5 },
  );
  const clean = reply.replace(/^["'“”]+|["'“”]+$/g, "").trim();
  if (!clean) throw new AiError("The model returned an empty caption.");
  return clean;
}
