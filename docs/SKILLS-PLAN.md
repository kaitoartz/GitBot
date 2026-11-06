# Plan: bots con skills (no sólo texto)

Hoy un bot de GitBot es **texto plano**: `instructions` entra al system prompt y nada más. Los agentes
OA originales de BounceFinder tienen más cosas que se perdieron al convertirlos en bots, y las skills
del proyecto están muertas: ningún agente ni bot las referencia.

Este documento es el contrato de trabajo de la fase. Complementa [ROUTING-PLAN.md](ROUTING-PLAN.md)
(los grupos por rol ya asignados) y [API.md](API.md).

---

## 1. Qué hay hoy (verificado en disco)

| Pieza | Ruta | Estado |
|---|---|---|
| Agentes OA (10) | `~/.config/opencode/agent/oa-*.md` | Vivos, con frontmatter `description` / `mode: subagent` / `model` / `temperature` / `tools` |
| Skills del proyecto | `<repo>/.agents/skills/*/SKILL.md` (38) | Frontmatter `name`, `description`, `user_invocable`, `preamble-tier`. **Nadie las usa** |
| Skills OpenAgentic | `<repo>/.agents/modules/openagentic/skills/` (72) + `SKILLS_MANIFEST.json` | Igual: manifiesto con `name` / `path` / `hasSkillMd`, sin consumidor |
| Bots de GitBot | `~/.gitbot/bots.json` | Sólo `instructions` (texto), `model`, `permissionMode`, `agent` |
| Magpie dashboard | `http://127.0.0.1:3430` | Panel web con auth (key que imprime `magpie web`). Gateway de modelos es `:3425/v1` |

**Lo que se pierde al pasar de agente OA a bot:**

1. `tools` — `oa-qa` declara `write: false` / `edit: false`: no puede tocar código. Nuestro bot `oa-qa` sí puede.
2. `temperature` — `oa-qa` 0.2, `oa-coder` 0.3: un QA determinista y un coder más suelto.
3. Skills — 110 archivos `SKILL.md` con procedimientos reales (QA de juego, balance, build, review)
   que hoy ningún bot lee.

---

## 2. Diseño

### Fase A — Registro de skills (sin UI)

`src/skills.ts`: escanea raíces conocidas y arma un índice en memoria con caché por `mtime`.

- Raíces: `<repoPath>/.agents/skills`, `<repoPath>/.agents/modules/openagentic/skills`,
  `<repoPath>/.claude/skills`, `~/.agents/skills`, `~/.claude/skills`, `~/.config/opencode/skill`.
- Lee el frontmatter de `SKILL.md` (`name`, `description`, `user_invocable`); si falta, usa el nombre de carpeta.
- Dedup por nombre: gana la raíz más cercana al repo del hilo.
- `GET /skills?repoPath=` → `{ skills: [{ id, name, description, path, source }] }`.
- Sin red. Si una raíz no existe, se ignora en silencio.

### Fase B — Adjuntar skills a un bot

- `Bot.skills?: string[]` con ids `"<source>:<name>"` (una ruta rota se muestra como `missing`, no rompe el turno).
- Inyección **universal** en `botSystemPrompt` (`src/bot-prompt.ts`): sección `SKILLS DISPONIBLES` con
  `name — description` y la ruta del `SKILL.md`, más la regla "antes de una tarea que matchee una skill,
  leé su SKILL.md completo; no improvises el procedimiento".
- Se inyecta **sólo el índice** (nombre + descripción, ~40 tokens por skill), nunca el cuerpo: el agente
  lee el archivo cuando lo necesita. Funciona igual en `opencode`, `claude-code` y `codex`, porque es prompt.
- UI: pestaña **Skills** en el formulario del bot — buscador, multi-select con descripción, contador.

### Fase C — Importar la definición de un agente OA

El atajo real: no reescribir instrucciones a mano, traer las que ya existen.

- `POST /bots/import-agent` con `{ name: "oa-coder", repoPath? }` → lee
  `~/.config/opencode/agent/<name>.md`, separa frontmatter y body, y crea/actualiza el bot:
  `instructions` = body, `description` = frontmatter, `temperature`, `tools`.
- `Bot.temperature` / `Bot.tools` se aplican al abrir la sesión. Si el SDK 1.19.3 no acepta overrides
  por prompt, el server escribe `~/.config/opencode/agent/gitbot-<botId>.md` al arrancar y referencia ese
  nombre: mismo efecto, un archivo por bot.
- Ganancia inmediata: `oa-qa` deja de poder escribir código, sin depender de que el modelo obedezca.

### Fase D — Magpie como fuente (spike, no construir todavía)

`:3430` es el **dashboard** de Magpie, no una API de skills: pide la key que imprime `magpie web`.
Antes de cablear nada, verificar si expone un registry de skills (`/skills`, `/api/skills`) o si sólo
sirve para modelos/imagen. Si no expone nada, el registry local de la Fase A es la fuente y Magpie
sólo aporta modelos. No guardar la key en `bots.json` ni en logs.

---

## 3. Decisiones (resueltas al implementar)

1. **Skills por bot**, no por workspace. `instructions` ya es por bot y el bot es la unidad que se
   comparte; el workspace queda como default sugerido al crear hilos nuevos.
2. **Referenciar la ruta**, nunca copiar. El índice lleva la ruta absoluta del `SKILL.md`; copiar
   duplicaría las carpetas y rompería los preámbulos bash que apuntan a `.claude/skills/...`.
3. **Una skill no eleva permisos**: el prompt lo dice explícitamente y, técnicamente, una skill es un
   archivo que el agente lee — no toca `tools`, `temperature` ni el `permissionMode`. Los permisos
   siguen viniendo del bot y del modo de la sesión.

## 4. Aceptación

- `GET /skills` lista las skills de BounceFinder con nombre y descripción.
- Un bot con 3 skills adjuntas arranca un turno y el system prompt trae el índice (verificable con el
  evento `user_prompt` o el transcript de OpenCode).
- Importar `oa-qa` produce un bot con `tools.write = false` y el turno se niega a editar.
- Un bot sin skills se comporta exactamente como hoy.

---

## 5. Estado de implementación (2026-10-28)

Las cuatro fases están hechas, con dos hallazgos que cambian cómo se lee la aceptación.

| Fase | Archivos | Estado |
|---|---|---|
| A — registry | `src/skills.ts`, `GET /skills` | Hecho. 217 skills en BounceFinder (109 sólo con las raíces de la máquina), caché por `mtime`, dedup por nombre |
| B — skills en el bot | `Bot.skills`, `botSystemPrompt`, pestaña Skills | Hecho. Índice de ~2.3 KB con 3 skills; el cuerpo nunca se inyecta |
| C — importar agente | `src/agent-defs.ts`, `POST /bots/import-agent`, `GET /agents/definitions` | Hecho. 4 bots re-importados conservando su routing group |
| D — Magpie | spike | Cerrado: `:3430` responde 401 en todo (`/`, `/skills`, `/api/skills`, `/health`) |

## 6. Corrección: Magpie sí tiene un registry de skills (y es la fuente)

La Fase D cerró con "Magpie sólo aporta modelos". Eso era cierto **del dashboard HTTP** (`:3430`
responde 401 en todo sin la cookie/key) y falso **de Magpie**: `magpie library` mantiene las skills
instaladas en la máquina y las escribe en cada agente.

```
~/.config/magpie/library/skills/<name>/SKILL.md      # la biblioteca (112 skills)
~/.config/magpie/library.json                        # skills[]: { name, source, agents[], from }
```

`~/.agents/skills` (112) es la **copia** que Magpie escribió para el agente `agy`. Leer la copia es
leer algo derivado: puede quedar viejo o incompleto. Por eso `~/.config/magpie/library/skills` es
ahora una raíz de primera clase, **antes** de las copias por agente:

| Prioridad | Raíz | Ejemplo |
|---|---|---|
| 1 | `<repo>/.agents/skills` | 40 en BounceFinder |
| 2 | `<repo>/.agents/modules/openagentic/skills` | 71 |
| 3 | `<repo>/.claude/skills` | — |
| 4 | `~/.config/magpie/library/skills` | 112 |
| 5 | `~/.agents/skills` | 111 |
| 6 | `~/.claude/skills`, `~/.config/opencode/skill` | — |

Efecto: instalar una skill en Magpie la deja visible en GitBot en la siguiente lectura, sin `sync`,
sin reiniciar y sin tocar `bots.json`. **No hay paso manual.** El refresco no es un cron: `GET
/skills` vuelve a leer los directorios cada vez; la caché por `mtime` sólo evita re-parsear un
`SKILL.md` que no cambió. Verificado en `scripts/smoke-skills-live.mjs` (instalar → aparece, editar →
cambia la descripción, desinstalar → desaparece).

`library.json` se usa además como procedencia: cada skill trae `origin` ("owner/repo") cuando Magpie
lo sabe.

## 7. El workspace se reconoce solo

`gitbot start` corre **dentro** de un workspace, así que ese directorio es el contexto natural. Antes,
`GET /skills` sin `repoPath` devolvía sólo las raíces de la máquina: un módulo como OpenAgentic, que
vive en el repo y no es global, no aparecía. Ahora:

- `GET /skills` sin `repoPath` usa el directorio donde arrancó el server (`fromWorkspace: true`) y
  devuelve `roots` con el conteo real de cada una.
- Lo mismo para `GET /agents/definitions` y `POST /bots/import-agent`: los agentes de proyecto
  (`<repo>/.agents/modules/openagentic/agents/<team>/*.md`, 86 en BounceFinder) se importan como
  bots, con `tools: Read, Glob, Grep` convertido a `allowedTools`.
- La UI muestra la carpeta efectiva, chips por origen con su conteo y un botón **Refresh**; con un
  origen elegido, "Add all N" mete las 71 de OpenAgentic de una vez.

Un `model: sonnet` (alias del harness, no `provider/model`) se descarta al importar: no significa
nada para el routing de GitBot.

### Hallazgo 1 — `temperature` no se puede aplicar en caliente

`SessionPromptAsync` no acepta `temperature` (sólo `AgentConfig`), y el server v1 **no registra** un
agente añadido por `PATCH /config`: responde 200 y después lo rechaza con `UnknownError` al usarlo.
Los agentes se leen de `~/.config/opencode/agent/` al arrancar. Por eso:

- el import escribe `gitbot-<botId>.md` en esa carpeta (sólo si el contenido cambia);
- el turno usa ese agente **sólo si `GET /agent` lo lista**; si no, corre con el default del modelo y
  deja un warning en el log (una vez por bot, no por turno);
- borrar el bot o vaciar su `temperature` borra el archivo.

Consecuencia práctica: el `temperature` de los bots importados aplica desde el próximo arranque de
OpenCode. Queda como tarea `GIT-BOTS-SKILLS-5`.

### Hallazgo 2 — `write:false` no cierra el shell

`oa-qa` declara `write: false` / `edit: false` y **no** `bash: false`. Con los switches aplicados, el
modelo no pudo usar `write`/`edit`… y escribió el archivo con `bash` igual. Verificado en vivo:
`probe.txt` se creó por shell. Control: con `bash`, `write` y `edit` en false no se creó nada.

Decisión: se importa **exactamente lo que el agente declara**, sin inventar política. Apagar `bash`
le quitaría a QA la capacidad de compilar, que es su trabajo. La UI avisa del hueco y permite apagar
`bash` a mano; la política queda como `GIT-BOTS-SKILLS-4`.

---

## 4. Aceptación

- `GET /skills` lista las skills de BounceFinder con nombre y descripción.
- Un bot con 3 skills adjuntas arranca un turno y el system prompt trae el índice (verificable con el
  evento `user_prompt` o el transcript de OpenCode).
- Importar `oa-qa` produce un bot con `tools.write = false` y el turno se niega a editar.
- Un bot sin skills se comporta exactamente como hoy.
