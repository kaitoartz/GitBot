import { existsSync, readFileSync, statSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { getModelInfo, isModelRegistryLoaded } from "./usage";

// --- Live model catalog ---------------------------------------------------
//
// OpenCode's provider list comes from opencode.json, which is a snapshot: a
// gateway such as Magpie can add, rename, or retire models without touching
// that file. Routing groups must only contain models the gateway actually
// serves, so the editor reads the provider's own /v1/models instead.

interface CatalogResult {
  models: string[];
  source: "live" | "cache" | "unavailable";
  baseURL?: string;
  error?: string;
}

interface CacheEntry {
  at: number;
  models: string[];
  baseURL?: string;
  error?: string;
}

const TTL_MS = 60_000;
// GIT-245: a providerN->models cache is cheap, but an unbounded Map grows with
// every provider id ever asked for (typos included). Cap it: oldest entries go
// first when the next one lands over the limit.
const CACHE_MAX = 64;
const cache = new Map<string, CacheEntry>();

function putCache(providerID: string, entry: CacheEntry): void {
  cache.delete(providerID);
  cache.set(providerID, entry);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function configCandidates(): string[] {
  const out: string[] = [];
  if (process.env.OPENCODE_CONFIG) out.push(process.env.OPENCODE_CONFIG);
  const xdg = process.env.XDG_CONFIG_HOME;
  const dir = xdg ? join(xdg, "opencode") : join(homedir(), ".config", "opencode");
  out.push(join(dir, "opencode.json"), join(dir, "opencode.jsonc"));
  return out;
}

/** opencode.jsonc allows comments; JSON.parse does not. Strings stay intact. */
function stripJsonc(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  // Drop trailing commas outside strings, without touching text inside them.
  let clean = "";
  inString = false;
  escaped = false;
  for (let i = 0; i < out.length; i += 1) {
    const ch = out[i];
    if (inString) {
      clean += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      clean += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j += 1;
      if (out[j] === "}" || out[j] === "]") continue;
    }
    clean += ch;
  }
  return clean;
}

/**
 * The providers declared in opencode.json / opencode.jsonc, id -> config.
 * Only the shape; never the apiKey. Exported so GET /providers can fall back to
 * it when OpenCode's own provider list is unreachable.
 */
export function readOpencodeConfigProviders(): Record<string, any> | undefined {
  const config = readOpencodeConfig();
  return config?.provider ?? config?.providers;
}

function readOpencodeConfig(): Record<string, any> | undefined {
  const candidates = configCandidates();
  // OPENCODE_CONFIG, when set, is the user's explicit choice and wins alone.
  const explicit = process.env.OPENCODE_CONFIG;
  const files = explicit ? candidates.slice(0, 1) : candidates;

  // Both opencode.json and opencode.jsonc can exist, and one is usually a
  // stale snapshot of the other (here: a 229-model json from October next to a
  // live 373-model jsonc). First-parse-wins silently fed the stale one to the
  // catalog, so groups refreshed against yesterday's model list. Newest wins.
  let best: { parsed: Record<string, any>; mtime: number } | undefined;
  for (const file of files) {
    if (!file || !existsSync(file)) continue;
    try {
      const parsed = JSON.parse(stripJsonc(readFileSync(file, "utf-8")));
      if (!parsed || typeof parsed !== "object") continue;
      const mtime = statSync(file).mtimeMs;
      if (!best || mtime > best.mtime) best = { parsed, mtime };
    } catch {
      // A malformed config is OpenCode's problem, not a reason to fail the UI.
    }
  }
  return best?.parsed;
}

function providerOptions(providerID: string): { baseURL?: string; apiKey?: string } {
  if (providerID === "magpie" && process.env.GITBOT_MAGPIE_URL) {
    return {
      baseURL: process.env.GITBOT_MAGPIE_URL,
      apiKey: process.env.GITBOT_MAGPIE_KEY,
    };
  }
  const config = readOpencodeConfig();
  const provider = config?.provider?.[providerID] ?? config?.providers?.[providerID];
  // OpenCode 1.x keeps provider connection fields under `options`; 2.x moved
  // them to `settings`. Read both so a newer opencode.jsonc with `settings`
  // doesn't make the catalog report "no baseURL" (GIT-CATALOG-1).
  const options = { ...(provider?.options ?? {}), ...(provider?.settings ?? {}) };
  return {
    baseURL: typeof options.baseURL === "string" ? options.baseURL : undefined,
    apiKey: typeof options.apiKey === "string" ? options.apiKey : undefined,
  };
}

/** Models a provider serves right now, from its own /v1/models. */
export async function getProviderCatalog(providerID: string): Promise<CatalogResult> {
  const now = Date.now();
  const hit = cache.get(providerID);
  if (hit && now - hit.at < TTL_MS) {
    return { models: hit.models, baseURL: hit.baseURL, error: hit.error, source: "cache" };
  }

  const { baseURL, apiKey } = providerOptions(providerID);
  if (!baseURL) {
    return {
      models: hit?.models ?? [],
      source: "unavailable",
      error: `Provider "${providerID}" has no baseURL in opencode.json`,
    };
  }

  try {
    const res = await fetch(`${baseURL.replace(/\/+$/, "")}/models`, {
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body: any = await res.json();
    const raw = Array.isArray(body)
      ? body
      : Array.isArray(body?.data)
        ? body.data
        : Array.isArray(body?.models)
          ? body.models
          : [];
    const models = raw
      .map((m: any) => (typeof m === "string" ? m : String(m?.id ?? "")))
      .filter(Boolean);
    putCache(providerID, { at: now, models, baseURL });
    return { models, source: "live", baseURL };
  } catch (err: any) {
    const message = err?.name === "TimeoutError" ? "timeout" : err?.message ?? String(err);
    if (hit?.models.length) {
      return { models: hit.models, baseURL, error: message, source: "cache" };
    }
    return { models: [], baseURL, error: message, source: "unavailable" };
  }
}

/** Free-tier marker, shared by the `onlyFree` filter and the profile breakdown. */
export function isFreeModelID(id: string): boolean {
  return /(^|\/)free(?:$|\/)|:free$|-free$/i.test(id);
}

/**
 * First path segment of a catalog id. Gateways such as Magpie namespace models
 * by their upstream lane (`auto/…`, `alibabacloud/…`, `qwen/…`), so this is the
 * cheapest way to split "all models" into sane, smaller groups. Plain ids with
 * no slash have no sub-provider and come back as "".
 */
export function subProviderOf(id: string): string {
  const slash = id.indexOf("/");
  return slash > 0 ? id.slice(0, slash) : "";
}

/** Filters applied to a provider's live catalog when building a dynamic group. */
export interface CatalogFilter {
  /** Keep only ids whose sub-provider (first path segment) is in this list. */
  subProviders?: string[];
  /** Keep only ids matching this regex (case-insensitive). */
  include?: string;
  /** Drop ids matching this regex (case-insensitive). */
  exclude?: string;
  /** Keep only ids that look free (`:free` suffix or `/free` / `free` in the path). */
  onlyFree?: boolean;
}

function safeRegex(pattern: string | undefined): RegExp | null {
  if (!pattern) return null;
  try {
    return new RegExp(pattern, "i");
  } catch {
    // A bad pattern is the user's typo: filter as if nothing was asked.
    return null;
  }
}

/**
 * Builds "provider/model" refs from a provider's live catalog, after filters.
 * Returns the catalog source so callers can tell a live list from a cached one,
 * and any fetch error so a refresh can report why it kept the old snapshot.
 */
export async function catalogModelRefs(
  provider: string,
  filter?: CatalogFilter,
): Promise<{ refs: string[]; source: string; error?: string }> {
  const cat = await getProviderCatalog(provider);
  let ids = cat.models.slice();

  // Sub-provider first: it is an exact, cheap bucket, and the regex filters
  // below can then narrow inside it.
  if (filter?.subProviders?.length) {
    const wanted = new Set(filter.subProviders.map((s) => s.trim().toLowerCase()).filter(Boolean));
    if (wanted.size) {
      ids = ids.filter((id) => wanted.has(subProviderOf(id).toLowerCase()));
    }
  }
  if (filter?.onlyFree) {
    ids = ids.filter(isFreeModelID);
  }
  const include = safeRegex(filter?.include);
  if (include) ids = ids.filter((id) => include.test(id));
  const exclude = safeRegex(filter?.exclude);
  if (exclude) ids = ids.filter((id) => !exclude.test(id));

  const refs = ids.map((id) => `${provider}/${id}`);
  return { refs, source: cat.source, error: cat.error };
}

/** One sub-provider lane of a catalog, with how many of its models are free. */
export interface CatalogBucket {
  /** Sub-provider id (first path segment); "(root)" for ids with no slash. */
  id: string;
  total: number;
  free: number;
  /** A few ids, so a UI can show what the lane looks like. */
  sample: string[];
}

/**
 * Splits a provider's live catalog by sub-provider lane and counts free models.
 * This is what makes curated profiles possible without hand-writing ids: the
 * user sees "auto: 51 models (12 free)" instead of a 330-line list.
 */
export async function catalogBreakdown(provider: string): Promise<{
  provider: string;
  source: string;
  total: number;
  free: number;
  subProviders: CatalogBucket[];
  error?: string;
}> {
  const cat = await getProviderCatalog(provider);
  const buckets = new Map<string, CatalogBucket>();
  let free = 0;
  for (const id of cat.models) {
    const key = subProviderOf(id) || "(root)";
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { id: key, total: 0, free: 0, sample: [] };
      buckets.set(key, bucket);
    }
    bucket.total += 1;
    if (isFreeModelID(id)) {
      bucket.free += 1;
      free += 1;
    }
    if (bucket.sample.length < 3) bucket.sample.push(id);
  }
  const subProviders = [...buckets.values()].sort(
    (a, b) => b.total - a.total || a.id.localeCompare(b.id),
  );
  return {
    provider,
    source: cat.source,
    total: cat.models.length,
    free,
    subProviders,
    ...(cat.error ? { error: cat.error } : {}),
  };
}

/**
 * Returns the refs a provider does not list. Providers whose catalog cannot be
 * read are skipped on purpose: a gateway being down must not block saving a
 * group that was valid a minute ago.
 */
export async function unknownModelRefs(
  refs: string[],
): Promise<{ provider: string; models: string[] }[]> {
  const byProvider = new Map<string, string[]>();
  for (const ref of refs) {
    const slash = ref.indexOf("/");
    if (slash <= 0) continue;
    const provider = ref.slice(0, slash);
    const model = ref.slice(slash + 1);
    const list = byProvider.get(provider) ?? [];
    list.push(model);
    byProvider.set(provider, list);
  }

  const out: { provider: string; models: string[] }[] = [];
  for (const [provider, models] of byProvider) {
    const catalog = await getProviderCatalog(provider);
    if (!catalog.models.length) continue;
    const known = new Set(catalog.models);
    const unknown = models.filter((m) => !known.has(m));
    if (unknown.length) out.push({ provider, models: unknown });
  }
  return out;
}

/**
 * Refs OpenCode's own provider registry does not contain.
 *
 * The gateway catalog (`/v1/models`) and OpenCode's registry are different
 * sets, and only the second one decides whether a turn can start: a Magpie id
 * that is not in `~/.config/opencode/opencode.json` fails with `Model not
 * found` on the first prompt (the whole `commandcode` lane did). Checking the
 * catalog alone therefore accepts refs that are guaranteed to fail.
 *
 * `checked:false` means the registry has not loaded yet (OpenCode still
 * booting): callers must not reject anything on that basis.
 */
export function checkModelRegistry(refs: string[]): { checked: boolean; unknown: string[] } {
  if (!isModelRegistryLoaded()) return { checked: false, unknown: [] };
  return {
    checked: true,
    unknown: refs.filter((ref) => {
      const slash = ref.indexOf("/");
      if (slash <= 0 || slash === ref.length - 1) return true;
      return getModelInfo(ref.slice(0, slash), ref.slice(slash + 1)) === null;
    }),
  };
}

/** Groups refs by provider, for the `{ provider, models }` shape the API and UI use. */
export function groupRefsByProvider(refs: string[]): { provider: string; models: string[] }[] {
  const byProvider = new Map<string, string[]>();
  for (const ref of refs) {
    const slash = ref.indexOf("/");
    if (slash <= 0) continue;
    const provider = ref.slice(0, slash);
    const list = byProvider.get(provider) ?? [];
    list.push(ref.slice(slash + 1));
    byProvider.set(provider, list);
  }
  return [...byProvider].map(([provider, models]) => ({ provider, models }));
}

/**
 * Splits refs into the ones OpenCode's registry knows and the ones it does not.
 * `checked:false` returns everything untouched: nothing can be dropped before
 * the registry has loaded without emptying good groups (startup ordering).
 */
export function filterKnownModelRefs(refs: string[]): {
  refs: string[];
  skipped: number;
  unknown: string[];
  checked: boolean;
} {
  const check = checkModelRegistry(refs);
  if (!check.checked) return { refs, skipped: 0, unknown: [], checked: false };
  const unknownSet = new Set(check.unknown);
  return {
    refs: refs.filter((ref) => !unknownSet.has(ref)),
    skipped: check.unknown.length,
    // Enough to show in the UI without pasting 150 ids into JSON state.
    unknown: check.unknown.slice(0, 20),
    checked: true,
  };
}
