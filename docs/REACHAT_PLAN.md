# Reachat Integration Plan — GitBot

> **Source**: [reaviz/reachat](https://github.com/reaviz/reachat) — Modern chat UI components for AI applications
> **Target**: GitBot UI (`ui/app/components/`)
> **Status**: Rounds 1 & 2 complete — this plan covers Rounds 3–6

---

## 1. Inventario — Qué ya tenemos (Rondas 1 y 2)

| Componente / Patrón | Archivo(s) | Estado | Notas |
|---------------------|------------|--------|-------|
| **Composer píldora** | `chat.tsx` (líneas 1048-1067, 1400-1500) | ✅ Done | Input auto-growing, @mentions, attachments, drag-drop |
| **Model Picker Popover** | `chat-ui/model-picker-popover.tsx` | ✅ Done | Search, provider icons, keyboard nav, routing groups |
| **Prompt History Overlay** | `chat-ui/prompt-history-overlay.tsx` | ✅ Done | Pill list, jump-to-turn, ESC to close |
| **Activity Shimmer** | `chat-ui/activity-shimmer.tsx` | ✅ Done | Dot grid + TextShimmer + tool chips |
| **Plan Approval Card** | `chat-ui/plan-approval-card.tsx` | ✅ Done | Todos, approve/deny/all, Cmd+Enter shortcut |
| **TextShimmer** | `chat-ui/text-shimmer.tsx` | ✅ Done | CSS-only shimmer, `data-active` toggle |
| **ChatSource / ChatSources** | `chat-ui/chat-source.tsx` | ✅ Done | Hover preview, favicon fallback, animated collapse, URL sanitization |

**CSS dependencies**: tokens `--gb-*` y reglas `[data-slot="text-shimmer"]` / `[data-slot="chat-source*"]` en `ui/app/chat-redesign.css` (importado desde `globals.css:5671`); `content-visibility` en `globals.css:748`

---

## 2. Qué falta por importar/adaptar de Reachat

### 2.1 Smart Session Grouping
**Objetivo**: Agrupar hilos en `thread-panel.tsx` / lista de threads por fecha relativa.

| Grupo | Criterio | Label sugerido |
|-------|----------|----------------|
| Hoy | `message.time` same day | "Hoy" |
| Ayer | `message.time` -1 day | "Ayer" |
| Últimos 7 días | `message.time` within 7 days | "Últimos 7 días" |
| Anteriores | resto | "Anteriores" |

**Archivos afectados**:
- `ui/app/components/app-shell.tsx` (líneas 382-409: `threadQuery` en 205, `visibleThreads` en 383; archivo de 1431 líneas)
- `ui/app/components/thread-panel.tsx` (si se usa para historial)
- `ui/app/lib/gitbot.ts` — asegurar que `ThreadFull` expone `updatedAt` o `lastMessageAt`

**Criterios de aceptación**:
- Threads se renderizan agrupados con separadores visuales (header sticky opcional)
- Cada grupo muestra count de hilos
- Colapsar/expandir por grupo (persistido en localStorage)
- Vacío: "No threads in this period"
- No rompe búsqueda existente (`threadQuery` filtra dentro de grupos)

---

### 2.2 Console vs Companion Mode
**Objetivo**: Toggle para alternar entre vista completa (sidebar + threads + chat) y vista compacta/docked (solo chat, ancho fijo ~420px, ideal 1:1).

| Modo | Descripción | Trigger |
|------|-------------|---------|
| **Console** (actual) | 3 paneles: bots | threads | chat | Default en desktop ≥1024px |
| **Companion** | Solo chat panel, flotante/docked right, width 420px, overlay sobre contenido | Toggle en TopBar + auto en viewport <768px o aspect-ratio ~1:1 |

**Archivos afectados**:
- `ui/app/components/app-shell.tsx` — layout principal, state `viewMode: "console" | "companion"`
- `ui/app/components/top-bar.tsx` — botón toggle (icon: `IconLayoutSidebarRight` / `IconWindowMaximize`)
- `ui/app/chat-redesign.css` — media queries, `--gb-companion-width`, z-index para overlay
- `ui/app/lib/user-prefs.ts` — persistir preferencia por dispositivo

**Criterios de aceptación**:
- Toggle en TopBar funciona y persiste (localStorage `gitbot-view-mode`)
- Auto-switch a Companion cuando `window.innerWidth < 768` OR `aspect-ratio ≈ 1:1` (detectado via `matchMedia`)
- En Companion: sidebar y threads se ocultan (`display: none`), chat ocupa 100% del viewport o `420px` fijo right
- Bot switcher accesible vía dropdown en TopBar (Companion) o sidebar (Console)
- Thread switcher accesible vía dropdown en TopBar (Companion) o sidebar (Console)
- Transición suave (200ms, `cubic-bezier(0.2, 0.8, 0.2, 1)`)
- No rompe onboarding, bot-maker, profile panel

---

### 2.3 Atajos de teclado globales
**Objetivo**: Navegación rápida sin mouse. Centralizado en un hook `useGlobalShortcuts`.

| Acción | Shortcut (Mac) | Shortcut (Win/Linux) | Contexto |
|--------|----------------|----------------------|----------|
| Focus composer | `⌘ K` | `Ctrl K` | Global |
| Abrir Prompt History | `⌘ ⇧ P` | `Ctrl Shift P` | Chat abierto |
| Copiar último bloque código | `⌘ ⇧ C` | `Ctrl Shift C` | Chat abierto |
| Navegar thread anterior | `⌘ ↑` / `⌘ J` | `Ctrl ↑` / `Ctrl J` | Thread list focused |
| Navegar thread siguiente | `⌘ ↓` / `⌘ K` | `Ctrl ↓` / `Ctrl K` | Thread list focused |
| Nuevo thread | `⌘ N` | `Ctrl N` | Global |
| Toggle Companion | `⌘ \` | `Ctrl \` | Global |
| Buscar bots | `⌘ ⇧ B` | `Ctrl Shift B` | Global |
| Buscar threads | `⌘ ⇧ T` | `Ctrl Shift T` | Thread list focused |
| Abrir Model Picker | `⌘ M` | `Ctrl M` | Chat abierto |
| Approve plan (si visible) | `⌘ Enter` | `Ctrl Enter` | PlanApprovalCard |
| Escape universal | `Escape` | `Escape` | Cierra overlay/menu activo |

**Archivos afectados**:
- `ui/app/hooks/use-global-shortcuts.ts` (nuevo)
- `ui/app/components/chat.tsx` — registrar shortcuts locales (composer, history, copy)
- `ui/app/components/app-shell.tsx` — registrar shortcuts globales (navegación, toggles)
- `ui/app/components/top-bar.tsx` — toggle companion shortcut
- `ui/app/lib/shortcuts.ts` (nuevo) — mapa de shortcuts, helpers `isMac()`, `formatShortcut()`

**Criterios de aceptación**:
- `useGlobalShortcuts` usa `keydown` en `window`, respeta `event.target` (no interfiere con inputs/textarea salvo `⌘K`)
- Cheat sheet accesible vía `?` o `⌘?` (modal con tabla categorizada)
- Shortcuts se desactivan en modales (onboarding, bot-maker, profile) salvo `Escape`
- No conflictos con shortcuts del navegador ni OS
- Tooltips en botones muestran shortcut correspondiente (ej. "New thread (⌘N)")

---

### 2.4 Markdown enriquecido
**Objetivo**: Elevar `RichText` (`ui/app/components/chat.tsx:471-495` memo, bloque `ChatSources` hasta ~530) a paridad con Reachat.

| Feature | Estado actual | Qué falta | Librería sugerida |
|---------|---------------|-----------|-------------------|
| Code blocks con header de lenguaje + copy | Básico (`pre` + `code`) | Header con lenguaje, botón copy animado, line numbers opcional | `rehype-pretty-code` o custom |
| Tablas con scroll horizontal limpio | GFM básico | Container `overflow-x: auto`, sticky header, max-width | CSS only |
| JSON colapsable | No | Detectar `language-json`, renderizar árbol colapsable/expandible | `json-tree-view` o custom |
| Math (LaTeX) | No | Opcional: `$...$`, `$$...$$` | `remark-math` + `rehype-katex` (solo si user opt-in) |
| Embeds (YouTube, Twitter, Figma) | Solo URLs via ChatSource | Cards ricas para dominios conocidos | Custom `remark` plugin |

**Archivos afectados**:
- `ui/app/components/chat.tsx` — `RichText` memo (líneas 471-495), `ChatSources` hasta ~530
- `ui/app/components/chat-ui/rich-text.tsx` (nuevo — extraer y expandir)
- `ui/app/lib/markdown-plugins.ts` (nuevo) — plugins de remark/rehype
- `ui/app/chat-redesign.css` — estilos para code header, copy btn, table wrapper, json tree (tokens `--gb-*` aquí)

**Criterios de aceptación**:
- Code block: muestra lenguaje top-right, copy button (icon + "Copied!" toast), opcional line numbers
- Copy usa `navigator.clipboard` con fallback `textarea.execCommand`
- Tablas: wrapper `.md-table-wrap { overflow-x: auto; max-width: 100% }`, header `position: sticky`
- JSON: render como `<details><summary>{...}</summary><pre>...</pre></details>` colapsable por defecto
- Math: detrás de flag `enableMath` en user prefs (default false), solo carga KaTeX CSS si hay math
- Embeds: `remark` plugin detecta URLs conocidas → reemplaza con componente `EmbedCard` (lazy load)
- No rompe `react-markdown` memoization actual (`RichText` memoizado por `text`)

---

## 3. División por Fases

### Fase 3 — Smart Session Grouping + Console/Companion Mode
**Duración estimada**: 2–3 semanas
**Prioridad**: Alta (mejora UX core)

| Tarea | Archivos | Bot asignado | Criterio done |
|-------|----------|--------------|---------------|
| [ ] **GIT-UI-10** Agrupar threads por fecha en app-shell | `ui/app/components/app-shell.tsx:382-409`, `gitbot.ts` | **Frontend** | Groups renderizados, collapsible, persistido |
| [ ] **GIT-UI-11** ViewMode state + toggle en TopBar | `app-shell.tsx`, `top-bar.tsx`, `user-prefs.ts` | **Frontend** | Toggle funciona, persiste, auto-switch <768px |
| [ ] **GIT-UI-12** Layout Companion (chat-only overlay) | `app-shell.tsx`, `v2-theme.css` | **Frontend** + **Diseño** | Chat docked right 420px, sidebar/threads hidden |
| [ ] **GIT-UI-13** Bot/Thread switchers en Companion mode | `top-bar.tsx`, `app-shell.tsx` | **UX/UI** | Dropdowns funcionales, keyboard accessible |
| [ ] **GIT-UI-14** QA: responsive breakpoints, transiciones, onboarding | `app-shell.tsx`, `onboarding-flow.tsx` | **QA** | Sin regresiones en 320px–1920px, dark/light |

> **Nota de riesgo Fase 3**: `ui/app/components/top-bar.tsx` tiene solo 36 líneas; el toggle Companion + dos dropdowns (bot/thread switchers) implican reescribirlo casi completo. Considerar extraer `TopBarActions` propio antes de Fase 3.

---

### Fase 4 — Atajos de teclado globales
**Duración estimada**: 1–2 semanas
**Prioridad**: Media-Alta (power users)

| Tarea | Archivos | Bot asignado | Criterio done |
|-------|----------|--------------|---------------|
| [ ] **GIT-UI-15** Hook `useGlobalShortcuts` + mapa centralizado | `hooks/use-global-shortcuts.ts`, `lib/shortcuts.ts` | **Frontend** | Registro/cleanup correcto, cheat sheet modal |
| [ ] **GIT-UI-16** Integrar shortcuts en Chat (composer, history, copy) | `chat.tsx` | **Frontend** | `⌘K`, `⌘⇧P`, `⌘⇧C` funcionan |
| [ ] **GIT-UI-17** Integrar shortcuts en Shell (navegación, toggles) | `app-shell.tsx`, `top-bar.tsx` | **Frontend** | `⌘N`, `⌘\`, `⌘⇧B`, `⌘⇧T`, `⌘M` funcionan |
| [ ] **GIT-UI-18** Tooltips con shortcuts en botones UI | `top-bar.tsx`, `chat.tsx`, `model-picker-popover.tsx` | **UX/UI** | Tooltips muestran `⌘K` etc. |
| [ ] **GIT-UI-19** QA: conflictos, accesibilidad, cheat sheet | `hooks/use-global-shortcuts.ts` | **QA** | Sin conflictos, `?` abre cheat sheet, screen reader OK |

---

### Fase 5 — Markdown enriquecido (Core)
**Duración estimada**: 2–3 semanas
**Prioridad**: Media (calidad de respuesta)

| Tarea | Archivos | Bot asignado | Criterio done |
|-------|----------|--------------|---------------|
| [ ] **GIT-UI-20** Extraer `RichText` a `chat-ui/rich-text.tsx` | `ui/app/components/chat.tsx:471-495` → nuevo archivo | **Frontend** | Componente reutilizable, tests de snapshot |
| [ ] **GIT-UI-21** Code blocks: header + copy + line numbers | `rich-text.tsx`, `chat-redesign.css` | **Frontend** + **Diseño** | Header visible, copy toast, line nums toggle |
| [ ] **GIT-UI-22** Tablas: wrapper scroll + sticky header | `rich-text.tsx`, `chat-redesign.css` | **Frontend** | Scroll horizontal, header sticky, mobile OK |
| [ ] **GIT-UI-23** JSON colapsable (detect `language-json`) | `rich-text.tsx`, `markdown-plugins.ts` | **Frontend** | `<details>` render, expand/colapsa, syntax highlight |
| [ ] **GIT-UI-24** QA: memoization, perf, edge cases | `rich-text.tsx`, `chat.tsx` | **QA** | Sin re-renders extra, 10k lines <100ms parse |

---

### Fase 6 — Markdown enriquecido (Extras opcionales)
**Duración estimada**: 1–2 semanas
**Prioridad**: Baja (opt-in)

| Tarea | Archivos | Bot asignado | Criterio done |
|-------|----------|--------------|---------------|
| [ ] **GIT-UI-25** Math (LaTeX) detrás de flag `enableMath` | `markdown-plugins.ts`, `rich-text.tsx`, `user-prefs.ts` | **Frontend** | Flag en settings, KaTeX solo carga si hay math |
| [ ] **GIT-UI-26** Embeds (YouTube, Twitter, Figma, GitHub) | `markdown-plugins.ts`, `rich-text.tsx`, `EmbedCard.tsx` nuevo | **Frontend** + **Diseño** | Cards ricas, lazy load, fallback a URL |
| [ ] **GIT-UI-27** QA: bundle size, CSP, sanitización | `markdown-plugins.ts` | **QA** | Sin XSS, bundle < +15KB gz, CSP compatible |

---

## 4. Asignación sugerida por Bot

| Bot | Responsabilidad principal | Entregables clave |
|-----|---------------------------|-------------------|
| **Frontend** | Implementación técnica, hooks, componentes, performance | `useGlobalShortcuts`, `RichText`, viewMode, grouping logic |
| **UX/UI** | Flujos, affordances, cheat sheet, tooltips, responsive behavior | Companion mode UX, shortcut discoverability, grouping UX |
| **Diseño** | Visual language, tokens, motion, dark/light, empty states | Code block header, copy toast, table wrapper, JSON tree, embed cards |
| **QA** | Regression testing, accessibility, performance, edge cases | Breakpoint matrix, keyboard nav audit, memoization perf, XSS audit |

---

## 5. Riesgos y Supuestos

| Riesgo | Probabilidad | Impacto | Mitigación |
|--------|--------------|---------|------------|
| Companion mode rompe layout en móviles con notch/safe-area | Media | Alto | Test en device real, `env(safe-area-inset-right)` en CSS |
| Shortcuts globales colisionan con browser/OS (ej. `⌘K` = search en Chrome) | Alta | Medio | `event.preventDefault()` solo cuando composer no focused; documentar en cheat sheet |
| `rehype-pretty-code` / KaTeX aumentan bundle >50KB | Media | Medio | Code-split math/embeds; lazy load solo cuando markdown los contiene |
| Grouping por fecha rompe con threads sin `updatedAt` | Baja | Alto | Fallback a `createdAt` o `messageCount > 0 ? firstMessage.time : createdAt` |
| JSON colapsable en mensajes muy grandes (>100KB) bloquea main thread | Baja | Medio | Virtualizar árbol JSON o truncar con "Show more" |
| Embeds cargan iframes de terceros (CSP, privacy) | Media | Medio | `sandbox` attr, `referrerpolicy="no-referrer"`, opt-in user pref |

---

## 6. Próximo Experimento (Más Barato)

**Validar Companion Mode demand** antes de invertir en Fase 3 completa:

1. **Fake door**: Agregar toggle "Companion" en TopBar (solo UI, no funcional) + telemetría de clicks (localStorage counter)
2. **Encuesta 1-pregunta** en onboarding: "¿Usarías una vista compacta docked para chats rápidos 1:1?" (Sí/No/Tal vez)
3. **Umbral**: Si >30% clicks o >40% "Sí" en 2 semanas → proceder con Fase 3. Si no → posponer a post-MVP.

---

## 7. Referencias

- Reachat repo: https://github.com/reaviz/reachat
- GitBot UI architecture: `ui/AGENTS.md`
- Current components: `ui/app/components/chat-ui/`
- Theme tokens: `ui/app/chat-redesign.css` (importado desde `globals.css:5671`), `globals.css:748` (`content-visibility`)
- Project sync: `docs/PROJECT_SYNC.md` (GR8R contract)