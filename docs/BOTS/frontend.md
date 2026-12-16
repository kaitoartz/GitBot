# Frontend Bot — memoria de trabajo

## Última tarea completada: GIT-UI-33 + GIT-UI-34 + GIT-UI-35 + GIT-UI-36 (`Reasoning` compound + CSS + integración en `chat.tsx`)

**Archivos creados/modificados:**
- `ui/app/components/chat-ui/reasoning.tsx` (nuevo): compound `Reasoning` (`Object.assign(ReasoningBase, { Root, Trigger, Content, Variant, Duration })`) con `data-slot="reasoning" | "reasoning-trigger" | "reasoning-content" | "reasoning-variant" | "reasoning-duration"`. `<details>` nativo con `open` sincronizado a `streaming` (auto-open en streaming, colapsado al terminar), duración live `mm:ss`/`hh:mm:ss` desde `turnStart`, reutiliza `ActivityShimmer` mientras `streaming`, prop opcional `reasoningText?: string` documentada con JSDoc (GIT-UI-36: `gitbot.ts` aún no expone texto de reasoning).
- `ui/app/chat-redesign.css`: agregado bloque `[data-slot="reasoning*"]` al final (details sin marker, trigger con focus-visible, content padding, variant chip, duration `tabular-nums`, `prefers-reduced-motion`, `forced-colors`).
- `ui/app/components/chat.tsx`:
  - `:31` reemplaza import `ActivityShimmer` por `Reasoning`.
  - `:2388` reemplaza badge `.chat-variant-badge` por `<Reasoning.Variant variant={variant} className="chat-variant-badge" ... />`.
  - `:2816` reemplaza `.thinking-row` + `ActivityShimmer` por `<Reasoning streaming={streaming} variant={variant} turnStart={turnStart.current} activity={activity} />`.
  - `:3350` reemplaza span del trigger del menú reasoning por `<Reasoning.Variant variant={variant} className="composer-trigger-label" />` manteniendo intactos handlers, ARIA y lógica de menú/variant.

**Verificación:**
- `npm run build:ui` (raíz) → ✓ Compiled successfully, Finished TypeScript, `dist/ui ready (24 top-level entries)`.
- `npx tsc --noEmit` (en `ui/`) → EXIT 0 (sin errores).

**Pendiente / notas:**
- Falta QA (`GIT-UI-37`) para auto-open/close, teclado del selector y duración `mm:ss`.
- Si `.composer-permission-trigger [data-slot="reasoning-variant"]` hereda borde/padding de chip del selector genérico `[data-slot="reasoning-variant"]`, ajustar selector en `chat-redesign.css` si hace falta en QA visual.

---

## Tarea anterior: GIT-UI-29 + GIT-UI-31 + GIT-UI-41 (`Context` en composer-dock, borrado `UsageBar`, `StoppedRun`)

**Archivos modificados/eliminados:**
- `ui/app/components/chat-ui/context.tsx`: movida e exportada `UsageData`; `Context.Root` soporta `{ threadId, sessionId, agent, streaming }` haciendo el fetch a `/threads/:id/usage` y SSE `/events?sessionId=...` (misma lógica de `usage-bar.tsx`), además de modo controlado `{ usage, sessionUsage }`; `Trigger`/`Header`/`Footer`/`Content` leen de `sessionUsage ?? usage` con `aria-label="Context details"` y cierre con `Escape`.
- `ui/app/components/chat.tsx`:
  - **GIT-UI-29**: `<Context.Root>` cableado en `.composer-dock` (`:2913-2921`) reemplazando `<UsageBar>`; `UsageBar` ya no se importa.
  - **GIT-UI-41**: `<StoppedRun>` renderizado en burbuja asistente cuando `m.summary?.stopped` (`:2622-2628`) con `onRetry` → `sendPrompt(m.retryPrompt!)` y `onDiscard` → `discardQueue`; además `:1494` guarda `summary` en `overlays` incluso si `pending.length === 0 && run?.stopped`.
- `ui/app/components/usage-bar.tsx`: eliminado.
- `ui/app/globals.css`: eliminado bloque `.usage-bar-*` (ex `:1233-1304`).

**Verificación:**
- `grep UsageBar|usage-bar` en `ui/` → 0 coincidencias.
- `npx tsc --noEmit` (en `ui/`) → EXIT 0 (sin output).
- `npm run check` (`tsc --noEmit` + `npm run build:ui` en raíz) → ✓ Compiled successfully, `dist/ui` listo (24 entradas).

**Pendiente / notas:**
- `RefreshCwIcon` en `chat.tsx:2646` sigue en `.msg-acts` ("Try again"); `stopped-run.tsx` no se reescribió (usa texto plano en sus botones según contrato existente).
- Falta QA (`GIT-UI-32`, `GIT-UI-43`).

---

## Tarea anterior: GIT-UI-10..13 (session grouping, console/companion mode, per-thread drafts, scroll-to-bottom)

**Archivos modificados:**

### `ui/app/components/app-shell.tsx`
- Imports añadidos: `IconChevronDown, IconChevronRight` de `@tabler/icons-react` (para el toggle de collapse del grupo).
- Constantes/helpers nuevos: `VIEW_MODE_STORAGE_KEY = "gitbot-view-mode"`, `SESSION_GROUP_COLLAPSED_KEY = "gitbot:thread-group-collapsed"`, `loadViewMode()`, `loadCollapsedGroups()`, `sessionGroupLabel(updatedAt)` (Hoy / Ayer / Últimos 7 días / Anteriores), `type SessionGroup`.
- Estado `viewMode` (cargado desde localStorage), efecto de persistencia, auto-switch vía `isCompactViewport()` (<768px o aspect-ratio ~1:1) con guard `manualViewMode` (override manual gana), `toggleViewMode()`; `toggleCompanion` de `useGlobalShortcuts` ahora llama a `toggleViewMode()`.
- Estado `collapsedGroups` (Record<label, boolean>) + persistencia en localStorage + `toggleSessionGroup(label)`.
- Bucketing `threadGroups` sobre `visibleThreads` (search filtra dentro de los grupos).
- Render de la lista de threads agrupado: header sticky `data-slot="session-group-header"` con nombre, count (`session-group-count`) y botón toggle (chevron); filas originales preservadas.
- Raíz `data-view-mode={viewMode}` en ambos retornos.
- TopBar recibe `viewMode`, `onToggleViewMode`, `bots`, `threads`, `activeBotId`, `activeThreadId`, `onSelectBot`, `onSelectThread`. Se quitó `recordCompanionClick`.

### `ui/app/components/top-bar.tsx`
- Reescrito: exporta `export type ViewMode = "console" | "companion"`. Botón de modo ("Companion"/"Console") con `onToggleViewMode` y title vía `formatShortcut("toggleCompanion")`.
- Nuevo componente `ListSwitcher` (Bot/Thread): botón trigger + panel con input de búsqueda, `ArrowUp`/`ArrowDown` mueven el highlight (`is-highlight`), `Enter` selecciona, `Escape` cierra y devuelve foco al trigger (listener en document). role="listbox"/"option", aria-selected. Renderizado solo en `viewMode === "companion"` y cuando la lista no está vacía. Se quitó el fake Companion / `recordCompanionClick`.

### `ui/app/components/chat.tsx`
- Drafts persistentes por thread: `draftStorageKey(threadId)` = `gitbot:draft:<threadId>`, `loadPersistedDraft`, `persistDraft`.
- `const [draft, setDraftState]`, `function setDraft(text)` persiste en el thread actual (threadRef).
- Restauración al cambiar de thread: usa stash o `loadPersistedDraft(thread.id)`; el stash al cambiar también persiste (`persistDraft(prevId, stashed)`).
- `scrollToBottomClick()` (scroll a `scrollHeight`, smooth salvo `prefers-reduced-motion`) y botón flotante `data-slot="scroll-to-bottom"` (↓) dentro de `<main>`, visible cuando `!stuck`.

### `ui/app/v2-theme.css`
- `.session-group-header` (sticky, top:0, z-index 6, fondo `--bg`), `.session-group-name`, `.session-group-count`, `.session-group-toggle`.
- `.v2[data-view-mode="companion"] .side, .v2[data-view-mode="companion"] .threads { display: none; }` y `.v2[data-view-mode="companion"] .chat-col { width: 420px; flex: none; min-width: 0; transition: width 200ms ease; }`.
- `.scroll-to-bottom` (fixed, right/bottom con `env(safe-area-inset-*)`, 36px círculo, z-index 50).
- Estilos `.topbar-actions` (position relative), `.topbar-switcher-panel`, input, `button[role="option"]`, `.is-highlight`, `.topbar-switcher-empty`.

**Verificación:**
- `npx tsc --noEmit --incremental false` (en `ui/`) → sin errores.
- `npm run build:ui` (raíz) → ✓ build OK (23 entradas dist/ui).

---

## Tarea anterior: GIT-UI-17 + GIT-UI-18 (shortcuts integración global)

**Archivos modificados:**

### `ui/app/components/app-shell.tsx`
- Imports añadidos (`:54-55`): `useGlobalShortcuts` + `recordCompanionClick`.
- `useGlobalShortcuts({newThread, toggleCompanion, searchBots, searchThreads}, enabled)` tras `closeThreadSearch()` (~:222).
  - `toggleCompanion` → `recordCompanionClick()` (fake door, NO layout).
  - `enabled={!modal && !learnMore && !userOpen}`.

### `ui/app/components/chat.tsx`
- `openModelPicker` añadido al `useGlobalShortcuts` existente (~:1337): `setActiveMenu(m => m==="routing"?null:"routing")`.
- Botón historial: `title` actualizado a `Prompt history (${formatShortcut("promptHistory")})` (~:3220).
- Badge routing: `title` actualizado a `...group · model (${formatShortcut("openModelPicker")})` (~:3244).

### `ui/app/components/top-bar.tsx`
- Import añadido (`:9`): `formatShortcut` de `../lib/shortcuts`.
- `title` del botón Companion: `Companion mode is coming soon (${formatShortcut("toggleCompanion")})` (~:44).

**Verificación:**
- `npx tsc --noEmit | grep -v .next/types` → sin salida (cero errores reales)

---

## Tarea anterior: GIT-UI-15 + GIT-UI-16

**Archivos creados/modificados:**

### `ui/app/lib/shortcuts.ts` (nuevo)
- `ShortcutId` union type (9 IDs), `SHORTCUTS` record completo, `isMac()`, `formatShortcut(id)`.
- Líneas clave: type :1, SHORTCUTS :8, isMac :22, formatShortcut :28.

### `ui/app/hooks/use-global-shortcuts.ts` (nuevo, directorio hooks creado)
- `useGlobalShortcuts(handlers, enabled=true)`: keydown en window con cleanup.
- `isEditable()` guard — salvo `focusComposer`.
- `enabled=false` bloquea todo menos `cheatSheet`.
- Usa `metaKey` en Mac, `ctrlKey` en Win/Linux.
- `preventDefault()` solo en match.

### `ui/app/components/chat.tsx` (modificado)
- Imports añadidos: `useGlobalShortcuts`, `SHORTCUTS`, `formatShortcut`, `ShortcutId` (~línea 35-36).
- State `cheatSheetOpen` añadido (~línea 1312).
- `useGlobalShortcuts({focusComposer, promptHistory, copyLastCode, cheatSheet})` antes de `useStatusFavicon` (~línea 1335).
  - `focusComposer` → `boxRef.current?.focus()`
  - `promptHistory` → `setHistoryOpen(true)`
  - `copyLastCode` → extrae último bloque ```…``` del último mensaje assistant, usa `copyText("shortcut", code)`
  - `cheatSheet` → toggle `cheatSheetOpen`
- Dialog cheat sheet (`role="dialog"`, `aria-modal`, tabla de SHORTCUTS con `formatShortcut`) antes del overlay de historial.

**Verificación:**
- `npx tsc --noEmit | grep -v .next/types` → sin salida (cero errores reales)

**Pendientes (UX/UI los maneja):**
- Tooltips con `formatShortcut` en `top-bar.tsx` y `app-shell.tsx` (Fase 4 UX/UI).
- `newThread`, `toggleCompanion`, `searchBots`, `searchThreads`, `openModelPicker` no tienen handler en chat.tsx — se cablearán desde app-shell donde viven esas acciones.

---

## Tarea anterior: GIT-CHAT-UI-1 Ronda 2

**Qué hice (Ronda 2):**
1. **Imports** (`chat.tsx:33-34`): `TextShimmer` desde `./chat-ui/text-shimmer`; `{ ChatSource, ChatSources }` desde `./chat-ui/chat-source`.
2. **ChatSkeleton** (`chat.tsx:541`): `<TextShimmer active>{label}</TextShimmer>` como primer hijo del div `.skel.chat-skel`, antes de los `<i>` shimmer bars. No tocó la lógica de loading.
3. **RichText `a` override** (`chat.tsx:~487`): hrefs http/https envueltos en `<ChatSource href sourceType="url"><ChatSource.Trigger><ChatSource.Icon /><ChatSource.Title /></ChatSource.Trigger><ChatSource.Preview /></ChatSource>`. La acumulación de URLs se hace en un array local `urls[]` declarado fuera del `<Markdown>` pero dentro del `memo`.
4. **Bloque ChatSources** (`chat.tsx:~504`): renderizado después de `<Markdown>` si `urls.length >= 2`. Máx 5 URLs deduplicadas. `<ChatSources><Trigger>Sources</Trigger><Content><List>` con un `<li key={url}><ChatSource>` por URL.

**Hallazgos:**
- El `memo` es compatible: `urls` es un array local reinicializado en cada render del memo (que solo re-renderiza cuando cambia `text`), por lo que la deduplicación es correcta.
- Los errores de `tsc --noEmit` sobre `.next/types/**/*.ts` son artefactos de build previo (no hay dev server), no errores de código. `build:ui` corre su propio TypeScript check y pasó limpio.
- Había un proceso de build colgado (`next build`); se mató con `Stop-Process` antes del segundo intento.

**Verificación:**
- `npx tsc --noEmit --skipLibCheck | grep chat.tsx` → sin salida (sin errores en chat.tsx)
- `npm run build:ui` → ✓ Compiled successfully, 23 entradas dist/ui

---

## Tarea anterior: GIT-CHAT-UI-1

**Qué hice:**
Integré los 4 componentes modulares de `ui/app/components/chat-ui/` en `ui/app/components/chat.tsx`.

**Cambios en `chat.tsx`:**
1. **Imports** (líneas ~31-34): `ModelPickerPopover + ModelOption`, `PromptHistoryOverlay + HistoryPrompt`, `ActivityShimmer`, `PlanApprovalCard`.
2. **PlanApprovalCard** (~2721): Reemplaza el bloque `.perm-card`. Solo renderiza la primera solicitud sin veredicto. Props: `title={Allow toolName?}`, `description={JSON.stringify(input)}`, `onApprove/onDeny`. Las demás siguen como `.perm-note`.
3. **ModelPickerPopover** (~3166): Reemplaza el menú inline `composer-routing-menu`. Conserva badge como trigger, `routingButtonRef`, `aria-controls`, `moveMenuFocus`. El `onSelect` llama `chooseRouting(idx)`.
4. **ActivityShimmer** (~2771): Reemplaza `<LoadingState variant="Drive">`. Solo acepta `label` y `chips` — sin `since`.
5. **PromptHistoryOverlay** (~2764): Renderizado condicional sobre `historyOpen` (nuevo state). Usa `msgs` (estado local `Msg[]`) filtrado por `role === "user"`. `onJump` invoca `beginEdit(target)`.
6. **Botón historial** en composer-controls: `icon-btn` con `HistoryIcon`, `disabled={!canRewind}`, abre `historyOpen`.

**Hallazgos / ajustes de tipos:**
- `PlanApprovalCard` espera `title: string` (no `toolName`/`input`). Usé `title={\`Allow ${p.toolName}?\`}` y `description={JSON.stringify(p.input)}`.
- `ActivityShimmer` NO acepta `since` — solo `label` y `chips?: ToolChip[]`.
- `PromptHistoryOverlay` requiere `open: boolean` explícito.
- `ThreadFull` no tiene `messages` — los mensajes viven en el estado local `msgs: Msg[]`.

**Verificación:**
- `npx tsc --noEmit` (en `ui/`) → sin errores
- `npm run build:ui` (desde raíz) → ✓ build exitoso, 23 entradas en dist/ui

**Pendientes:**
- El `PlanApprovalCard` pierde los botones "Allow all edits" / "Allow all" (modo permissive). Si el PO quiere recuperarlos, se pueden pasar como `onApproveAll` o manejarlos fuera del componente.
- El botón historial usa `HistoryIcon` (ya importado para rewind) — no hay conflicto visual, pero se podría diferenciar con otro icono si UX lo pide.
- `ModelPickerPopover` no recibe `routingMenuRef` ni `id="chat-routing-menu"` (el componente los gestiona internamente). Si hay tests e2e que busquen `#chat-routing-menu`, hay que verificarlos.

---

## Última tarea completada: Composer angosto (container queries) + scrollbar lateral eliminado

**Qué hice:**
1. `ui/app/globals.css`: `container-type: inline-size` en `.composer-dock` y `.composer-pill`; `@container (max-width: 560px)` oculta `.composer-trigger-label` (los controles secundarios "Auto-approve all" / "Thinking auto" colapsan a ícono + chevron; el label vive en el tooltip `title`).
2. `ui/app/globals.css`: `.composer-controls` y `.composer-actions` con `flex-wrap: wrap`, `gap: 4px` unificado, y hijos con `flex-shrink: 0` (`.composer-controls > *`, `.composer-actions > *`).
3. `ui/app/globals.css`: `.composer-trigger-label { white-space: nowrap; }` (ningún label parte a 2 líneas); `.send-btn` con `flex-shrink: 0` + `margin-left: auto` (botón circular anclado a la derecha).
4. `ui/app/components/chat.tsx`: labels de los triggers de permisos y de reasoning ahora llevan clase `composer-trigger-label`; se agregaron `title` a ambos botones ("Auto-approve all", "Thinking auto"/"Thinking <variant>").
5. `ui/app/globals.css`: regla `.side-scroll-content, .side-scroll-region > .threads-list` ahora fija `overflow-x: hidden` (ya no hay scrollbar horizontal en el sidebar "Your bots").

**Hallazgos:**
- El procesador CSS del build (Lightning CSS vía Tailwind) conserva `@container` y compila `overflow-y: auto; overflow-x: hidden` en `overflow: hidden auto`.
- `ui/app/chat-redesign.css` (clases `.gb-*`) no se usa en ningún componente TSX; no se tocó.
- El único `overflow-x: auto` real del panel izquierdo venía de la implicación de `overflow-y: auto` (el spec fuerza `overflow-x: auto`); por eso el fix explícito.

**Verificación:**
- `npm run build:ui` (raíz) → ✓ OK (23 entradas en dist/ui).
- `npx tsc --noEmit` (en `ui/`) → sin errores.

**Pendientes:**
- Verificar visualmente en ventana 1:1 (~450–600px) que los botones del composer no se pisen (este agente no tiene Playwright).
- `ui/app/chat-redesign.css` (clases `.gb-*`) queda muerto: si el diseño "redesign" se reactiva, aplicar ahí el mismo tratamiento de container queries.
