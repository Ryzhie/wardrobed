import type { AiProvider, AiSettings } from "../types";

const AI_STORAGE_KEY = "wardrobed-ai-v1";

export type AiProviderMeta = {
  id: AiProvider;
  label: string;
  defaultModel: string;
  defaultBaseUrl: string;
  keyHint: string;
  note: string;
};

export const AI_PROVIDERS: AiProviderMeta[] = [
  {
    id: "openai",
    label: "OpenAI",
    defaultModel: "gpt-4o-mini",
    defaultBaseUrl: "https://api.openai.com/v1",
    keyHint: "sk-…",
    note: "Requests go straight from your browser to api.openai.com.",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    defaultModel: "openai/gpt-4o-mini",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    keyHint: "sk-or-…",
    note: "Requests go straight from your browser to openrouter.ai.",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    defaultModel: "claude-3-5-haiku-latest",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    keyHint: "sk-ant-…",
    note: "Requests go straight from your browser to api.anthropic.com.",
  },
  {
    id: "custom",
    label: "Custom (OpenAI-compatible)",
    defaultModel: "",
    defaultBaseUrl: "",
    keyHint: "your key",
    note: "Any OpenAI-compatible /chat/completions endpoint you control.",
  },
];

export function providerMeta(provider: AiProvider): AiProviderMeta {
  return AI_PROVIDERS.find((p) => p.id === provider) ?? AI_PROVIDERS[0];
}

export function defaultAiSettings(): AiSettings {
  const meta = AI_PROVIDERS[0];
  return { provider: meta.id, apiKey: "", model: meta.defaultModel, baseUrl: meta.defaultBaseUrl };
}

export function normalizeAiSettings(value: unknown): AiSettings {
  const fallback = defaultAiSettings();
  if (!value || typeof value !== "object") return fallback;
  const raw = value as Partial<AiSettings>;
  const provider: AiProvider =
    raw.provider === "openai" || raw.provider === "openrouter" || raw.provider === "anthropic" || raw.provider === "custom"
      ? raw.provider
      : fallback.provider;
  const meta = providerMeta(provider);
  return {
    provider,
    apiKey: typeof raw.apiKey === "string" ? raw.apiKey : "",
    model: typeof raw.model === "string" && raw.model.trim() ? raw.model.trim() : meta.defaultModel,
    baseUrl: typeof raw.baseUrl === "string" && raw.baseUrl.trim() ? raw.baseUrl.trim() : meta.defaultBaseUrl,
  };
}

export function loadAiSettings(): AiSettings {
  try {
    const raw = window.localStorage.getItem(AI_STORAGE_KEY);
    if (!raw) return defaultAiSettings();
    return normalizeAiSettings(JSON.parse(raw));
  } catch {
    return defaultAiSettings();
  }
}

export function saveAiSettings(settings: AiSettings): void {
  try {
    window.localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage failures
  }
}

export function clearAiSettings(): void {
  try {
    window.localStorage.removeItem(AI_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function hasAiKey(settings: AiSettings): boolean {
  return settings.apiKey.trim().length > 0;
}

export function maskKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return trimmed ? "••••" : "";
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}
