# AI Elements Replacement Plan — GitBot

> **Objective**: Replace two composer-adjacent components with AI Elements–inspired patterns.
> **Constraint**: No new dependencies unless justified with repo evidence.

---

## 1. Inventario de los 2 reemplazos

| # | Qué se quita (actual) | Qué se pone (target) | Archivos afectados (anclas) |
|---|------------------------|----------------------|-----------------------------|
| **1** | `UsageBar` → `.usage-bar-compact` (líneas 134-172) + `.usage-bar-expanded` (174-228) | **`Context` compound**: context window (used/limit/% + color) + tokens (in/out/reasoning/cache) + costo (turn/session) en **hover card** (`data-slot="context-hover"`), sin expandir inline. Datos: `UsageData.usage` + `UsageData.context` ya vienen del server (`GET /threads/:id/usage` + SSE `usage` event). | `ui/app/components/usage-bar.tsx:48-228` (componente entero) → nuevo `ui/app/components/chat-ui/context.tsx`<br>`ui/app/components/chat.tsx:2874-2879` (uso en `.composer-dock`)<br>`ui/app/globals.css:1234-1303` (estilos `.usage-bar-*`) → `ui/app/chat-redesign.css` (nuevos tokens `--ctx-*`) |
| **2** | "Reasoning/Thinking" = **dos cosas distintas**:<br>• (a) `thinking-row` + `ActivityShimmer` "Thinking." (`chat.tsx:2782-2784`, `chat-ui/activity-shimmer.tsx`) — indicador de actividad<br>• (b) Selector de `variant` = NIVEL de reasoning (`chat.tsx:3299-3330`, menú "Thinking auto / Thinking {variant}") — parámetro que se envía al modelo | **`Reasoning` compound** (honesto): colapsable (`data-slot="reasoning"`) que muestra **`variant` seleccionado** + **duración del turno** (`turnStart` → `Date.now()`), con **auto-open mientras `streaming=true`**. **NO hay texto de reasoning en el protocolo** (`gitbot.ts` no expone `reasoning`; el backend no lo streaméa). Si el backend no lo expone, el componente muestra solo `variant` + tiempo; si el backend lo expone en futuro, se extiende sin romper API. | `ui/app/components/chat.tsx:2782-2784` (`thinking-row`), `3299-3381` (reasoning menu/badge)<br>`ui/app/components/chat-ui/activity-shimmer.tsx` (reutilizar para shimmer durante streaming)<br>`ui/app/lib/gitbot.ts` (confirmado: sin campo `reasoning`)<br>Nuevo: `ui/app/components/chat-ui/reasoning.tsx` |

---

## 2. Decisión técnica sobre dependencias

| Dependencia (asumida por spec AI Elements) | Estado en `ui/package.json` | Recomendación (ponytail) |
|---------------------------------------------|----------------------------|---------------------------|
| `tokenlens` (formateo tokens/costo) | ❌ No existe | **No agregar**. `formatTokens`/`formatCost` ya existen en `usage-bar.tsx:36-46` y cubren K/M y `$0/<$0.01/$X.XX`. Reutilizar. |
| `@radix-ui/react-hover-card` | ❌ No existe | **No agregar**. Hover card se hace con CSS `data-slot="context-hover"` + `:hover`/`:focus-within` + `transition` (patrón `ChatSource` en `chat-ui/chat-source.tsx:120-135`). 0 JS extra. |
| `@radix-ui/react-collapsible` | ❌ No existe | **No agregar**. Colapsable = `<details>` nativo + `data-slot="reasoning"` + CSS animation (patrón `PlanApprovalCard` usa `<details>` implícito). 0 JS extra. |
| `streamdown` (markdown streaming) | ❌ No existe | **No agregar**. GitBot usa `react-markdown` + memo (`RichText` en `chat.tsx:471-495`). Streaming simulado por typewriter (`live` state). No aplica. |

**Conclusión**: **0 dependencias nuevas**. Adaptar a datos reales del server y patrones CSS existentes (`data-slot`, `chat-redesign.css`, `globals.css`). Si en futuro el backend expone `reasoning` text, el componente `Reasoning` ya tiene la estructura compound para recibirlo como prop opcional.

---

## 3. Desglose en tareas (GIT-UI-28+)

> GIT-UI-15..24 = Fase 4 shortcuts (cerradas). GIT-UI-25..27 = Fase 6 post-MVP.

### Reemplazo 1 — `Context` (usage-bar → compound hover card)

| ID | Objetivo | Archivos | Criterio de aceptación (1 línea) | Dueño |
|----|----------|----------|----------------------------------|-------|
| **GIT-UI-28** | Crear `Context` compound (`Context.Root`, `Context.Trigger`, `Context.Content`, `Context.Item`) con `data-slot="context-*"` | `ui/app/components/chat-ui/context.tsx` (nuevo), `ui/app/chat-redesign.css` | Componente exporta sub-componentes compound; `Context.Trigger` muestra contexto `%` + costo hilo; hover abre card con tokens in/out/reasoning/cache + costos turn/session |
| **GIT-UI-29** | Migrar `chat.tsx` composer-dock a `Context` | `ui/app/components/chat.tsx:2874-2879` | `<Context.Root><Context.Trigger .../></Context.Root>` renderiza sin error; datos vienen de `threadId`/`sessionId`/`streaming` igual que antes |
| **GIT-UI-30** | Estilos hover card en `chat-redesign.css` (tokens `--ctx-bg`, `--ctx-border`, `--ctx-radius`, `--ctx-gap`, `transition: 0.15s`) | `ui/app/chat-redesign.css` | Hover card aparece al pasar ratón/focus, desaparece al salir; sin layout shift; dark/light OK |
| **GIT-UI-31** | Eliminar `.usage-bar-*` de `globals.css` y `usage-bar.tsx` | `ui/app/globals.css:1234-1303`, `ui/app/components/usage-bar.tsx` (borrar) | Build limpio (`npx tsc --noEmit`), sin referencias rotas, `UsageBar` ya no se importa |
| **GIT-UI-32** | QA: datos en vivo (SSE) + histórico, hover card no parpadea, accesibilidad (aria-label, focus visible) | `ui/app/components/chat-ui/context.tsx`, `ui/app/components/chat.tsx` | Turno streaming actualiza tokens/costo en card sin cerrar; `Esc` cierra card; screen reader anuncia "Context details" |

---

### Reemplazo 2 — `Reasoning` (thinking-row + variant menu → compound colapsable)

| ID | Objetivo | Archivos | Criterio de aceptación (1 línea) | Dueño |
|----|----------|----------|----------------------------------|-------|
| **GIT-UI-33** | Crear `Reasoning` compound (`Reasoning.Root`, `Reasoning.Trigger`, `Reasoning.Content`, `Reasoning.Variant`, `Reasoning.Duration`) con `data-slot="reasoning-*"` | `ui/app/components/chat-ui/reasoning.tsx` (nuevo), `ui/app/chat-redesign.css` | `<details>` nativo; `Trigger` muestra `variant` ("Thinking auto" / "Thinking high") + duración `0:00`; `Content` lista variant actual + tiempo; auto-open cuando `streaming=true` |
| **GIT-UI-34** | Reemplazar `thinking-row` + `ActivityShimmer` "Thinking." por `Reasoning` en chat area | `ui/app/components/chat.tsx:2782-2784` | Durante streaming: `Reasoning` abierto muestra shimmer + duración; al `!streaming`: colapsado muestra variant + tiempo final |
| **GIT-UI-35** | Migrar badge `Thinking {variant}` (L2385-2388) y menú reasoning (L3299-3381) a `Reasoning.Trigger` / `Reasoning.Variant` | `ui/app/components/chat.tsx:2385-2388, 3299-3381` | Badge y menú usan sub-componentes compound; selección de variant persiste y se envía en `postChat` igual que antes |
| **GIT-UI-36** | Documentar límite honesto: `Reasoning` **no muestra texto de reasoning** (backend no lo expone). Prop opcional `reasoningText?: string` para futuro. | `ui/app/components/chat-ui/reasoning.tsx` (JSDoc), `docs/AI-ELEMENTS-REPLACE.md` | Componente compila sin `reasoningText`; si se pasa, se renderiza en `Content`; sin romper cambio |
| **GIT-UI-37** | QA: auto-open/close durante streaming, variant selector keyboard accessible, duración formateada `mm:ss` / `hh:mm:ss` | `ui/app/components/chat-ui/reasoning.tsx`, `ui/app/components/chat.tsx` | Streaming → abierto; done → colapsado; `Tab`/`Enter`/`Space` navegan variant; `Esc` cierra menú |

---

## 4. Elementos nuevos (confirmado 0 dependencias nuevas)

> Usuario confirmó: **0 dependencias nuevas**. Estas 4 adiciones usan solo APIs reales del repo.

---

### 4.1 DaySeparator / Timestamps

**Qué añade**: Separador de día ("Hoy", "Ayer", "3 dic 2024") cuando cambia la fecha entre mensajes, y hora (`14:32` / `3 dic, 14:32`) en cada burbuja al hover/focus.

**Datos reales**: `Msg.time?: number` (`chat.tsx:189-190`) = "wall-clock ms of the message, for the time stamp. Absent on old turns". `ThreadFull.createdAt: string` (`lib/gitbot.ts:54`) = fecha del HILO, no de cada mensaje.

**Decisión fallback honesto**: Mensajes sin `time` (históricos) se agrupan bajo un separador **"Sin fecha"** (no bajo `thread.createdAt`, porque un hilo puede tener mensajes de días distintos y `createdAt` es solo la creación del hilo). Justificación: evita atribuir fechas falsas; "Sin fecha" es transparente y el usuario entiende que son mensajes antiguos sin timestamp.

**Arquitectura**: Componente `DaySeparator` (memo) que recibe `messages: Msg[]` y renderiza headers inline entre burbujas. Hora en `MessageMeta` (hover/focus) reutilizando `msgTimeLabel` (`chat.tsx:199-207`).

| ID | Objetivo | Archivos | Criterio de aceptación (1 línea) | Dueño |
|----|----------|----------|----------------------------------|-------|
| **GIT-UI-38** | Crear `DaySeparator` + integrar en render de mensajes | `ui/app/components/chat.tsx` (nuevo componente local o `chat-ui/day-separator.tsx`), zona render `msgs.map` | Separador aparece solo cuando `date(msgA.time) !== date(msgB.time)`; mensajes sin `time` → grupo "Sin fecha"; hora visible al hover/focus en cada burbuja | **Frontend** |
| **GIT-UI-39** | Estilos `data-slot="day-separator"` / `data-slot="msg-time"` en `chat-redesign.css` | `ui/app/chat-redesign.css` | Separador sutil (línea + label), hora en tooltip/badge al hover, dark/light OK, `prefers-reduced-motion` respeta | **Diseño** |
| **GIT-UI-40** | QA: mensajes históricos sin `time`, mezcla user/assistant, zona horaria | `ui/app/components/chat.tsx` | "Sin fecha" agrupa todos los `time === undefined`; hora formateada coincide con `msgTimeLabel`; no rompe memo de `RichText` | **QA** |

---

### 4.2 StoppedRun (turno detenido)

**Qué añade**: Cuando `Msg.summary.stopped === true` (`chat.tsx:192`, `finish()` L1469 setea `stopped`), muestra en la burbuja asistente: palabras parciales ya renderizadas + badge **"Detenido por ti"** + acciones **Reintentar** (reinicia el turno con mismo prompt) / **Descartar** (limpia cola).

**APIs reales — NO usar `aui.message.reload()`**:
- `stop()` (`chat.tsx:2212-2228`): aborta turno, devuelve cola al draft (`restoreToDraft`)
- `restartTurnRef.current` (`chat.tsx:750, 3369`): guarda `{prompt, attachments}` para reenviar al reiniciar
- `Msg.retryPrompt` (`chat.tsx:188, 2610-2620`): ya existe botón "Try again" en burbujas asistente (reenvía prompt usuario anterior)
- `Msg.summary.stopped` + `pendingRun.current` (`chat.tsx:1467-1470`): duración + flag stopped

**Clave**: "Reintentar" = **reinicia el turno** (llama `postChat` con mismo prompt), **NO** continúa el texto literal. El backend no soporta "continuar generación".

| ID | Objetivo | Archivos | Criterio de aceptación (1 línea) | Dueño |
|----|----------|----------|----------------------------------|-------|
| **GIT-UI-41** | UI `StoppedRun` en burbuja asistente cuando `summary.stopped` | `ui/app/components/chat.tsx` (zona render `m.segs` + actions), reutilizar `RefreshCwIcon` | Badge "Detenido por ti" + botones Reintentar/Descartar visibles solo si `m.summary?.stopped`; Reintentar llama `sendPrompt(m.retryPrompt!)` (reinicia turno); Descartar llama `discardQueue()` | **Frontend** |
| **GIT-UI-42** | Estilos `data-slot="stopped-run"` + badge + acciones en `chat-redesign.css` | `ui/app/chat-redesign.css` | Badge rojo/ámbar, botones inline, hover/focus visible, dark/light OK | **Diseño** |
| **GIT-UI-43** | QA: doble Escape detiene → muestra StoppedRun; Reintentar reinicia (no continua); Descartar limpia cola | `ui/app/components/chat.tsx` | `escapeStopArmed` doble Escape → `stop()` → `summary.stopped=true` renderiza; Reintentar → nuevo turno SSE; Descartar → `queueRef.current=null` | **QA** |

---

### 4.3 Code Diff (presentación tipo assistant-ui)

**Qué añade**: En `RunSummary` / file chips, presentación de diff por archivo: header `filename +N −M`, líneas con gutter (old/new), teñido add/del, animación play-once al abrir + botón **Replay**.

**Reutiliza EXISTENTE — NO duplicar**:
- `parseUnifiedDiff` (`ui/app/lib/diff.ts:29`) → `FileDiff[]` con `hunks[].lines: DiffLine{kind:"add"|"del"|"ctx", text, oldNo?, newNo?}`
- `DiffViewer` (`ui/app/components/diff-viewer.tsx`) ya renderiza modal con file list + hunks + gutter + animación escalonada
- Endpoint `GET /diffs` (`docs/API.md:32`)

**Adaptación**: Extraer `DiffFileView` compound (`DiffFileView.Root/Trigger/Content/Hunk/Line`) de `DiffViewer` para uso inline en `RunSummary` (no modal full-screen). Trigger = file chip en run summary; Content = diff inline con animación play-once; Replay = re-trigger animación.

| ID | Objetivo | Archivos | Criterio de aceptación (1 línea) | Dueño |
|----|----------|----------|----------------------------------|-------|
| **GIT-UI-44** | Extraer `DiffFileView` compound de `DiffViewer` para uso inline | `ui/app/components/chat-ui/diff-file-view.tsx` (nuevo), `ui/app/components/diff-viewer.tsx` (refactor) | `DiffFileView.Trigger` = file chip (+N −M); `DiffFileView.Content` = hunks con gutter + teñido; animación play-once al abrir; botón Replay reinicia animación | **Frontend** |
| **GIT-UI-45** | Integrar en `RunSummary` file chips → `DiffFileView` | `ui/app/components/run-summary.tsx`, `ui/app/components/chat.tsx` (donde se usa) | Click file chip abre inline diff (no modal); cierre con X o click fuera; múltiples diffs abiertos simultáneos OK | **Frontend** |
| **GIT-UI-46** | Estilos `data-slot="diff-file-view"` + animación en `chat-redesign.css` | `ui/app/chat-redesign.css` | Animación escalonada (hunk + línea) `animation-delay` respetando `prefers-reduced-motion`; teñido add/del con variables `--diff-add`, `--diff-del` | **Diseño** |
| **GIT-UI-47** | QA: diffs grandes (>500 líneas), archivos nuevos/borrados, replay, no layout shift | `ui/app/components/chat-ui/diff-file-view.tsx` | Virtualización opcional si >200 líneas; `isNew` muestra "new file"; replay reinicia delay; sin CLS | **QA** |

---

### 4.4 File Tree (resumen de cambios)

**Qué añade**: En `RunSummary` header: `N archivos cambiados +X −Y` + lista indentada por carpeta (derivada del mismo `FileDiff[]`), click → salta a `DiffFileView` del archivo.

**Fuente de datos**: Mismo `FileDiff[]` de `parseUnifiedDiff` (`lib/diff.ts`). Agrupar por `path.lastIndexOf("/")` → árbol `{path, name, depth, kind, additions, deletions}`.

**NO duplicar fetch**: `RunSummary` ya recibe `files: string[]` (paths del turno). Usar `filterFiles(parseUnifiedDiff(diff), files)` igual que `DiffViewer` (`diff-viewer.tsx:41-42`).

| ID | Objetivo | Archivos | Criterio de aceptación (1 línea) | Dueño |
|----|----------|----------|----------------------------------|-------|
| **GIT-UI-48** | Construir árbol de archivos desde `FileDiff[]` + render inline en `RunSummary` | `ui/app/components/run-summary.tsx`, `ui/app/lib/diff.ts` (helper `buildFileTree`), `ui/app/components/chat-ui/file-tree.tsx` (nuevo) | Header "N archivos +X −Y"; lista indentada por carpeta (depth 0..N); click fila → abre `DiffFileView` del archivo; totales suman `added/removed` | **Frontend** |
| **GIT-UI-49** | Estilos `data-slot="file-tree"` + indentación visual en `chat-redesign.css` | `ui/app/chat-redesign.css` | Indentación 16px/depth; iconos carpeta/archivo; hover resalta fila; dark/light OK | **Diseño** |
| **GIT-UI-50** | QA: rutas Windows/Unix, symlinks, archivos binarios (sin diff), totales correctos | `ui/app/components/chat-ui/file-tree.tsx` | `normalizePath` (`chat.tsx:100-102`) normaliza separadores; binarios → "binary" en árbol; suma `added+removed` = header | **QA** |

---

## 5. Riesgos, supuestos y decisión para el usuario

| Riesgo | Probabilidad | Impacto | Mitigación |
|--------|--------------|---------|------------|
| Hover card `Context` se cierra al mover cursor fuera del trigger (gap) | Media | Bajo | `transition-delay: 50ms` en `Content`; `padding` invisible puente; probar en mobile (no hover → tap abre/cierra) |
| `Reasoning` auto-open durante streaming molesta si turno largo | Baja | Medio | `prefers-reduced-motion` → no auto-open; solo badge + duración visible |
| Backend expone `reasoning` text en futuro (OpenCode `reasoning` blocks) | Media | Alto | `Reasoning` ya tiene prop opcional `reasoningText`; extender sin breaking change |
| Eliminar `usage-bar.tsx` rompe imports no vistos | Baja | Alto | `grep -r "UsageBar" ui/app --include="*.tsx"` antes de borrar; solo uso confirmado en `chat.tsx:2874` |

**Decisiones resueltas**: Usuario confirmó **0 dependencias nuevas** (evidencia en repo).

**Decisiones pendientes para el usuario (solo si no resueltas con evidencia)**:
1. **DaySeparator fallback**: ¿Confirmas agrupación "Sin fecha" para mensajes sin `time`? (Alternativa: `thread.createdAt` como fecha del hilo — menos honesto)
2. **StoppedRun wording**: "Detenido por ti" vs "Interrupted by you" — ¿español OK o i18n futuro?
3. **Code Diff inline vs modal**: ¿Diff inline en `RunSummary` reemplaza modal `DiffViewer`, o conviven? (Modal queda para "ver diff completo")
4. **File Tree depth**: ¿Límite de profundidad (ej. max 3 niveles + "...") o plano completo?

---

## 6. Próximo experimento (más barato)

**AI Elements — Context hover card** (antes de GIT-UI-28):
1. Prototipo rápido en `chat-redesign.css` + `context.tsx` (solo trigger + card, sin lógica SSE) — 30 min
2. Test manual: hover muestra card, click fuera cierra, mobile tap abre/cierra, streaming actualiza números sin parpadeo
3. Umbral: Si UX fluye → proceder GIT-UI-28..32. Si hover falla en mobile → fallback a `<details>` expandible (patrón actual)

**AI Elements — DaySeparator** (antes de GIT-UI-38):
1. Prototipo: inyectar `DaySeparator` en `msgs.map` con mensajes mock (con/sin `time`)
2. Test: "Sin fecha" agrupa correctamente, hora al hover coincide con `msgTimeLabel`
3. Umbral: Sin regressión visual → proceder GIT-UI-38..40

**AI Elements — StoppedRun** (antes de GIT-UI-41):
1. Prototipo: simular `summary.stopped=true` en burbuja asistente
2. Test: doble Escape → badge + botones; Reintentar → nuevo turno; Descartar → cola limpia
3. Umbral: Flujo completo sin errores → proceder GIT-UI-41..43

---

## 7. Referencias

- `ui/app/components/usage-bar.tsx` (L48-228) — componente actual completo
- `ui/app/components/chat.tsx:2782-2784, 2385-2388, 3299-3381` — thinking-row, badge, reasoning menu
- `ui/app/components/chat.tsx:181-193` — `Msg` type (`time?`, `summary?.stopped`, `retryPrompt?`)
- `ui/app/components/chat.tsx:2212-2228` — `stop()` + `restoreToDraft`
- `ui/app/components/chat.tsx:1467-1470` — `pendingRun.current` setea `stopped` + `secs`
- `ui/app/components/chat.tsx:100-102` — `normalizePath` (Windows/Unix)
- `ui/app/components/chat-ui/activity-shimmer.tsx` — shimmer reutilizable
- `ui/app/lib/gitbot.ts:54` — `ThreadFull.createdAt` (fecha hilo, no mensaje)
- `ui/app/lib/diff.ts:4-27, 29` — `DiffLine`, `FileDiff`, `parseUnifiedDiff`, `filterFiles`
- `ui/app/components/diff-viewer.tsx` — modal diff existente (file list + hunks + gutter + animación)
- `ui/app/components/run-summary.tsx` — file chips del turno (integración target)
- `ui/app/chat-redesign.css` — hoja canónica tokens `data-slot`
- `ui/app/components/chat-ui/chat-source.tsx` — patrón compound `ChatSource.*` de referencia