import { randomUUID } from "crypto";
import { join } from "path";
import { dataDir, readCollection, writeCollection } from "./bot-store";
import { catalogModelRefs, filterKnownModelRefs } from "./model-catalog";

// --- Routing groups -------------------------------------------------------
//
// A routing group is an ordered list of provider/model pairs. GitBot uses the
// first one that still has quota; when a provider reports rate limits or a
// spent daily budget, it moves down the list (see docs/ROUTING-PLAN.md).
// A bot opts in by setting `model` to `group:<id>`; anything else keeps its
// old meaning of a single "provider/model" string.

/** A model entry as the user writes it: "providerID/modelID". */
export type ModelRef = string;

export interface RoutingGroup {
  id: string;
  name: string;
  /** Priority order: the first usable model is the active one. */
  models: ModelRef[];
  /** What to do when a model says it is out: move on (default) or fail the turn. */
  onError?: "rotate" | "fail";
  /** Tokens allowed per UTC day, keyed by "provider/model". Unknown means learn from 429s. */
  dailyTokenBudgets?: Record<ModelRef, number>;
  /** Extra error regexes per providerID, for providers that word quotas oddly. */
  matchers?: Record<string, string>;
  /** Wait in place for a short `retry-after` before rotating. Off when unset. */
  shortRetryMinutes?: number;
  /**
   * When set, `models` is auto-populated from the provider's live catalog
   * (/v1/models) on create, on refresh, and at server startup. The catalog is
   * the source of truth, so a dynamic group never holds stale ids: it only
   * keeps the last snapshot between refreshes so a gateway outage does not
   * empty the group mid-turn.
   */
  source?: GroupSource;
  /** Result of the last auto-refresh: count, time, and any error. Read-only. */
  sourceStatus?: {
    at: string;
    count: number;
    error?: string;
    /** Catalog ids dropped because OpenCode's registry does not know them. */
    skipped?: number;
    /** A few of those ids, so the UI can say which ones and why. */
    unknown?: ModelRef[];
  };
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Declares a routing group as dynamic: its `models` list comes from a
 * provider's own catalog, optionally narrowed. See `RoutingGroup.source`.
 */
export interface GroupSource {
  /** Provider id whose /v1/models feeds the group, e.g. "magpie". */
  provider: string;
  /**
   * Keep only models from these gateway sub-providers (the first path segment
   * of the catalog id: `auto`, `alibabacloud`, `qwen`, …). This is how "all
   * models" gets split into smaller, same-family groups.
   */
  subProviders?: string[];
  /** Keep only catalog ids matching this regex (case-insensitive). */
  include?: string;
  /** Drop catalog ids matching this regex (case-insensitive). */
  exclude?: string;
  /** Keep only ids that look free (`:free` suffix or `free` in the path). */
  onlyFree?: boolean;
}

export type NewRoutingGroup = Partial<RoutingGroup> & Pick<RoutingGroup, "name">;

/** Prefix that marks a bot's `model` field as a group reference. */
export const GROUP_PREFIX = "group:";

const GROUPS_FILE = join(dataDir(), "routing-groups.json");
const now = () => new Date().toISOString();

// --- Storage --------------------------------------------------------------

export function listRoutingGroups(): RoutingGroup[] {
  return readCollection<RoutingGroup>(GROUPS_FILE).sort((a, b) => a.name.localeCompare(b.name));
}

export function getRoutingGroup(id: string): RoutingGroup | undefined {
  return readCollection<RoutingGroup>(GROUPS_FILE).find((g) => g.id === id);
}

export function createRoutingGroup(input: NewRoutingGroup): RoutingGroup {
  const groups = readCollection<RoutingGroup>(GROUPS_FILE);
  const ts = now();
  const group: RoutingGroup = {
    id: randomUUID(),
    name: input.name,
    models: input.models ?? [],
    onError: input.onError ?? "rotate",
    dailyTokenBudgets: input.dailyTokenBudgets,
    matchers: input.matchers,
    shortRetryMinutes: input.shortRetryMinutes,
    source: input.source,
    sourceStatus: input.sourceStatus,
    createdAt: ts,
    updatedAt: ts,
  };
  groups.push(group);
  writeCollection(GROUPS_FILE, groups);
  return group;
}

export function updateRoutingGroup(id: string, patch: Partial<RoutingGroup>): RoutingGroup | undefined {
  const groups = readCollection<RoutingGroup>(GROUPS_FILE);
  const idx = groups.findIndex((g) => g.id === id);
  if (idx === -1) return undefined;
  const { id: _ignored, createdAt: _created, ...rest } = patch;
  groups[idx] = { ...groups[idx], ...rest, updatedAt: now() };
  writeCollection(GROUPS_FILE, groups);
  return groups[idx];
}

export function deleteRoutingGroup(id: string): boolean {
  const groups = readCollection<RoutingGroup>(GROUPS_FILE);
  const remaining = groups.filter((g) => g.id !== id);
  if (remaining.length === groups.length) return false;
  writeCollection(GROUPS_FILE, remaining);
  return true;
}

// --- Dynamic groups (source-driven) -------------------------------------

/** True when the group pulls its models from a provider's live catalog. */
export function isDynamicGroup(group: RoutingGroup | undefined): group is RoutingGroup & { source: GroupSource } {
  return !!group && !!group.source && typeof group.source.provider === "string" && !!group.source.provider;
}

/**
 * Drops catalog refs OpenCode's registry does not know.
 *
 * The gateway's /v1/models and OpenCode's provider registry are different
 * sets: a ref can be served by Magpie and still fail every turn with `Model
 * not found` because `opencode.json` never declared it (the `commandcode`
 * lane was exactly that). A dynamic group is supposed to be "always valid",
 * so it keeps only what OpenCode will actually accept. `filterKnownModelRefs`
 * leaves everything untouched while the registry has not loaded.
 */
function keepKnownToOpencode(refs: string[]) {
  return filterKnownModelRefs(refs);
}

/**
 * Repopulates a dynamic group's `models` from its provider's live catalog.
 * Returns the updated group, or undefined when the group is not dynamic or the
 * catalog could not be reached (the existing snapshot is kept untouched on
 * failure, so a transient gateway outage never empties the group mid-turn).
 */
export async function refreshGroupFromSource(
  groupId: string,
): Promise<{ group?: RoutingGroup; error?: string; reason?: string }> {
  const group = getRoutingGroup(groupId);
  if (!group) return { reason: "not_found" };
  if (!isDynamicGroup(group)) return { reason: "not_dynamic", group };

  const catalog = await catalogModelRefs(group.source.provider, group.source);
  if (catalog.error) {
    // Catalog unreachable: record the failure on the group but keep the old
    // snapshot, so threads already routed keep their model list.
    updateRoutingGroup(groupId, {
      sourceStatus: { at: now(), count: group.models.length, error: catalog.error },
    });
    return { group, error: catalog.error };
  }
  const filtered = keepKnownToOpencode(catalog.refs);
  const refs = filtered.refs;
  const skippedNote = filtered.skipped
    ? { skipped: filtered.skipped, unknown: filtered.unknown }
    : {};
  if (!refs.length) {
    const msg = filtered.skipped
      ? `None of the ${catalog.refs.length} models in "${group.source.provider}" is known to OpenCode — its registry has not loaded them (check opencode.json)`
      : `Catalog for "${group.source.provider}" returned no models after filters`;
    updateRoutingGroup(groupId, {
      sourceStatus: { at: now(), count: 0, error: msg, ...skippedNote },
    });
    return { group, error: msg };
  }

  const updated = updateRoutingGroup(groupId, {
    models: refs,
    sourceStatus: { at: now(), count: refs.length, ...skippedNote },
  });
  return { group: updated };
}

/**
 * Refreshes every dynamic group, in parallel. Safe to call on startup and on a
 * timer: static groups are skipped, and a thrown error in one refresh never
 * stops the others. Returns a short summary for logging.
 */
export async function refreshAllDynamicGroups(): Promise<{ refreshed: number; failed: number; failedNames: string[]; skipped: number }> {
  const groups = readCollection<RoutingGroup>(GROUPS_FILE).filter(isDynamicGroup);
  if (!groups.length) return { refreshed: 0, failed: 0, failedNames: [], skipped: 0 };

  const results = await Promise.allSettled(
    groups.map((g) => refreshGroupFromSource(g.id)),
  );
  let refreshed = 0;
  let failed = 0;
  // `failed` alone made startup failures unattributable — "1 failed" with no
  // hint of which group or why. Names land in the startup log line.
  const failedNames: string[] = [];
  results.forEach((r, i) => {
    const label = groups[i].name || groups[i].id;
    if (r.status === "fulfilled") {
      if (r.value.error) { failed += 1; failedNames.push(label); }
      else refreshed += 1;
    } else {
      failed += 1;
      failedNames.push(label);
    }
  });
  return { refreshed, failed, failedNames, skipped: 0 };
}

// --- Curated profiles -----------------------------------------------------
//
// "All models" is a useful safety net but a terrible failover group: 300+ ids
// from every lane. A profile is the same dynamic mechanism narrowed to one
// sub-provider lane and one cost tier (`free` or `all`), created in bulk from
// the live catalog so nobody has to hand-write ids.

/** One curated group: a provider lane plus a cost tier. */
export interface ProfileSpec {
  provider: string;
  /** Sub-provider id from the catalog, e.g. "auto". Empty means the whole provider. */
  subProvider?: string;
  /** Keep only free models (default true: free is the safe default here). */
  freeOnly?: boolean;
  include?: string;
  exclude?: string;
  /** Prepended to the generated name, e.g. "Magpie ". */
  namePrefix?: string;
}

/** Human name for a profile, used both for creation and for the upsert match. */
export function profileName(spec: ProfileSpec): string {
  const tier = spec.freeOnly === false ? "all" : "free";
  const lane = spec.subProvider?.trim() || "every model";
  const prefix = spec.namePrefix?.trim() ? `${spec.namePrefix.trim()} ` : "";
  return `${prefix}${lane} · ${tier}`;
}

/**
 * Creates the group for a profile, or updates it in place when a group with the
 * same provider + lane + tier already exists. Returns the group, or the reason
 * it was skipped (catalog unreachable, or no model matched the filters).
 */
export async function upsertProfileGroup(
  spec: ProfileSpec,
): Promise<{ group?: RoutingGroup; created?: boolean; reason?: string; error?: string }> {
  const provider = spec.provider.trim();
  if (!provider) return { reason: "provider_required" };

  const source: GroupSource = { provider };
  const lane = spec.subProvider?.trim();
  if (lane) source.subProviders = [lane];
  if (spec.include?.trim()) source.include = spec.include.trim();
  if (spec.exclude?.trim()) source.exclude = spec.exclude.trim();
  if (spec.freeOnly !== false) source.onlyFree = true;

  const catalog = await catalogModelRefs(provider, source);
  if (catalog.error) return { error: catalog.error, reason: "catalog_unavailable" };
  if (!catalog.refs.length) return { reason: "no_models" };
  const filtered = keepKnownToOpencode(catalog.refs);
  const refs = filtered.refs;
  if (!refs.length) return { reason: "none_known_to_opencode", error: undefined };
  const skippedNote = filtered.skipped
    ? { skipped: filtered.skipped, unknown: filtered.unknown }
    : {};

  const name = profileName(spec);
  const existing = readCollection<RoutingGroup>(GROUPS_FILE).find(
    (g) =>
      g.name === name &&
      !!g.source &&
      g.source.provider === provider &&
      (g.source.subProviders?.[0] ?? "").toLowerCase() === (lane ?? "").toLowerCase() &&
      !!g.source.onlyFree === (spec.freeOnly !== false),
  );

  if (existing) {
    const updated = updateRoutingGroup(existing.id, {
      models: refs,
      source,
      sourceStatus: { at: now(), count: refs.length, ...skippedNote },
    });
    return { group: updated, created: false };
  }

  const group = createRoutingGroup({
    name,
    models: refs,
    onError: "rotate",
    source,
    sourceStatus: { at: now(), count: refs.length, ...skippedNote },
  });
  return { group, created: true };
}

// --- Resolution -----------------------------------------------------------

export function isGroupRef(model: string | undefined): boolean {
  return !!model && model.startsWith(GROUP_PREFIX);
}

function parseModelRef(ref: ModelRef): { providerID: string; modelID: string } {
  let cleanRef = ref;
  if (cleanRef.startsWith("commandcode-plan/")) {
    cleanRef = `auto/${cleanRef.slice("commandcode-plan/".length)}`;
  }
  // NOTA (verificado contra ~/.config/opencode/opencode.jsonc y contra el
  // gateway en vivo): el proveedor OpenCode se llama "magpie" y sus modelos
  // de Cloudflare viven anidados con la ruta COMPLETA como clave:
  //   "magpie": { "model": { "cloudflare-workers-ai/@cf/qwen/...": {...} } }
  // La ref válida es por tanto providerID="magpie" + modelID=resto completo
  // ("cloudflare-workers-ai/@cf/qwen/..."), que es justo lo que produce el
  // split del primer slash de abajo. Cualquier reescritura previa (aplanar a
  // guiones, quitar "magpie/", cambiar el provider) rompe la búsqueda y
  // provoca "Model not found". No tocar: las variantes se probaron con
  // scripts/routing-cf.test.mjs y curl directo al gateway.
  const slash = cleanRef.indexOf("/");
  if (slash <= 0 || slash === cleanRef.length - 1) {
    throw new Error(`Invalid model "${ref}": expected "provider/model"`);
  }
  return { providerID: cleanRef.slice(0, slash), modelID: cleanRef.slice(slash + 1) };
}

export type ModelTarget =
  | {
      kind: "model";
      /** The full "provider/model" string, as before groups existed. */
      model: string;
      providerID: string;
      modelID: string;
      group?: undefined;
      index?: undefined;
    }
  | {
      kind: "group";
      group: RoutingGroup;
      index: number;
      model: ModelRef;
      providerID: string;
      modelID: string;
    };

/**
 * Turns a bot's `model` field into the concrete model to send. `group:<id>`
 * resolves to the entry at `index` (clamped), a plain string stays itself.
 * Throws a readable error for a missing/empty/one-off group so the turn ends
 * with a real message instead of a provider failure.
 */
export function resolveModelTarget(model: string | undefined, index = 0): ModelTarget | undefined {
  if (!model) return undefined;

  if (!isGroupRef(model)) {
    return { kind: "model", model, ...parseModelRef(model) };
  }

  const groupId = model.slice(GROUP_PREFIX.length).trim();
  if (!groupId) throw new Error(`Invalid model "${model}": missing routing group id`);

  const group = getRoutingGroup(groupId);
  if (!group) throw new Error(`Routing group "${groupId}" not found`);
  if (group.models.length === 0) throw new Error(`Routing group "${group.name}" has no models`);

  const safeIndex = Math.min(Math.max(0, Math.trunc(index)), group.models.length - 1);
  const ref = group.models[safeIndex];
  return { kind: "group", group, index: safeIndex, model: ref, ...parseModelRef(ref) };
}

// --- Error classification -------------------------------------------------

export type RoutingErrorKind = "quota" | "daily" | "auth" | "provider" | "model" | "fatal" | "unknown";

/**
 * Reads a provider error and says whether another model might help. Quota and
 * daily-limit errors rotate; auth and malformed-request errors do not, because
 * the next model would fail the same way. `unknown` deliberately does not
 * rotate: a bad matcher must not turn an unrelated bug into a model hop.
 */
export function classifyError(
  err: unknown,
  providerID?: string,
  group?: RoutingGroup,
): RoutingErrorKind {
  const { status, message } = readError(err);
  const text = message.toLowerCase();

  if (providerID && group?.matchers?.[providerID]) {
    try {
      if (new RegExp(group.matchers[providerID], "i").test(message)) return "quota";
    } catch {
      // A bad regex is the user's typo, not a reason to crash the turn.
    }
  }

  // Daily/monthly wording wins over the generic 429 check: it means "do not
  // retry this model today", which the ledger uses to skip it proactively.
  if (/daily (?:token )?(?:limit|quota)|monthly (?:limit|quota)|per[- ]day limit/.test(text)) {
    return "daily";
  }
  if (
    status === 429 ||
    // "No active free usage is available on this account. Add balance or buy a
    // plan" arrives as a 400, which would otherwise be classified `fatal` and
    // end the turn on the first paid-only provider of a group. "out of credit"
    // is the same wall from a different gateway wording — without it the turn
    // dies on the first exhausted provider instead of rotating to the next.
    // `(?:\S+ )?` covers "You are out of AntSeed credits", where the brand name
    // sits between "out of" and "credits".
    /rate limit|too many requests|quota|insufficient[_ ]?(?:credits|balance|funds)|out of (?:\S+ )?credits?|credits? consumed|credits? (?:exhausted|depleted)|student plan|usage limit|capacity|no active (?:free )?usage|add balance|buy a plan|free-plan trial/.test(text)
  ) {
    return "quota";
  }
  if (/unauthorized|invalid (?:api )?key|no auth/.test(text)) {
    return "auth";
  }
  // A dead *route*: the gateway knows the model, but this account/plan cannot
  // use it. Real Magpie wordings and statuses —403 permission_error
  // ("Access to model denied", "not available on the Workers Free plan"),
  // 400 Arrearage ("Access denied… overdue-payment"), 400 ("not allowed for
  // user type"), 410 ("end of life"). Checked before the 401/403 status
  // because those statuses carry these exact messages here: classifying them
  // as `auth` froze the group on the first dead entry and the turn never
  // reached the working models after it. 401 stays auth — that one really is
  // the credentials.
  if (
    (status ?? 0) !== 401 &&
    /access to model denied|access denied|is not available|not allowed for user type|model not exist|end of life|entity was not found/.test(text)
  ) {
    return "model";
  }
  // A retry OpenCode gave up on: "Aborted Retry" (the UI shows it with the
  // model in front, "magpie/auto/qwen3.8-27b: Aborted Retry"). It arrives with
  // no usable status, so it used to fall through to `unknown` — which does NOT
  // rotate: the group stayed on that entry, the retry window expired and the
  // turn closed with the work half done. The route is dead for this turn and
  // the next entry may answer, so it rotates.
  //
  // A plain "Aborted" (the user pressing stop) is NOT this case and stays out
  // of the rotation — only wording that ties the abort to a *retry* qualifies.
  if (
    (status ?? 0) !== 401 &&
    /abort(?:ed)?[^\n]{0,40}retry|retry[^\n]{0,40}abort(?:ed)?/i.test(text)
  ) {
    return "model";
  }
  // El request no entra en lo que esta entrada acepta por tamaño de input, no
  // por ventana de contexto declarada: el tope de la capa gratuita de un peer
  // ("This seller serves a new buyer's first 3 free requests up to 32000 input
  // tokens; this one has about 57805") o un prompt demasiado largo para la
  // ruta. Reintentar no achica la conversación, así que rota a la siguiente
  // entrada (a menudo de pago o con más margen). Antseed usa 403 para esto, por
  // eso va antes del 403→auth: como `auth` no rota, el turno moría en la
  // primera entrada gratuita aunque el grupo tuviera modelos sanos detrás.
  if (
    /input tokens|shorter conversation|prompt is too long|input is too long|maximum input|reduce the (?:length|size)/.test(text)
  ) {
    return "model";
  }
  // Sobrecarga transitoria del proveedor ("Provider is overloaded", 503,
  // "temporarily unavailable"). OpenCode ya reintenta por su cuenta y
  // `noteRetry` espera esa ventana; cuando se agota, la entrada siguiente del
  // grupo puede responder. Sin esta rama el mensaje no traía status y caía en
  // `unknown`, que no rota: el turno terminaba en "is stuck retrying: Provider
  // is overloaded" con modelos sanos en el grupo. Va antes del 401/403 porque
  // un gateway puede envolver la sobrecarga en un 403.
  if (
    /provider is overloaded|overloaded|server is busy|temporarily unavailable|service unavailable|bad gateway|upstream (?:error|timeout|unavailable)|stream error|fetch failed|socket hang up|econnreset|etimedout|premature close|connection reset|terminated|connectex|no connection could be made|econnrefused|connection refused|dial tcp|enotfound|ehostunreach/.test(text)
  ) {
    return "provider";
  }
  if (status === 401) {
    return "auth";
  }
  // 403 without explicit invalid-key/unauthorized wording is almost always a
  // per-model/per-route restriction (plan, region, gateway policy): rotating
  // to the next entry lets healthy models in the group answer (GIT-202).
  if (status === 403) {
    return "model";
  }
  // Provider-side breakage (dead endpoint, gateway error, timeout): the model
  // itself is not at fault, so the next provider may still answer. 405 covers
  // openai-compatible endpoints pointed at a URL that does not serve the API.
  if (status === 405 || status === 408 || status === 502 || status === 503 || status === 504 || (status ?? 0) >= 500) {
    return "provider";
  }
  // A model the provider does not know (stale catalog, renamed id) or a prompt
  // that no longer fits: the next entry may well work, so it rotates.
  //
  // The last two patterns are the ones a dead *client* produces rather than a
  // dead model ("This client is no longer supported for Gemini Code Assist…",
  // "please migrate to…"). They were classified `unknown`, which does not
  // rotate, so a group would sit on a route that can never answer while
  // OpenCode retried it forever. Retrying cannot fix a retired client, so the
  // group has to move on.
  if (
    status === 404 ||
    status === 410 ||
    /knows no model|model (?:not found|does not exist)|invalid model|unsupported model|no longer supported|please migrate|unsupported client/.test(text)
  ) {
    return "model";
  }
  // El proveedor rechazó *este* prompt por su filtro de contenido: "Invalid
  // prompt: your prompt was flagged as potentially violating our usage policy"
  // (OpenAI/Copilot, code invalid_prompt). El historial no cambia al
  // reintentar y otro proveedor sí lo acepta, así que rota en vez de cerrar el
  // turno con el error de moderación de una sola ruta.
  if (/flagged as potentially violating|invalid_prompt/.test(text)) {
    return "model";
  }
  // Contexto desbordado: el historial + la salida máxima no entran en la
  // ventana del modelo ("exceeded this model context window limit (32768)",
  // "context length", "token limit exceeded"). Reintentar no puede funcionar
  // — el historial no se achica solo — así que rota a la siguiente entrada
  // (que puede tener ventana mayor) o cierra el turno con la razón real.
  if (/context window limit|context length|token limit exceeded|maximum context length|too many tokens|exceed(?:ed|s)? .{0,30}context/.test(text)) {
    return "model";
  }
  if (status === 400) {
    return "fatal";
  }
  return "unknown";
}

/** Pulls an HTTP status and a message out of the SDK's several error shapes. */
function readError(err: unknown): { status?: number; message: string } {
  if (err == null) return { message: "" };
  if (typeof err === "string") return { message: err };
  const e = err as any;
  let status =
    typeof e.status === "number"
      ? e.status
      : typeof e.statusCode === "number"
        ? e.statusCode
        : typeof e.data?.status === "number"
          ? e.data.status
          : typeof e.data?.statusCode === "number"
            ? e.data.statusCode
            : undefined;
  const message =
    e.data?.message || e.message || e.detail?.message || e.detail || e.name || "";
  const msgStr = typeof message === "string" ? message : JSON.stringify(message);

  if (status == null && msgStr) {
    const match = msgStr.match(/(?:\bstatus\b|\bcode\b|[:\(])\s*(4\d\d|5\d\d)\b/i) || msgStr.match(/\b(4\d\d|5\d\d)\b/);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (parsed >= 400 && parsed < 600) {
        status = parsed;
      }
    }
  }

  return { status, message: msgStr };
}
