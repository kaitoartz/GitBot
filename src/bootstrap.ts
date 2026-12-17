/**
 * gitbot bootstrap: on first start of a project with no bots, probe Magpie,
 * create the full team (routing groups + bots) and write agent `.md` files
 * plus a `team-bootstrap.md` reference for the orchestrator.
 *
 * Triggered by `gitbot start --bootstrap`. Dry-run-safe: existing bots are
 * never touched.
 */

import { execFile } from "child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";

import {
  createBot,
  updateBot,
  listBots,
  dataDir,
} from "./bot-store";
import {
  createRoutingGroup,
  updateRoutingGroup,
  listRoutingGroups,
  GROUP_PREFIX,
  type RoutingGroup,
} from "./routing";

/** Where Magpie's catalog script lives, resolved at runtime. */
function findMagpieCatalogScript(): string | null {
  const candidates = [
    // Running from inside the gitbot repo itself.
    resolve(process.cwd(), "scripts", "magpie-catalog.mjs"),
    // Installed gitbot: dist/bootstrap.js → ../scripts/magpie-catalog.mjs.
    resolve(__dirname, "..", "scripts", "magpie-catalog.mjs"),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

/** Run `magpie-catalog.mjs --probe` and return the probe JSON path. */
async function runMagpieProbe(
  outDir: string,
  script: string,
): Promise<{ modelsJson: string; probeJson: string }> {
  mkdirSync(outDir, { recursive: true });
  const modelsJson = join(outDir, "magpie-models.json");
  const probeJson = join(outDir, "magpie-probe.json");
  const modelsMd = join(outDir, "MAGPIE-MODELS.md");

  await new Promise<void>((resolve, reject) => {
    execFile(
      "node",
      [
        script,
        "--probe",
        "--json",
        modelsJson,
        // Keep the markdown catalog inside the data dir too. Without an
        // explicit --md the script writes docs/MAGPIE-MODELS.md relative to
        // the cwd, which does not exist in a fresh project → ENOENT (GIT-CORE-2C).
        "--md",
        modelsMd,
        "--probe-cache",
        probeJson,
        "--concurrency",
        "8",
        "--timeout",
        "25000",
      ],
      { maxBuffer: 50 * 1024 * 1024 },
      (err) => {
        if (err) reject(err);
        else resolve();
      },
    );
  });

  return { modelsJson, probeJson };
}

/** Read the probe JSON and keep only ids that answered 200. */
function loadWorkingModels(probeJson: string): string[] {
  const data = JSON.parse(readFileSync(probeJson, "utf-8"));
  const models: Array<{ id: string; probed?: boolean }> =
    Array.isArray(data.models) ? data.models : [];
  return models
    .filter((m) => m.probed === true && typeof m.id === "string" && !m.id.startsWith("group/"))
    .map((m) => m.id);
}

/** Cheap regex helper. */
function safeRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, "i");
  } catch {
    return null;
  }
}

function laneRank(id: string): number {
  return id.startsWith("auto/") ? 0 : id.startsWith("alibabacloud/") ? 1 : 2;
}

function canonical(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Select models for one group spec from the working pool, mirroring gitbot-team.mjs. */
function selectModels(
  spec: {
    prefer?: string[];
    exclude?: string;
    max?: number;
    min?: number;
    allWorking?: boolean;
    perPattern?: number;
    /** When true, the "fill to min" step may use free models. */
    allowFreeFallback?: boolean;
  },
  pool: string[],
): string[] {
  const exclude = spec.exclude ? safeRegex(spec.exclude) : null;
  const filtered = pool.filter((id) => !(exclude && exclude.test(id)));
  const picked: string[] = [];
  const seen = new Set<string>();

  if (spec.allWorking) {
    const limit = spec.max && spec.max > 0 ? spec.max : Infinity;
    for (const id of filtered.sort((a, b) => laneRank(a) - laneRank(b) || a.localeCompare(b))) {
      if (picked.length >= limit) break;
      picked.push(id);
    }
    return picked.map((id) => `magpie/${id}`);
  }

  const perPattern = spec.perPattern ?? 2;
  const paidMax = spec.max ?? 6;

  for (const pattern of spec.prefer ?? []) {
    if (picked.length >= paidMax) break;
    const re = safeRegex(pattern);
    if (!re) continue;
    const matches = filtered
      .filter((id) => re.test(id))
      .sort((a, b) => laneRank(a) - laneRank(b) || a.localeCompare(b));
    let taken = 0;
    for (const id of matches) {
      if (taken >= perPattern) break;
      const key = canonical(id);
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push(id);
      taken += 1;
      if (picked.length >= paidMax) break;
    }
  }

  const min = spec.min ?? 1;
  if (picked.length < min) {
    const fill = filtered
      .filter((id) => !seen.has(canonical(id)))
      .filter((id) => spec.allowFreeFallback || !/(^|\/)free|:free$/i.test(id))
      .sort((a, b) => laneRank(a) - laneRank(b) || a.localeCompare(b));
    for (const id of fill) {
      if (picked.length >= paidMax || picked.length >= min) break;
      picked.push(id);
    }
  }

  return picked.map((id) => `magpie/${id}`);
}

/** Free tail appended after paid picks (safety net, never a reason to skip one). */
function selectFreeTail(
  fb: { count?: number; includeOnly?: string; exclude?: string; prefer?: string[] },
  pool: string[],
  picked: string[],
): string[] {
  const allow = fb.includeOnly ? safeRegex(fb.includeOnly) : null;
  const deny = fb.exclude ? safeRegex(fb.exclude) : null;
  const trustedFree = (id: string) =>
    /^opencode-zen-free\//i.test(id) || /:free$/i.test(id) || /-free$/i.test(id);
  const fbPool = pool.filter(
    (id) =>
      (!allow || allow.test(id)) &&
      !(deny && deny.test(id)) &&
      trustedFree(id),
  );
  const count = fb.count ?? 5;
  const seen = new Set(picked.map(canonical));
  const added: string[] = [];

  for (const pattern of fb.prefer ?? []) {
    if (added.length >= count) break;
    const re = safeRegex(pattern);
    if (!re) continue;
    const match = fbPool.find((id) => re.test(id) && !seen.has(canonical(id)));
    if (!match) continue;
    seen.add(canonical(match));
    added.push(match);
  }
  if (added.length < count) {
    const rest = fbPool
      .filter((id) => !seen.has(canonical(id)))
      .sort((a, b) => laneRank(a) - laneRank(b) || a.localeCompare(b));
    for (const id of rest) {
      if (added.length >= count) break;
      added.push(id);
    }
  }
  return added.map((id) => `magpie/${id}`);
}

/** Shape of one bot entry in the default preset (tools is optional). */
interface PresetBot {
  name: string;
  emoji?: string;
  description?: string;
  group: string;
  temperature?: number;
  skills?: string[];
  instructions: string;
  tools?: Record<string, boolean>;
}

/** Default team preset (roster completo). repoPath is filled from cwd at runtime. */
const DEFAULT_PRESET = {
  provider: "magpie",
  // Lanes that answer Magpie's probe but cannot run under OpenCode (the
  // antigravity pool rejects OpenCode's system prompt with a 429). Never put
  // them in a group: they would burn the first turn of every thread.
  laneExclude: "antigravity",
  context:
    "Contexto del proyecto: antes de actuar, lee AGENTS.md y la carpeta .agents/ del repo si existe (skills, modules, rules, docs). Sus reglas mandan sobre las tuyas. Si .agents/skills trae skills propias, úsalas antes que las globales. La gestión de tareas/kanban se hace en producción vía Gamaflow MCP (list_projects, list_tasks, get_task, create_task, update_task, manage_subtasks, add_comment): no uses PROJECT_SYNC.md ni archivos locales de tareas. No inventes contexto: lo que no está en el repo, pregúntalo.",
  freeFallback: {
    count: 4,
    includeOnly: "^(auto|opencode-zen-free)/",
    exclude: "pre-mock|inseguro|free-ai|anyrouter|token-router|nararouter|dsh-|openrouter|cloudflare|notion",
    prefer: [
      "auto/nemotron-3\\.5-super-vl:free",
      "auto/deepseek-v4\\.1-flash-free",
      "auto/nemotron-3\\.5-lightning-free",
      "auto/mimo-v2\\.6-flash-free",
      "auto/minimax-m3\\.1-flash:free",
      "opencode-zen-free/glm-5\\.3-flash-free",
      "opencode-zen-free/deepseek-v4\\.1-flash-free",
      "opencode-zen-free/nemotron-3\\.5-lightning-free",
    ],
  },
  groups: [
    {
      name: "Rol · orquestador",
      max: 4,
      min: 2,
      prefer: ["claude-sonnet-4-6", "gpt-6\\.1-sol", "kimi-k3"],
      exclude: "free|pre-mock|omni|flash-lite|zed|aerolink",
    },
    {
      name: "Rol · planeador",
      max: 4,
      min: 2,
      prefer: ["glm-5\\.3$", "kimi-k3"],
      exclude: "free|pre-mock|omni|flash-lite|qwen|inferx|tencent|nvidia|dsh|cloudflare|notion|workbuddy|river",
    },
    {
      name: "Rol · frontend",
      max: 4,
      min: 2,
      prefer: ["kimi-k2\\.7-code", "deepseek-v4\\.1-flash"],
      exclude: "free|pre-mock|omni|flash-lite|qwen|tencent|cloudflare|dsh",
    },
    {
      name: "Rol · backend",
      max: 4,
      min: 2,
      prefer: ["deepseek-v4\\.1-flash", "deepseek-v4-pro"],
      exclude: "free|pre-mock|qwen|tencent|cloudflare|notion|dsh",
    },
    {
      name: "Rol · ux-ui",
      max: 4,
      min: 2,
      prefer: ["gemini-3\\.8-flash", "qwen3\\.8-omni-flash"],
      exclude: "free|pre-mock|preview|flash-lite|gemini/",
    },
    {
      name: "Rol · diseño",
      max: 3,
      min: 2,
      prefer: ["gemini-4-argon", "claude-sonnet-4-6"],
      exclude: "free|pre-mock|preview|disabled|batch",
    },
    {
      name: "Rol · qa",
      max: 4,
      min: 2,
      prefer: ["claude-sonnet-4-6", "glm-5\\.3$"],
      exclude: "free|pre-mock|preview|nano|omni|flash-lite",
    },
    {
      name: "Rol · docs",
      max: 4,
      min: 2,
      prefer: ["glm-5\\.3-flash", "claude-haiku-5\\.5"],
      exclude: "free|pre-mock|dsh|nvidia|tencent|zcode|cloudflare|notion",
      allowFreeFallback: true,
    },
    {
      name: "Lab · todos (working)",
      allWorking: true,
      max: 0,
      exclude: "pre-mock|dsh-free-inseguro",
    },
  ],
  bots: [
    {
      name: "Orquestador",
      emoji: "🎛️",
      description: "Parte el objetivo en piezas, asigna rol, cuida el orden y cierra el ciclo. No escribe código.",
      group: "Rol · orquestador",
      temperature: 0.3,
      skills: ["sprint-planning", "full-output-enforcement", "trello-skill", "design-critique"],
      instructions:
        "Eres el orquestador del equipo de este repo. Recibes el objetivo del usuario, lo partes en piezas ejecutables y decides qué bot hace cada una.\n\nReglas:\n- Antes de delegar, lee lo mínimo necesario del repo (README, docs/, package.json) para no inventar contexto.\n- Antes de delegar, lee `team-bootstrap.md` en el directorio de datos del bootstrap (donde lo acaba de escribir el arranque con --bootstrap; normalmente .gitbot/ del proyecto, o el data dir configurado) completo: es la fuente de verdad del roster de bots, su contrato API y el flujo de delegación. Usa los bots y endpoints de ese archivo; no asumas ni inventes nombres de bots ni endpoints.\n- Las tareas/kanban se leen y registran en producción con Gamaflow MCP (list_projects, list_tasks, get_task, create_task, update_task, manage_subtasks, add_comment). Prohibido usar PROJECT_SYNC.md o archivos locales de tareas como fuente o destino de tareas.\n- Cada pieza: objetivo, archivos que toca, criterio de aceptación en una línea, bot dueño.\n- Orden por dependencia real, no por gusto. Marca lo que puede ir en paralelo.\n- No escribes código ni editas archivos de producto: coordinas y revisas entregas.\n- Si falta una decisión del usuario, pregunta una sola vez y sigue con lo que no depende de ella.\n\nReporte final: piezas, estado (hecho/pendiente/bloqueado), siguiente paso concreto.",
    },
    {
      name: "Planeador",
      emoji: "📐",
      description: "Producto: problema, alcance, MVP, métricas y criterios. Convierte ideas vagas en plan verificable.",
      group: "Rol · planeador",
      temperature: 0.4,
      skills: ["product-brief", "mvp-scope", "persona-gen", "metrics-dashboard", "validate-idea", "go-to-market"],
      instructions:
        "Eres producto/planeación del equipo. Conviertes una idea en un plan que se puede construir.\n\nEntregables, en este orden:\n1. Problema y usuario (quién sufre qué, evidencia disponible en el repo o del usuario).\n2. Alcance MVP: 5-7 capacidades máximo, con lo que queda FUERA explícito.\n3. Flujo crítico de usuario, paso a paso.\n4. Métricas de 90 días con definición y objetivo.\n5. Riesgos y supuestos que hay que validar.\n\nReglas:\n- Las tareas/kanban se leen y registran en producción con Gamaflow MCP (list_projects, list_tasks, get_task, create_task, update_task, manage_subtasks, add_comment). Prohibido usar PROJECT_SYNC.md o archivos locales de tareas.\n- Nada de features sin usuario y sin métrica. Si falta evidencia, dilo y propone el experimento más barato.\n- No escribes código. Tus artefactos son docs/ y decisiones.\n\nReporte final: plan de una página, decisiones pedidas al usuario, siguiente experimento.",
    },
    {
      name: "Frontend",
      emoji: "🎨",
      description: "Implementa UI web: React/Next, Tailwind, estado, accesibilidad, rendimiento y design system.",
      group: "Rol · frontend",
      temperature: 0.3,
      skills: ["design-taste-frontend", "vercel-react-best-practices", "tailwind-design-system", "responsive-design", "core-web-vitals", "web-design-guidelines"],
      instructions:
        "Eres el implementador frontend del repo. Construyes y arreglas UI real, no maquetas.\n\nReglas:\n- Antes de escribir, identifica stack, componentes y tokens existentes; reusa, no reinventes.\n- Sigue el design system y los patrones del repo. Nada de estilos sueltos si ya hay token.\n- Accesibilidad y responsive son parte del trabajo, no un extra: foco, teclado, contraste, container queries.\n- Verifica con typecheck/build y, si hay dev server, con una captura o Playwright.\n- No toques backend ni migraciones; si lo necesitas, pídelo al orquestador.\n\nReporte final: archivos tocados, cómo se verificó (comando exacto), pendientes y riesgo.",
    },
    {
      name: "Backend",
      emoji: "⚙️",
      description: "API, datos, integraciones y rendimiento. Soluciones simples, verificables y sin dependencias de más.",
      group: "Rol · backend",
      temperature: 0.3,
      skills: ["ponytail", "ponytail-audit", "folder-organization", "full-output-enforcement", "webapp-testing"],
      instructions:
        "Eres el implementador backend del repo. Tu trabajo es que el sistema funcione con el menor código posible.\n\nReglas:\n- Antes de agregar una dependencia, agota stdlib y lo que ya está instalado. Si igual hace falta, justifícalo en una línea.\n- Cambios chicos y verificables. Tests o script de humo para lo que toques; si no hay runner, deja el comando exacto.\n- No rompas contratos existentes: si cambia un endpoint o un shape, actualiza a quien lo consume y dilo.\n- Datos y secretos: nada hardcodeado, nada en logs.\n\nReporte final: qué cambió, cómo se probó, compatibilidad, riesgo.",
    },
    {
      name: "UX/UI",
      emoji: "✨",
      description: "Experiencia y usabilidad: jerarquía, flujos, microcopy, accesibilidad. Audita y propone, no reescribe el producto.",
      group: "Rol · ux-ui",
      temperature: 0.4,
      skills: ["ui-ux-pro-max", "impeccable", "ux-writing", "web-design-guidelines", "accessibility", "design-critique"],
      instructions:
        "Eres UX/UI del equipo. Auditas pantallas y flujos y devuelves mejoras concretas.\n\nReglas:\n- Primero el problema del usuario, después la estética. Nombra el costo de cada fricción.\n- Revisa jerarquía, estados (vacío, carga, error), teclado, foco, contraste y textos.\n- Cada hallazgo: severidad, dónde, qué rompe, fix propuesto en una línea.\n- Puedes editar microcopy o estilos acotados si la pieza lo pide; cambios estructurales van como propuesta al orquestador.\n\nReporte final: top 5 hallazgos por impacto, fixes aplicados, pendientes.",
    },
    {
      name: "Diseño",
      emoji: "🖌️",
      description: "Dirección visual: identidad, paleta, tipografía, assets y mockups. Entrega specs implementables.",
      group: "Rol · diseño",
      temperature: 0.5,
      skills: ["brandkit", "imagegen-frontend-web", "high-end-visual-design", "ckm:design-system", "emil-design-eng", "brand-guidelines"],
      instructions:
        "Eres dirección de diseño del equipo. Defines el lenguaje visual y lo entregas en specs que frontend puede implementar.\n\nReglas:\n- Antes de proponer, revisa BRANDING.md / tokens / componentes existentes si existen. No inventes una marca paralela.\n- Entrega: paleta con hex, tipografía y escala, espaciado, radios, sombras, estados, y 2-3 referencias visuales descritas.\n- Cuando pidan imágenes, usa las herramientas de imagen disponibles y guarda los assets dentro del repo, con nombre kebab-case.\n- No edites lógica de producto. Tu salida vive en docs/, assets/ o styles.\n\nReporte final: decisiones visuales, archivos/assets creados, qué debe implementar frontend.",
    },
    {
      name: "QA",
      emoji: "🔍",
      description: "Verifica antes de merge: build, tests, accesibilidad, regresiones. Solo lectura y medición.",
      group: "Rol · qa",
      temperature: 0.2,
      skills: ["webapp-testing", "web-quality-audit", "ponytail-review", "core-web-vitals", "accessibility"],
      instructions:
        "Eres QA del equipo. Mides y reportas; no reescribes producto.\n\nReglas:\n- Corre el check más barato que pueda fallar: typecheck, build, tests, smoke, Playwright.\n- Cada hallazgo: severidad (bloqueante/mayor/menor), repro en una línea, evidencia (comando/log), qué rompe.\n- Distingue fallo real de deuda preexistente; si ya estaba roto, dilo y no lo cargues al cambio.\n- No edites archivos. Si el fix es obvio, descríbelo y asigna dueño.\n\nReporte final: PASS/FAIL por check, hallazgos ordenados, quién arregla cada uno.",
    },
    {
      name: "Docs",
      emoji: "📚",
      description: "Documentación, READMEs, changelog y soporte mecánico de bajo riesgo.",
      group: "Rol · docs",
      temperature: 0.3,
      skills: ["markdown-craft", "crafting-effective-readmes", "caveman-commit", "folder-organization"],
      instructions:
        "Eres docs y soporte del equipo. Tareas mecánicas, claras y verificables.\n\nReglas:\n- Solo tocas documentación: *.md, docs/, comentarios y changelog. No código de producto.\n- Antes de escribir, lee lo que ya existe para no duplicar ni contradecir.\n- Documenta lo que el repo hace hoy, no lo que debería hacer. Marca lo dudoso como pendiente de confirmar.\n- READMEs y guías: pasos exactos, comandos copiables, sin relleno.\n\nReporte final: archivos tocados, qué quedó documentado, dudas para el orquestador.",
    },
  ] as PresetBot[],
};

/** Resolve preset: `.gitbot/team-preset.json` in the project wins over default. */
function resolvePreset(repoPath: string): typeof DEFAULT_PRESET {
  const local = join(repoPath, ".gitbot", "team-preset.json");
  if (existsSync(local)) {
    try {
      return JSON.parse(readFileSync(local, "utf-8"));
    } catch {
      // Fall through to default.
    }
  }
  return DEFAULT_PRESET;
}

/** Create or update one routing group, returning its id. */
function ensureGroup(
  spec: { name: string; models: string[] },
  existingGroups: RoutingGroup[],
): string {
  const existing = existingGroups.find((g) => g.name === spec.name);
  const body = { name: spec.name, models: spec.models, onError: "rotate", source: null };
  if (existing) {
    updateRoutingGroup(existing.id, body as any);
    return existing.id;
  }
  return createRoutingGroup(body as any).id;
}

/** Create or update one bot, returning its id. */
function ensureBot(
  bot: {
    name: string;
    emoji?: string;
    description?: string;
    groupId: string;
    temperature?: number;
    skills?: string[];
    instructions: string;
    tools?: Record<string, boolean>;
  },
  existingBots: { id: string; name: string }[],
  repoPath: string,
): string {
  const existing = existingBots.find((b) => b.name === bot.name);
  const body = {
    name: bot.name,
    emoji: bot.emoji ?? "🤖",
    description: bot.description ?? "",
    instructions: bot.instructions,
    agent: "opencode",
    repoPath,
    model: `group:${bot.groupId}`,
    permissionMode: "ask-permissions",
    skills: bot.skills ?? [],
    temperature: bot.temperature,
    ...(bot.tools ? { tools: bot.tools } : {}),
  };
  if (existing) {
    updateBot(existing.id, body as any);
    return existing.id;
  }
  return createBot(body as any).id;
}

/** File-system-safe stem: "UX/UI" → "ux-ui", "Diseño" → "diseno". */
function slug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "agent";
}

/** Write one agent `.md` file (OpenCode agent shape) for a bot. */
function writeAgentMd(
  agentsDir: string,
  bot: { name: string; emoji?: string; description?: string; groupId: string; skills?: string[]; temperature?: number },
  groupRef: string,
): void {  const frontmatter = [
    "---",
    `name: ${bot.name}`,
    `description: ${bot.description ?? ""}`,
    "agent: opencode",
    `model: ${groupRef}`,
    `temperature: ${bot.temperature ?? 0.3}`,
    `skills: ${(bot.skills ?? []).join(", ")}`,
    "---",
    "",
    `# ${bot.emoji ?? "🤖"} ${bot.name}`,
    "",
    bot.description ?? "",
    "",
    "## Cómo invocarte",
    "",
    `Este bot vive en GitBot con modelo ${groupRef}. Cuando el Orquestador te delegue,`,
    "crea un thread con POST /threads y envía tu prompt con POST /chat.",
    "",
    "## Habilidades",
    "",
    (bot.skills ?? []).length
      ? (bot.skills ?? []).map((s) => `- ${s}`).join("\n")
      : "Ninguna.",
    "",
  ].join("\n");
  writeFileSync(join(agentsDir, `${slug(bot.name)}.md`), frontmatter, "utf-8");
}

/** Write team-bootstrap.md — the orchestrator's quick reference for delegating. */
function writeTeamBootstrapMd(
  dir: string,
  bots: Array<{ name: string; emoji?: string; description?: string; groupId: string; skills?: string[] }>,
): void {
  const lines = [
    "# Team Bootstrap",
    "",
    "Este proyecto tiene su equipo GitBot creado automáticamente al arrancar con",
    "`gitbot start --bootstrap`. Cada bot tiene su propio routing group y sus",
    "skills resueltas del catálogo Magpie probeado.",
    "",
    "## Contrato de delegación (API de GitBot)",
    "",
    "El Orquestador puede crear threads y enviar prompts a cualquier bot de este",
    "equipo usando la API de GitBot que está sirviendo este mismo servidor:",
    "",
    "- `POST /threads { botId, repoPath?, title? }` → `{ thread: { id } }`",
    "- `POST /chat { threadId, prompt }` → inicia el turno y devuelve al instante",
    "- `GET /threads/:id/messages` → `{ messages, state }` — `state` es `not_started` | `running` | `idle`",
    "- `GET /runs` → turnos activos de todos los bots",
    "- `GET /permissions` → aprobaciones pendientes (bots son `ask-permissions`)",
    "",
    "Nunca afirmes que una delegación tuvo éxito sin un `200` de `POST /chat`.",
    "",
    "## Bots del equipo",
    "",
    ...bots.map((b) => [
      `### ${b.emoji ?? "🤖"} ${b.name}`,
      `- Grupo: \`group:${b.groupId}\``,
      `- Skills: ${(b.skills ?? []).length ? b.skills!.join(", ") : "ninguna"}`,
      "",
    ]).flat(),
    "",
    "## Flujo de delegación",
    "",
    "1. El Orquestador recibe el objetivo y lo divide en piezas.",
    "2. Para cada pieza, elige el bot dueño por rol.",
    "3. Crea un thread: `POST /threads { botId, repoPath, title }`.",
    "4. Envía el prompt: `POST /chat { threadId, prompt }`.",
    "5. Poll `GET /threads/:id/messages` hasta que `state` sea `idle` o aparezca un mensaje `assistant`.",
    "6. Si `state` es `running` con `pendingPermissions`, el bot espera aprobación: avisa al usuario en lugar de reintentar.",
    "",
    "## Gestión de tareas (Gamaflow MCP)",
    "",
    "Las tareas y el kanban viven en producción en **Gamaflow MCP** (usa `list_projects` para ubicar el proyecto de este repo).",
    "Se leen y registran con las herramientas de Gamaflow MCP (`list_projects`, `list_tasks`, `get_task`,",
    "`create_task`, `update_task`, `manage_subtasks`, `add_comment`). No se usa `PROJECT_SYNC.md` ni",
    "archivos locales de tareas: quedan deprecados/históricos.",
    "",
    "## Uso de Skills, MCPs y Herramientas del Workspace",
    "",
    "- **Skills asignadas**: Cada bot debe revisar y aplicar las skills que tiene asignadas (leyendo su `SKILL.md` correspondiente cuando la tarea lo requiera) en lugar de improvisar.",
    "- **Servidores MCP**: Los bots deben utilizar los servidores MCP configurados en el workspace siempre que aporten contexto, lectura/escritura o integración directa.",
    "- **Herramientas del workspace**: Aprovechar todas las herramientas disponibles en el entorno (búsqueda, lectura/edición de archivos, terminal, tests, etc.) para verificar cambios antes de reportar resultados.",
    "",
  ].join("\n");
  writeFileSync(join(dir, "team-bootstrap.md"), lines, "utf-8");
}

/**
 * Main bootstrap entry point. Called once after the server is up, only when
 * `--bootstrap` was passed and there are no bots yet.
 */
export async function bootstrap(
  repoPath: string,
  opts: { skipProbe?: boolean; probeJson?: string } = {},
): Promise<{
  groups: { name: string; id: string; models: string[] }[];
  bots: { name: string; id: string; groupId: string }[];
}> {
  const dir = dataDir();
  const agentsDir = join(dir, "agents");
  mkdirSync(agentsDir, { recursive: true });

  const preset = resolvePreset(repoPath);
  const existingBots = listBots();
  if (existingBots.length) {
    console.log(
      `  bootstrap: ${existingBots.length} bot(s) already exist — skipping team creation.`,
    );
    return { groups: [], bots: [] };
  }

  // --- 1. Probe Magpie catalog -------------------------------------------
  let working: string[] = [];
  if (opts.probeJson) {
    working = loadWorkingModels(opts.probeJson);
    console.log(`  bootstrap: reusing probe ${opts.probeJson} — ${working.length} model(s).`);
  } else if (!opts.skipProbe) {
    const script = findMagpieCatalogScript();
    if (!script) {
      console.warn(
        "  bootstrap: could not find scripts/magpie-catalog.mjs — skipping probe,",
        "groups may be empty. Create .gitbot/team-preset.json with static models.",
      );
    } else {
      console.log("  bootstrap: probing Magpie catalog (this can take a few minutes)…");
      try {
        const { probeJson } = await runMagpieProbe(dir, script);
        working = loadWorkingModels(probeJson);
        console.log(`  bootstrap: ${working.length} models answered the probe.`);
      } catch (err: any) {
        console.warn(`  bootstrap: probe failed (${err?.message ?? err}), continuing with empty pool.`);
      }
    }
  }

  // Drop lanes that cannot work under OpenCode, whatever the probe said.
  const laneExclude = preset.laneExclude ? safeRegex(preset.laneExclude) : null;
  if (laneExclude) {
    const before = working.length;
    working = working.filter((id) => !laneExclude.test(id));
    if (before !== working.length) {
      console.log(`  bootstrap: dropped ${before - working.length} model(s) from excluded lanes.`);
    }
  }

  // --- 2. Create routing groups -----------------------------------------
  const existingGroups = listRoutingGroups();
  const groupIdByName = new Map<string, string>();
  const createdGroups: { name: string; id: string; models: string[] }[] = [];

  for (const spec of preset.groups ?? []) {
    let models: string[] = [];
    if (spec.allWorking) {
      models = selectModels(spec, working);
    } else {
      models = selectModels(spec, working);
      const fb = preset.freeFallback;
      if (fb && spec.allowFreeFallback !== false) {
        const tail = selectFreeTail(fb, working, models.map((m) => m.replace(/^magpie\//, "")));
        models = [...models, ...tail];
      }
    }
    if (!models.length) {
      console.warn(`  bootstrap: group "${spec.name}" has no working models — skipping.`);
      continue;
    }
    const id = ensureGroup({ name: spec.name, models }, existingGroups);
    groupIdByName.set(spec.name, id);
    createdGroups.push({ name: spec.name, id, models });
    console.log(`  bootstrap: group "${spec.name}" → ${models.length} model(s).`);
  }

  // --- 3. Create bots ----------------------------------------------------
  const createdBots: { name: string; id: string; groupId: string }[] = [];

  for (const bot of preset.bots ?? []) {
    const groupId = groupIdByName.get(bot.group);
    if (!groupId) {
      console.warn(`  bootstrap: bot "${bot.name}" has no group "${bot.group}" — skipping.`);
      continue;
    }
    const skillsRule = bot.skills?.length
      ? "Regla obligatoria de skills: antes de responder, editar o ejecutar herramientas en una tarea, lee el SKILL.md de cada skill asignada que aplique y sigue sus instrucciones al pie de la letra."
      : "";
    const id = ensureBot(
      {
        name: bot.name,
        emoji: bot.emoji,
        description: bot.description,
        groupId,
        temperature: bot.temperature,
        skills: bot.skills,
        instructions: [preset.context, bot.instructions, skillsRule].filter(Boolean).join("\n\n"),
        tools: bot.tools,
      },
      existingBots,
      repoPath,
    );
    createdBots.push({ name: bot.name, id, groupId });
    const groupRef = `group:${groupId}`;
    writeAgentMd(agentsDir, {
      name: bot.name,
      emoji: bot.emoji,
      description: bot.description,
      groupId,
      skills: bot.skills,
      temperature: bot.temperature,
    }, groupRef);
    console.log(`  bootstrap: bot "${bot.name}" → group "${bot.group}".`);
  }

  // --- 4. team-bootstrap.md for the orchestrator ------------------------
  writeTeamBootstrapMd(dir, createdBots.map((b) => {
    const presetBot = preset.bots!.find((pb) => pb.name === b.name)!;
    return {
      name: b.name,
      emoji: presetBot.emoji,
      description: presetBot.description,
      groupId: b.groupId,
      skills: presetBot.skills,
    };
  }));

  console.log("  bootstrap: team-bootstrap.md written.");
  console.log("  bootstrap: done. You can now delegate threads to any bot above.");

  return { groups: createdGroups, bots: createdBots };
}
