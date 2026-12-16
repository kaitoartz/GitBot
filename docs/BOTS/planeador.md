# Planeador — Memoria de Trabajo

## Última actualización: 2026-12-08 (ampliado)

### Qué hice
- Creé `docs/REACHAT_PLAN.md` con el plan completo de integración de componentes faltantes de reaviz/reachat a GitBot
- Actualicé `docs/PROJECT_SYNC.md` agregando 18 nuevas tareas (GIT-UI-10 a GIT-UI-27) siguiendo el GR8R Sync Contract
- Verifiqué que el grep pattern `^\s*-\s+\[[ xX]\] \*\*\[` matchea 50 tareas total (4 originales pendientes + 18 nuevas + 28 completadas)
- **NUEVO**: Creé `docs/AI-ELEMENTS-REPLACE.md` con plan de reemplazo de 2 componentes composer-adyacentes:
  1. `UsageBar` (`.usage-bar-compact` + `.usage-bar-expanded`) → `Context` compound con hover card (tokens, costo, contexto)
  2. `thinking-row` + `ActivityShimmer` "Thinking." + reasoning variant menu → `Reasoning` compound colapsable (variant + duración, auto-open streaming)
- **AMPLIADO**: `docs/AI-ELEMENTS-REPLACE.md` con 4 elementos nuevos (usuario confirmó 0 deps nuevas):
  3. **DaySeparator / Timestamps**: separador de día + hora hover/focus en `Msg.time`; fallback honesto "Sin fecha" para mensajes sin timestamp
  4. **StoppedRun**: badge "Detenido por ti" + Reintentar (reinicia turno) / Descartar; usa `stop()` + `restartTurnRef` + `Msg.retryPrompt` + `summary.stopped` — NO `aui.message.reload()`
  5. **Code Diff inline**: extraer `DiffFileView` compound de `DiffViewer` existente (`parseUnifiedDiff` + `DiffViewer`) para uso en `RunSummary`; animación play-once + Replay
  6. **File Tree**: header "N archivos +X −Y" + árbol indentado por carpeta derivado del mismo `FileDiff[]`; click → salta a `DiffFileView`
- Analicé `usage-bar.tsx`, `chat.tsx` (Msg, stop, finish, restartTurnRef, retryPrompt, msgTimeLabel), `diff.ts`, `diff-viewer.tsx`, `run-summary.tsx`, `gitbot.ts`, `chat-redesign.css`
- Confirmé 0 dependencias nuevas (usuario confirmó); APIs reales: `Msg.time?`, `summary.stopped`, `retryPrompt`, `parseUnifiedDiff`, `stop()`, `restartTurnRef`, `normalizePath`
- Definidas 23 tareas nuevas totales: GIT-UI-28..37 (originales) + GIT-UI-38..50 (4 elementos × 3 tareas + Code Diff 4 + File Tree 3 = 13 nuevas)

### Qué encontré
**Inventario existente (Rondas 1 y 2 completadas):**
- Composer píldora (`chat.tsx`)
- Model Picker Popover (`chat-ui/model-picker-popover.tsx`)
- Prompt History Overlay (`chat-ui/prompt-history-overlay.tsx`)
- Activity Shimmer (`chat-ui/activity-shimmer.tsx`)
- Plan Approval Card (`chat-ui/plan-approval-card.tsx`)
- TextShimmer (`ui/text-shimmer.tsx`)
- ChatSource / ChatSources (`chat-ui/chat-source.tsx`)

**Hallazgos AI Elements (nuevos):**
- `UsageBar` (`usage-bar.tsx:48-228`) ya tiene `UsageData` con `usage{input,output,reasoning,cacheRead,cacheWrite,cost,total}` + `context{used,limit,pct}` + `formatTokens`/`formatCost` listos; único uso en `chat.tsx:2874-2879`
- "Reasoning/Thinking" = DOS cosas: (a) `thinking-row` + `ActivityShimmer` "Thinking." (`chat.tsx:2782-2784`) — actividad; (b) selector `variant` = NIVEL reasoning (`chat.tsx:3299-3330`) — parámetro al modelo. **NO hay texto de reasoning en protocolo** (`gitbot.ts` sin campo `reasoning`)
- `ui/package.json`: SIN `tokenlens`, `@radix-ui/react-hover-card`, `@radix-ui/react-collapsible`, `streamdown`. SÍ `react-markdown`, `remark-gfm`, `@animateicons`, `@tabler/icons`, Tailwind
- Patrón compound canónico: `chat-ui/chat-source.tsx` (`ChatSource` con `.Trigger/.Icon/.Title/.Preview` + `data-slot`)

**Archivos clave analizados (ampliados):**
- `ui/app/components/app-shell.tsx` — layout principal, thread list, bot sidebar
- `ui/app/components/chat.tsx` — chat principal, RichText, shortcuts, thinking-row, variant badge/menu, composer-dock
- `ui/app/components/thread-panel.tsx` — new thread flow
- `ui/app/components/usage-bar.tsx` — componente a reemplazar (229 líneas)
- `ui/app/components/chat-ui/*.tsx` — componentes ronda 1/2 + activity-shimmer reutilizable
- `ui/app/chat-redesign.css` — hoja canónica tokens `data-slot` (importada `globals.css:5671`)
- `ui/app/globals.css:1234-1303` — estilos `.usage-bar-*` a migrar
- `ui/app/lib/gitbot.ts` — contrato frontend (sin `reasoning`)

### Qué queda pendiente (28 tareas nuevas en PROJECT_SYNC.md + AI-ELEMENTS 23 tareas = 51 total)

**Fase 3 — Smart Session Grouping + Console/Companion Mode (GIT-UI-10 a GIT-UI-14)**
- Agrupar threads por fecha (Hoy, Ayer, Últimos 7 días, Anteriores)
- ViewMode state (console|companion) con toggle en TopBar, persistido, auto-switch <768px
- Layout Companion: chat-only overlay docked right 420px, sidebar/threads hidden
- Bot/Thread switchers en TopBar dropdowns para Companion mode
- QA responsive breakpoints, transiciones, safe-area

**Fase 4 — Atajos de teclado globales (GIT-UI-15 a GIT-UI-19)**
- Hook `useGlobalShortcuts` + mapa centralizado en `lib/shortcuts.ts`
- Shortcuts en Chat: `⌘K` composer, `⌘⇧P` history, `⌘⇧C` copy code
- Shortcuts en Shell: `⌘N` new thread, `⌘\` toggle companion, `⌘⇧B` search bots, `⌘⇧T` search threads, `⌘M` model picker
- Tooltips con shortcuts en botones UI
- QA conflictos, accesibilidad, cheat sheet `?`

**Fase 5 — Markdown enriquecido Core (GIT-UI-20 a GIT-UI-24)**
- Extraer `RichText` a `chat-ui/rich-text.tsx`
- Code blocks: header lenguaje, copy button, line numbers toggle
- Tablas: wrapper scroll horizontal, sticky header
- JSON colapsable: detect `language-json`, `<details>` render
- QA memoization perf (10k lines <100ms)

**Fase 6 — Markdown enriquecido Extras (GIT-UI-25 a GIT-UI-27)**
- Math (LaTeX) opt-in: flag `enableMath`, KaTeX lazy load
- Embeds: YouTube, Twitter/X, Figma, GitHub → `EmbedCard` lazy, sandbox
- QA bundle size < +15KB gz, XSS audit, CSP

**AI Elements Replacement — Originales (GIT-UI-28 a GIT-UI-37) — listo para Orquestador**
- **GIT-UI-28**: Crear `Context` compound (Root/Trigger/Content/Item) con `data-slot="context-*"`
- **GIT-UI-29**: Migrar `chat.tsx` composer-dock a `Context`
- **GIT-UI-30**: Estilos hover card en `chat-redesign.css` (tokens `--ctx-*`)
- **GIT-UI-31**: Eliminar `.usage-bar-*` de `globals.css` y borrar `usage-bar.tsx`
- **GIT-UI-32**: QA Context: datos SSE en vivo, hover card sin parpadeo, a11y
- **GIT-UI-33**: Crear `Reasoning` compound (Root/Trigger/Content/Variant/Duration) con `data-slot="reasoning-*"` + `<details>` nativo
- **GIT-UI-34**: Reemplazar `thinking-row` + `ActivityShimmer` por `Reasoning` en chat area
- **GIT-UI-35**: Migrar badge `Thinking {variant}` y menú reasoning a `Reasoning.Trigger/Variant`
- **GIT-UI-36**: Documentar límite honesto: sin texto reasoning (backend no lo expone); prop opcional `reasoningText` para futuro
- **GIT-UI-37**: QA Reasoning: auto-open streaming, variant selector keyboard, duración `mm:ss`

**AI Elements Replacement — Ampliación (GIT-UI-38 a GIT-UI-50) — NUEVO, listo para Orquestador**
- **GIT-UI-38**: Crear `DaySeparator` + integrar en render mensajes (fallback "Sin fecha" para `time===undefined`)
- **GIT-UI-39**: Estilos `data-slot="day-separator"/"msg-time"` en `chat-redesign.css`
- **GIT-UI-40**: QA DaySeparator: históricos sin `time`, mezcla user/assistant, TZ
- **GIT-UI-41**: UI `StoppedRun` en burbuja asistente (`summary.stopped`) → badge + Reintentar/Descartar
- **GIT-UI-42**: Estilos `data-slot="stopped-run"` en `chat-redesign.css`
- **GIT-UI-43**: QA StoppedRun: doble Escape → badge; Reintentar reinicia (no continua); Descartar limpia cola
- **GIT-UI-44**: Extraer `DiffFileView` compound de `DiffViewer` para uso inline en `RunSummary`
- **GIT-UI-45**: Integrar `RunSummary` file chips → `DiffFileView` (inline, no modal)
- **GIT-UI-46**: Estilos `data-slot="diff-file-view"` + animación play-once + Replay en `chat-redesign.css`
- **GIT-UI-47**: QA Code Diff: diffs grandes (>500 líneas), `isNew`, replay, sin CLS
- **GIT-UI-48**: Construir árbol archivos desde `FileDiff[]` + render inline en `RunSummary` (helper `buildFileTree`)
- **GIT-UI-49**: Estilos `data-slot="file-tree"` + indentación 16px/depth en `chat-redesign.css`
- **GIT-UI-50**: QA File Tree: rutas Win/Unix, symlinks, binarios, totales correctos

### Próximo experimento (más barato)
**AI Elements — Context hover card** (antes de GIT-UI-28):
1. Prototipo rápido en `chat-redesign.css` + `context.tsx` (solo trigger + card, sin SSE) — 30 min
2. Test manual: hover muestra card, click fuera cierra, mobile tap abre/cierra, streaming actualiza sin parpadeo
3. Umbral: Si UX fluye → proceder GIT-UI-28..32. Si hover falla en mobile → fallback a `<details>` expandible (patrón actual)

**AI Elements — DaySeparator** (antes de GIT-UI-38):
1. Prototipo: inyectar `DaySeparator` en `msgs.map` con mensajes mock (con/sin `time`)
2. Test: "Sin fecha" agrupa correctamente, hora al hover coincide con `msgTimeLabel`
3. Umbral: Sin regressión visual → proceder GIT-UI-38..40

**AI Elements — StoppedRun** (antes de GIT-UI-41):
1. Prototipo: simular `summary.stopped=true` en burbuja asistente
2. Test: doble Escape → badge + botones; Reintentar → nuevo turno; Descartar → cola limpia
3. Umbral: Flujo completo sin errores → proceder GIT-UI-41..43

**AI Elements — Code Diff inline** (antes de GIT-UI-44):
1. Prototipo: extraer `DiffFileView` de `DiffViewer` → inline en `RunSummary`
2. Test: click file chip abre inline; animación play-once; Replay reinicia
3. Umbral: Sin duplicar `parseUnifiedDiff` → proceder GIT-UI-44..47

**Reachat — Companion Mode** (antes de Fase 3):
1. Fake door: toggle "Companion" en TopBar (solo UI) + telemetría clicks localStorage
2. Encuesta 1-pregunta en onboarding: "¿Usarías vista compacta docked para chats 1:1?"
3. Umbral: >30% clicks o >40% "Sí" en 2 semanas → proceder Fase 3

### Decisiones pedidas al usuario
1. ¿Confirmar prioridad Fase 3 (Companion Mode) vs Fase 4 (Shortcuts) vs Fase 5 (Markdown) vs AI Elements (Context/Reasoning/DaySeparator/StoppedRun/CodeDiff/FileTree)?
2. ¿Math/Embeds (Fase 6) son opt-in post-MVP o se incluyen en MVP?
3. ¿Validar Companion Mode con fake door experiment primero?
4. **DaySeparator fallback**: ¿Confirmas agrupación "Sin fecha" para mensajes sin `time`? (Alternativa: `thread.createdAt` — menos honesto)
5. **StoppedRun wording**: "Detenido por ti" vs "Interrupted by you" — ¿español OK o i18n futuro?
6. **Code Diff inline vs modal**: ¿Diff inline en `RunSummary` reemplaza modal `DiffViewer`, o conviven? (Modal queda para "ver diff completo")
7. **File Tree depth**: ¿Límite de profundidad (ej. max 3 niveles + "...") o plano completo?

### Siguiente hilo sugerido
Cuando el hilo actual pase ~80% contexto, rendir resumen aquí y avisar al Orquestador para hilo nuevo.