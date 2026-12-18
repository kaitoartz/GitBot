/**
 * Curated provider presets for the "connect your provider" picker (GIT-240).
 *
 * OpenCode's own GET /providers only lists what is already configured (in
 * local mode that is just magpie), so a user with no opencode.json entry has
 * nothing to pick. This serves ~20 top providers with the ids OpenCode
 * understands 1:1 (same ids as models.dev, the catalog OpenCode itself reads):
 * id, label, baseURL?, env? — never a key.
 *
 * Source: https://models.dev/api.json with a short timeout and a 1h in-memory
 * cache. Any failure (offline, slow, malformed) falls back to the constant
 * list below, so the endpoint works offline too.
 */

export interface ProviderPreset {
  id: string;
  label: string;
  baseURL?: string;
  env?: string[];
}

/** Top providers, in the order the picker should show them. Offline fallback. */
export const PRESET_IDS = [
  "anthropic",
  "openai",
  "google",
  "openrouter",
  "deepseek",
  "groq",
  "xai",
  "mistral",
  "togetherai",
  "azure",
  "cohere",
  "perplexity",
  "fireworks-ai",
  "deepinfra",
  "nvidia",
  "huggingface",
  "zhipuai",
  "alibaba",
  "moonshotai",
  "cerebras",
  "ollama-cloud",
] as const;

/**
 * What the picker shows when models.dev is unreachable. baseURL is only the
 * non-default endpoint models.dev publishes for a provider (providers with no
 * `api` use the SDK default, so none is listed here).
 */
export const FALLBACK_PRESETS: ProviderPreset[] = [
  { id: "anthropic", label: "Anthropic", env: ["ANTHROPIC_API_KEY"] },
  { id: "openai", label: "OpenAI", env: ["OPENAI_API_KEY"] },
  { id: "google", label: "Google", env: ["GOOGLE_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"] },
  { id: "openrouter", label: "OpenRouter", baseURL: "https://openrouter.ai/api/v1", env: ["OPENROUTER_API_KEY"] },
  { id: "deepseek", label: "DeepSeek", baseURL: "https://api.deepseek.com", env: ["DEEPSEEK_API_KEY"] },
  { id: "groq", label: "Groq", env: ["GROQ_API_KEY"] },
  { id: "xai", label: "xAI", env: ["XAI_API_KEY"] },
  { id: "mistral", label: "Mistral", env: ["MISTRAL_API_KEY"] },
  { id: "togetherai", label: "Together AI", env: ["TOGETHER_API_KEY"] },
  { id: "azure", label: "Azure", env: ["AZURE_RESOURCE_NAME", "AZURE_API_KEY"] },
  { id: "cohere", label: "Cohere", env: ["COHERE_API_KEY"] },
  { id: "perplexity", label: "Perplexity", env: ["PERPLEXITY_API_KEY"] },
  { id: "fireworks-ai", label: "Fireworks AI", baseURL: "https://api.fireworks.ai/inference/v1/", env: ["FIREWORKS_API_KEY"] },
  { id: "deepinfra", label: "Deep Infra", env: ["DEEPINFRA_API_KEY"] },
  { id: "nvidia", label: "Nvidia", baseURL: "https://integrate.api.nvidia.com/v1", env: ["NVIDIA_API_KEY"] },
  { id: "huggingface", label: "Hugging Face", baseURL: "https://router.huggingface.co/v1", env: ["HF_TOKEN"] },
  { id: "zhipuai", label: "Zhipu AI", baseURL: "https://open.bigmodel.cn/api/paas/v4", env: ["ZHIPU_API_KEY"] },
  { id: "alibaba", label: "Alibaba", baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", env: ["DASHSCOPE_API_KEY"] },
  { id: "moonshotai", label: "Moonshot AI", baseURL: "https://api.moonshot.ai/v1", env: ["MOONSHOT_API_KEY"] },
  { id: "cerebras", label: "Cerebras", env: ["CEREBRAS_API_KEY"] },
  { id: "ollama-cloud", label: "Ollama Cloud", baseURL: "https://ollama.com/v1", env: ["OLLAMA_API_KEY"] },
];

const TTL_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 2000;
export const MODELS_DEV_URL = "https://models.dev/api.json";

let cache: { at: number; list: ProviderPreset[] } | null = null;

/**
 * One transform, shared by the live and fallback paths: keep only the curated
 * ids, in PRESET_IDS order, with { id, label, baseURL?, env? } and no
 * apiKey/key/options. Unknown ids in the source are dropped; duplicate ids
 * keep the first occurrence.
 */
export function shapePresets(source: Record<string, any>, ids: readonly string[] = PRESET_IDS): ProviderPreset[] {
  const out: ProviderPreset[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    const p = source?.[id];
    if (!p || typeof p !== "object") continue;
    seen.add(id);
    const label =
      (typeof p.name === "string" && p.name.trim()) ||
      (typeof p.label === "string" && p.label.trim()) ||
      id;
    const env: string[] = [];
    if (Array.isArray(p.env)) {
      for (const raw of p.env) {
        const e = typeof raw === "string" ? raw.trim() : "";
        if (e && !env.includes(e)) env.push(e);
      }
    }
    const baseURL = typeof p.api === "string" && p.api.trim() ? p.api.trim() : typeof p.baseURL === "string" && p.baseURL.trim() ? p.baseURL.trim() : undefined;
    out.push({
      id,
      label,
      ...(baseURL ? { baseURL } : {}),
      ...(env && env.length ? { env } : {}),
    });
  }
  return out;
}

/**
 * The curated list: models.dev when reachable (cached 1h), else the embedded
 * fallback. Never throws, never blocks longer than FETCH_TIMEOUT_MS.
 */
export async function getProviderPresets(): Promise<ProviderPreset[]> {
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS) return cache.list;
  try {
    const r = await fetch(MODELS_DEV_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data: any = await r.json();
    const list = shapePresets(data);
    if (list.length) {
      cache = { at: now, list };
      return list;
    }
  } catch {
    // Offline or slow: fall through to the embedded list.
  }
  return shapePresets(Object.fromEntries(FALLBACK_PRESETS.map((p) => [p.id, { name: p.label, api: p.baseURL, env: p.env }])));
}
