# Changelog — fork local

Cambios de este fork sobre `gitbot-hq/GitBot` 0.0.9. El upstream no se toca: `main` queda como espejo.

## [Unreleased] — rama `feat/panel`

### Fase 0 — Higiene y línea base

**Agregado**

- `npm run typecheck` (`tsc --noEmit`) y `npm run check` (`typecheck` + `build:ui`).
- `docs/DEV.md`: ciclo de trabajo, versiones pinneadas, datos/backups, reglas del fork, problemas comunes.
- `docs/MASTERPLAN.md` corregido con los hallazgos de los spikes S0/S2.
- `scripts/spikes/opencode-events.mjs`: vuelca eventos crudos del server de OpenCode a `.spike-opencode/` (ignorado por git) para inspeccionar tokens, partes y subagentes sin pasar por la UI.

**Corregido**

- Arranque del server de OpenCode en Windows: el SDK lanzaba un `spawn("opencode")` pelado, que falla con `ENOENT` cuando `opencode` es un shim `.cmd`, y además ahora apunta a la CLI 2.x (API incompatible). GitBot resuelve un binario **1.x** (`GITBOT_OPENCODE_BIN`, o los `opencode` del PATH resolviendo el `.cmd` a su `.exe`, descartando 2.x) y lo arranca él mismo. Nuevo `GITBOT_OPENCODE_URL` para mover el server (default `http://127.0.0.1:4096`).

**Notas**

- El server v1 en uso es 1.19.3; la CLI v2.0.29 del PATH no es compatible y no debe usarse.
- `variant` (razonamiento por mensaje) sí existe en el body de `promptAsync` del server v1 aunque el SDK 1.2.15 no lo tipe; Fase 4 lo aprovecha.

### Fase 1 — Tokens, costo y contexto

**Agregado**

- `src/usage.ts`: normalizador de uso, caché de límites de contexto (`config.providers()` al arrancar) y acumulado en dos capas — histórico sembrado por hilo desde `session.messages` (una vez por proceso; reiniciar no lo pierde) + deltas en vivo por sesión, con dedupe por `messageID` y exclusión de solapes al sembrar a mitad de turno.
- Evento SSE `usage` (scope `turn` al llegar el snapshot real por mensaje; scope `session` al cerrar el turno, con total combinado y ventana resuelta).
- `GET /threads/:id/usage`: reporte de uso del hilo, `null` para agentes que no son OpenCode.
- UI: `ui/app/components/usage-bar.tsx` — barra fina sobre el composer con `contexto % · used/limit` coloreada por umbral (verde <60%, ámbar <85%, rojo ≥85%), costo del turno y del hilo, tokens in/out, y desglose expandible (input, output, reasoning, cache read/write, costos).
- `scripts/smoke-usage.mjs`: smoke test end-to-end del pipeline con un turno real.

**Notas**

- Los tokens no llegan en streaming: OpenCode abre cada mensaje con un snapshot en cero y entrega los reales en step-finish; el snapshot en cero no se emite y el real pasa exactamente una vez.
- La ventana de contexto es el footprint del último mensaje assistant (`input + cacheRead + cacheWrite`), no el sumatorio de turnos: cada turno relee el cache y el sumatorio no representa el estado de la ventana.
- El costo refleja lo reporte el proveedor; varios devuelven `0`.

### Fase 2 — Adjuntar archivos

**Agregado**

- `src/attachments.ts`: validación y normalización de adjuntos antes de arrancar el turno. `kind:"path"` → mención `@ruta` en el texto (OpenCode la resuelve); `kind:"image"` → `FilePartInput` real con data URL. Solo imágenes y PDF, 10 MB, rutas confinadas al repo.
- `GET /files/search?repoPath=&q=` (búsqueda difusa vía `client.find.files`) y `GET /models/capabilities?model=` (imagen/PDF/variantes/límites).
- UI del composer: clip, drag-drop, paste de imágenes, chips con nombre/tamaño/quitar y autocomplete `@` con teclado. El clip se deshabilita si el modelo no declara imagen ni PDF.
- Burbujas e historial renderizan los adjuntos (`image_url` / `file`), releídos del transcript de OpenCode.
- `scripts/spikes/opencode-file-parts.mjs` (S1), `scripts/attachments.test.mjs`, `ui/scripts/attachments.test.mjs` y `scripts/smoke-attachments.mjs`.

**Notas**

- `FilePartInput` exige `url`; `source` sin `url` da 400 y una ruta Windows pelada cuelga el turno. El server siempre arma el data URL.
- El evento `user_prompt` lleva metadatos, nunca los bytes: los adjuntos viven en memoria del store durante el turno.
- Con un turno corriendo, adjuntar pide esperar: la cola sigue siendo solo texto y no debe perder archivos en silencio.

### Corregido

- **Thinking infinito tras responder (R7).** El turno nunca recibía `done` cuando se perdía `session.idle` en el stream global de eventos (no hay replay). Ahora `GET /sessions/:id/status` reconcilia contra `session.status` de OpenCode: si el server dice idle, cierra el turno (`usage` + `done`) al instante. La UI además sondea ese endpoint cada 4 s mientras cree que hay un turno vivo. Nunca reconcilia turnos de menos de 5 s ni turnos esperando aprobación.

### Fase 3 - Subagentes en vivo

**Agregado**

- `src/start-opencode.ts`: vínculo exacto `task` → sesión hija usando `state.metadata.sessionId` (S3). Evento SSE `subagent` con `started` / `finished` / `error`, agente y título. `assistant`, `tool_use` y `usage` de hijos llevan `parent_tool_use_id` real.
- Uso del hijo: suma al total del turno, no a la ventana de contexto del padre. El evento `usage` del hijo lleva `parent_tool_use_id`.
- Historial: el `tool_use` de un `task` incluye `tool_use_id` y `subagent { childSessionId, agent, title, status }`; el transcript se lee por `GET /sessions/:child/history`.
- UI: tarjeta colapsable por subagente (estado con color, texto y tools en vivo, costo/tokens) y panel lateral "View transcript". En hilos reabiertos las tarjetas salen del historial.
- `scripts/smoke-subagents.mjs` (10 checks).

**Notas**

- Nada nuevo se persiste: todo se reconstruye desde OpenCode.
- `ReasoningPart` plegable quedó fuera de alcance (opcional del plan).

### Fase 4 - Razonamiento por mensaje\n\n**Agregado**\n\n- Backend: `POST /chat` acepta `variant` (OpenCode). Se valida contra las variantes que declara el modelo (`400` con la lista si no existe), vive en `SessionStore` y se envía en `promptAsync` sólo si el modelo lo declara. Aplica por mensaje: omitirlo o `null` vuelve al default.\n- `GET /sessions/:id/config` expone `variant`; el evento `user_prompt` lo incluye.\n- UI: selector \"Thinking\" junto a permisos, visible sólo si el modelo declara variantes. Etiqueta \"aplica al próximo mensaje\"; con turno corriendo ofrece \"Restart this turn with …\" (aborta y relanza el mismo prompt, attachments incluidos). La variante activa se muestra en la cabecera.\n- `scripts/smoke-variant.mjs` (13 checks) y `scripts/spikes/opencode-variant.mjs`.\n\n**Notas**\n\n- S4: el hijo de un `task` hereda la variante del padre.\n- Perfiles (`rapido`, `normal`, …) no implementados: no hay config de workspace que los declare; sin variantes el selector no aparece y todo queda como antes.\n\n### Mensajes: editar y rebobinar (OpenCode)\n\n**Agregado**\n\n- `GET /threads/:id/messages` incluye el `id` del mensaje de OpenCode.\n- `POST /threads/:id/revert` deja un corte en staging; `POST /threads/:id/unrevert` lo cancela. El siguiente prompt confirma el corte: elimina el mensaje objetivo y todo lo posterior, y revierte los cambios de archivos desde ese punto.\n- UI: acciones **Edit & rewind** y **Rewind to here** en los mensajes del usuario, con confirmación. `Edit` convierte la burbuja en un input en su lugar (Enter envía, Shift+Enter salto de línea, Esc cancela); `Rewind` corta y deja el composer listo para escribir de cero. Salir del hilo o desmontar el chat cancela un corte sin confirmar.\n- Solo OpenCode. Un turno corriendo bloquea el corte con `409`.\n\n### Grupos dinámicos por provider (source-driven)

**Agregado**

- `RoutingGroup.source: { provider, include?, exclude?, onlyFree? }` y `sourceStatus: { at, count, error? }` en `src/routing.ts`. Un grupo con `source` es dinámico: `models[]` lo puebla el servidor desde el catálogo vivo del provider (`/v1/models`), no el editor a mano.
- `catalogModelRefs(provider, filter)` en `src/model-catalog.ts`: arma refs `provider/model` filtrados (include/exclude regex case-insensitive, onlyFree). Regex malas se ignoran, no rompen el guardado.
- `refreshGroupFromSource` / `refreshAllDynamicGroups` en `src/routing.ts`: repueblan grupos dinámicos en paralelo; si el gateway cae, dejan el último snapshot intacto (nunca vacían el grupo mid-turno) y registran el fallo en `sourceStatus.error`.
- `POST /routing-groups/:id/refresh`: re-sincroniza un grupo dinámico. Estáticos responden `refreshed: false, reason: "not_dynamic"`; outage del gateway responde `502` con el error y conserva el snapshot.
- POST/PATCH aceptan `source` (puebla `models` desde el catálogo + skipea `unknownModelRefs` porque los refs vienen del propio catálogo). `source: null` vuelve a estático con el snapshot actual.
- Auto-refresh al arrancar el server + timer periódico (default 10 min, `GITBOT_DYNAMIC_REFRESH_MS=0` apaga el timer; el startup siempre corre). `server.ts`.
- UI: toggle "Pull models from the provider catalog (dynamic)" en `routing-group-editor.tsx`. Marcado → campos provider/include/exclude/onlyFree + botón "Refresh now" + badge `sourceStatus`. Desmarcado → editor manual con el snapshot actual. `api.ts` gana `GroupSource`, `refreshRoutingGroup`.
- `rg_todos` recreado dinámico: `source: { provider: "magpie", exclude: "pre-mock_new_gateway_session_affinity" }`, 332 modelos. Bot A apunta a `group:rg_todos`. `rg_prueba` intacto.

**Notas**

- **Motivación:** el `rg_todos` escrito a mano tenía 4 ids inválidos (`auto/tongyi-skynet-llm-fd` no existe en el gateway; el correcto es `qwen/tongyi-skynet-llm-fd`). El primero disparaba el error `magpie knows no model "group/auto-tongyi-skynet-llm-fd"` en cada primer turno. Con source-driven los ids siempre vienen del catálogo vivo → cero inválidos.
- `resolveModelTarget` sigue síncrono: el hot path del turno (`start-opencode.ts`) no se toca. El snapshot poblado vive en `models[]` como un grupo estático más.
- No confundir con la "Fase 5 (opcional)" del MASTERPLAN (orquestador): esta es la Fase 5 del routing plan. Ambas coexisten.

### Perfiles curados: sub-provider × costo (Fase 5B)

**Agregado**

- `GroupSource.subProviders` (+ `CatalogFilter.subProviders`): filtra por carril interno del gateway (primer segmento del id: `auto`, `alibabacloud`, `qwen`, …), exacto y case-insensitive.
- `src/model-catalog.ts`: `subProviderOf`, `isFreeModelID` (la regex de free, compartida) y `catalogBreakdown(provider)` → carriles con `total`/`free`/`sample`.
- `src/routing.ts`: `profileName` y `upsertProfileGroup` — crean o re-sincronizan el grupo dinámico de un carril × tier.
- `GET /models/catalog/subproviders?provider=magpie`: breakdown del catálogo vivo por carril.
- `POST /routing-groups/profiles`: bulk idempotente `{ provider?, subProviders?, tiers?, include?, exclude?, namePrefix? }` → un grupo dinámico por carril × tier. `skipped` explica por qué un carril no generó grupo (`no_models`). `exclude` default `pre-mock`.
- UI: chips de carril en el editor dinámico (con conteos y preview "los filtros matchean N de M modelos") y diálogo **Curated profiles** en la pestaña Model (`routing-profiles-dialog.tsx`), con el conteo de grupos a crear en el botón.
- Perfiles creados en esta máquina: `Magpie auto · free` (6), `Magpie auto · all` (51), `Magpie alibabacloud · all` (67), `Magpie qwen · all` (23), `Magpie openrouter · free` (3), `Magpie openrouter · all` (24), `Magpie commandcode · all` (24), `Magpie nvidia · all` (18).

**Notas**

- `rg_todos` (330 modelos, todos los carriles) sigue existiendo como red de seguridad; los perfiles son los grupos que conviene usar de verdad: chicos, homogéneos y sin `pre-mock_*`.
- El carril `dsh-free-inseguro-prompts-no-privados` queda fuera de los perfiles a propósito (carril público/anónimo, ver `AGENTS.md` global).
- Los perfiles son grupos dinámicos comunes: el startup-refresh y el timer de 10 min los re-sincronizan igual que a `rg_todos`.

### Perfiles por rol (Fase 5C)

**Agregado**

- Cinco grupos estáticos ordenados por calidad, uno por rol: `Rol · orquestador` (8 modelos), `Rol · coder` (7), `Rol · docs` (7), `Rol · qa` (6), `Rol · diseño` (6). Armados cruzando el catálogo con `/models/capabilities` (contexto, salida máxima, imagen, reasoning, cantidad de variantes) y filtrando a ids que OpenCode reconoce.
  - `docs` es el barato: flash-lite primero, free al final. `coder` arranca por modelos code-tuned (`kimi-k2.7-code`, `Qwen3-Coder-Next`, `qwen3-coder-flash`, `Devstral-2`). `orquestador` y `diseño` arrancan por frontier con contexto de 1M y variantes de razonamiento.
- Bots nuevos: `oa-orquestador`, `oa-coder`, `oa-docs`, `oa-qa`, `oa-designer`, cada uno con su grupo y su rol en `instructions`. El bot existente "Orquestador Caveman" pasa a `Rol · orquestador`; "A" sigue en `rg_todos`.

**Notas**

- `/v1/models` de Magpie lista ids que OpenCode rechaza (`Model not found`): el carril `commandcode` completo (incluye `claude-opus-5-5`, `gpt-5.3-codex`). `GET /models/capabilities` lo marca como `known:false`. Los perfiles por rol se armaron con `known:true`; queda pendiente como GIT-ROUTING-6 filtrar los grupos dinámicos por el registro de OpenCode.

### Bots con skills (Fase 6)

**Agregado**

- `src/skills.ts` + `GET /skills?repoPath=`: índice de las skills en disco (nombre, descripción, ruta del `SKILL.md`, raíz de origen). Escanea `<repo>/.agents/skills`, `<repo>/.agents/modules/openagentic/skills` (+ su `SKILLS_MANIFEST.json`), `<repo>/.claude/skills`, `~/.agents/skills`, `~/.claude/skills` y `~/.config/opencode/skill`; frontmatter tolerante (banner antes del `---`, `description` en bloque `>`/`|`), caché por `mtime` y dedup por nombre con la raíz más cercana al repo ganando. Medido: 217 en BounceFinder, 109 con sólo las raíces de la máquina.
- `Bot.skills: string[]` y sección `SKILLS DISPONIBLES` en `botSystemPrompt`: índice de ~40 tokens por skill más la regla de leer el `SKILL.md` antes de improvisar. El cuerpo nunca se inyecta, así que funciona igual en OpenCode, Claude Code y Codex. Un id que ya no existe sale como `unavailable` sin romper el turno.
- UI: pestaña **Skills** en el bot form (buscador, multi-select, seleccionadas primero, contador).
- `src/agent-defs.ts` + `POST /bots/import-agent` + `GET /agents/definitions`: importa `~/.config/opencode/agent/<name>.md` como bot, con `instructions` (body), `description`, `temperature`, `tools` y `agentSource`. Re-importar actualiza el bot que ya existe en vez de crear un gemelo, y conserva su `model` (routing group).
- `Bot.temperature` y `Bot.tools`: el `temperature` se aplica escribiendo `~/.config/opencode/agent/gitbot-<botId>.md` y usando ese agente; los `tools` se suman al mapa de tools por mensaje, junto a `allowedTools`/`disallowedTools`.
- UI: diálogo "Import an agent…", campo Temperature y chips de tool switches editables.
- `scripts/smoke-skills.mjs` y `scripts/smoke-bot-prompt.mjs`: verifican el índice, el parseo de definiciones y el prompt resultante sin arrancar el server.

**Cambiado**

- `oa-qa`, `oa-coder`, `oa-docs` y `oa-designer` re-importados sobre los bots existentes: `oa-qa` queda con `temperature 0.2` y `write/edit: false`, `oa-designer` con `0.5` y los mismos switches, `oa-coder` con `0.3` y edición intacta. Sus routing groups no se tocaron.
- `presetSystemPrompt` también arma prompt cuando el bot tiene skills y no tiene `instructions`.

**Notas**

- `temperature` no se puede aplicar en caliente: `promptAsync` no lo acepta y el server v1 no registra un agente añadido por `PATCH /config` (200 y después `UnknownError`). Los agentes se leen al arrancar, así que el valor aplica desde el próximo arranque de OpenCode; hasta entonces el turno corre con el default y el server avisa una vez por bot. Ver `GIT-BOTS-SKILLS-5`.
- `write:false` no cierra el shell: `oa-qa` escribió un archivo con `bash` en la prueba en vivo, porque su definición no apaga `bash`. Con `bash` también en false no se creó nada. Se importa lo que el agente declara; la política queda en `GIT-BOTS-SKILLS-4`.
- Magpie `:3430` responde 401 en todo (`/`, `/skills`, `/api/skills`, `/health`): sin la key de `magpie web` no hay nada que sondear, y no se guardó ninguna. El registry local es la fuente.

### Skills desde Magpie y desde el workspace (Fase 6B)

**Agregado**

- `~/.config/magpie/library/skills` como raíz de skills, **antes** de las copias por agente: `~/.agents/skills` es lo que Magpie escribió para `agy`, no la verdad. Instalar una skill en Magpie la deja visible en GitBot en la siguiente lectura, sin `sync`, sin reiniciar y sin tocar `bots.json`; la caché por `mtime` sólo evita re-parsear un `SKILL.md` sin cambios. `library.json` aporta `origin` ("owner/repo") a cada entrada.
- `GET /skills` sin `repoPath` cae al directorio donde arrancó el server (`fromWorkspace`) y devuelve `roots` con el conteo real de cada raíz. Un módulo de proyecto como OpenAgentic, que no es global, aparece sin escribir rutas.
- `GET /agents/definitions` y `POST /bots/import-agent` aceptan `repoPath` y buscan primero en el workspace: `<repo>/.agents/modules/openagentic/agents/<team>/*.md` (86 agentes en BounceFinder), `<repo>/.agents/agents`, `<repo>/.claude/agents`. El frontmatter estilo Claude se traduce: `tools: Read, Glob, Grep` → `allowedTools`, y un `model` que no sea `provider/model` (`sonnet`) se descarta.
- UI: la pestaña Skills muestra la carpeta efectiva, chips por origen con su conteo, botón **Refresh** y **Add all N** para el origen elegido (las 71 de OpenAgentic de una vez). El diálogo de import muestra de qué carpeta salió cada definición y cuántas tools permite.
- `scripts/smoke-skills-live.mjs`: instalar, editar y desinstalar una skill en un repo temporal y comprobar que la siguiente llamada ya lo refleja.

**Corregido**

- `GIT-BOTS-SKILLS-3` cerraba con "Magpie sólo aporta modelos". Vale para el dashboard HTTP (`:3430`, 401 sin la key), no para Magpie: `magpie library` mantiene las skills instaladas y es la fuente real.
- Los `gitbot-<botId>.md` que el server escribe para un `temperature` ya no aparecen como agentes importables.

### Turnos que no terminaban nunca y estado real en la barra (Fase 6C)

**Corregido**

- **El event stream de OpenCode moría en silencio.** `/event` es una sola conexión que puede *terminar sin error* (reinicio del server, socket caído). El `for await` terminaba, `startEventStream` devolvía, y a partir de ahí GitBot no volvía a ver `session.idle`, `session.error` ni `session.retry` en toda la vida del proceso: cualquier turno posterior quedaba `running` para siempre. Es la causa real del "thinking loop" que se veía como si Magpie se hubiera cruzado. Ahora se re-suscribe a los 2 s (antes sólo reconectaba si el stream *lanzaba*), con guarda por directorio para no duplicar el loop.
- **Un retry de OpenCode que no puede funcionar ya no se espera.** `session.status` con `type:"retry"` se registra por turno. Si el mensaje dice que la ruta está muerta (`no longer supported`, `please migrate`, `unsupported client` → ahora `model`; `no active free usage`, `add balance`, `buy a plan` → ahora `quota`, porque llegan como HTTP 400 y se clasificaban `fatal`), escala de inmediato; cualquier otro retry escala a los 4 intentos o 90 s. Escalar rota el grupo y, si el grupo no puede avanzar, cierra el turno con la razón real.
- **Abortar para rotar ya no cierra el turno como éxito.** Un prompt enviado a una sesión que sigue reintentando se guarda y **nunca se responde** (verificado en 1.19.3), así que la recuperación aborta primero. Ese abort emite su propio `idle`, que cerraba el turno con `done` y una respuesta vacía: ahora se ignora hasta que el turno de reemplazo arranca (`recoverUntil`). El mismo problema existía al rotar tras un error de stream, y también está cubierto.
- **Watchdog de turnos.** Cada 15 s se contrastan contra `session.status` los turnos que llevan más de 20 s en `running`; sesión idle o ausente → se finaliza. Es el piso para un bot trabajando en segundo plano, donde nadie está polleando `/sessions/:id/status`.

**Agregado**

- `GET /runs`: `{ runs: [{ botId, threadId, activity, retry, startedAt }] }` con los bots que tienen un turno en vuelo. `emitEvent` deriva la frase de actividad (`Thinking…`, `Running <Tool>…`, `Retrying…`, `Waiting for your approval…`) y la guarda en el store, así que el server sabe qué hace cada bot aunque ningún cliente esté mirando ese hilo.
- La barra lateral muestra el estado real de **todos** los bots (antes sólo el seleccionado; el resto decía "Idle" aunque estuvieran trabajando). Pollea `/runs` cada 3 s, el chat del bot abierto sigue mandando, y la clase `.live` y la actividad del mascot se aplican a cualquiera que trabaje.
- El chat dice `Retrying…` cuando el proveedor está reintentando, en vez de un "Thinking…" que no resuelve.
- `scripts/classify-error.test.mjs`: fija la clasificación de los dos casos que causaban el cuelgue (cliente retirado → `model`, cuenta sin saldo en un 400 → `quota`) y comprueba que un 400 malformado sigue siendo `fatal`.

**Verificado**

- `oa-qa` end-to-end: `gemini-3.5-flash` (cliente retirado) → `aerolink/gpt-5.6-luna` (sin saldo) → `auto/qwen3.7-flash` (cuota) → `deepseek-v4-pro` (cuota) → `minimax-m3.1-flash:free` **respondió** y el turno cerró con `done`. Antes: `running` indefinido y `{"type":"retry"}` en `session.status` sin que GitBot lo mirara.

### Pendiente

- Aceptación manual de la barra de uso en el navegador (colores, conectividad en vivo).
- Aceptación manual de Fase 2 en el navegador (clip, drag-drop, `@`).
- Aceptación manual de Fase 3 en el navegador (dos tarjetas en vivo, subagente fallido en rojo, transcript).
- Aceptación manual de Fase 4 en el navegador (selector Thinking, restart con turno activo).
- Aceptación manual de editar/rebobinar en el navegador (corte, envío, recarga del historial).
- Fase 5 (opcional): orquestador que delega a otros bots.
