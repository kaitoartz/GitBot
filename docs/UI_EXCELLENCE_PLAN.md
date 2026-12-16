# GitBot UI Excellence Plan (Deep Audit & Multi-Phase Roadmap)

> **Objetivo:** Llevar la interfaz de GitBot al estándar de las mejores UIs agénticas de 2026, combinando lo mejor de `assistant-ui`, `Create UI`, `reaviz/reachat`, `alibaba/ChatUI` y `chatscope/chat-ui-kit-react`, sin perder la velocidad ni el motor SSE/multi-bot propio de GitBot.
>
> **Complementa:** `docs/REACHAT_PLAN.md` (no duplica tareas; extiende la arquitectura con ergonomía 1:1, flujos agénticos profundos y micro-interacciones).

---

## 1. Estado Actual (Ya implementado en Rondas 1 y 2)

- ✅ Composer píldora flotante (`chat-redesign.css` + `chat.tsx`)
- ✅ `ModelPickerPopover` con buscador e íconos por proveedor
- ✅ `PromptHistoryOverlay` con blur y salto rápido a turnos del usuario
- ✅ `ActivityShimmer` + `TextShimmer` (`background-clip: text`, `--spread`, `--duration`)
- ✅ `PlanApprovalCard` minimalista con `Approve ⌘↵`
- ✅ `ChatSource` / `ChatSources` con sanitización de URLs, favicons y preview

---

## 2. Patrones Profundos a Extraer (Por Librería)

### A. De `chatscope/chat-ui-kit-react` (Layout y Ergonomía 1:1)
1. **Sidebars Auto-Colapsables (`MainContainer` + `Sidebar`):**
   - En pantallas `1:1` o `< 1024px`, `Your bots` y `Threads` no deben robar el 45% del ancho.
   - Modo **Icon Rail** (`56px`) para `Your bots` y **Slide-Over Drawer** para `Threads` con atajo `⌘B` / `⌘\`.
2. **Separadores de Fecha (`MessageSeparator`):**
   - Divisores limpios (`Hoy`, `Ayer`, `3 dic`) dentro de hilos largos para ubicar contexto rápido.
3. **Borradores Persistentes por Hilo (*Drafts*):**
   - Inspirado en `@chatscope/use-chat` y `assistant-ui`: si escribes un prompt en `Frontend` y cambias a `Backend` o a otro hilo, el borrador se guarda en `localStorage` por `threadId` y se restaura al volver.
4. **Presencia Viva en Avatares:**
   - Indicador visual claro en cada bot del sidebar: `Idle` (gris), `Streaming` (pulso verde/cyan), `Waiting Approval` (ámbar parpadeante), `Error` (rojo).

### B. De `alibaba/ChatUI` (Acciones Rápidas y Contenido Estructurado)
1. **Barra de *Quick Replies* contextual sobre el composer:**
   - Fila horizontal scrolleable (sin scrollbar visible) de chips de 1 click.
   - **Hilo vacío:** 3–4 starter prompts específicos del rol del bot (ej. Frontend, Backend, QA).
   - **Post-turno:** acciones sugeridas según el contexto (`"Correr build"`, `"Ver diff"`, `"Mandar a QA"`, `"Hacer commit"`).
2. **Structured Rich Cards (`renderMessageContent`):**
   - Detectar o renderizar tarjetas estructuradas dentro del stream en lugar de tablas Markdown crudas:
     - **Build/Test Result Card:** badge `PASS/FAIL`, duración, conteo de errores y botón para expandir logs.
     - **Diff Summary Card:** archivos tocados (`+N / -M`) con click directo al `DiffViewer`.
     - **Bot Handoff Card:** cuando un bot delega o reporta a otro bot.

### C. De `Create UI` & `assistant-ui` (Profundidad Agéntica)
1. **Chain of Thought Timeline (`ChainOfThought`):**
   - Línea de tiempo vertical colapsable para razonamiento + tool calls agrupados por paso, con `TextShimmer` en el paso activo y duración total al cerrar (`"Thought for 4.2s · 6 tools"`).
2. **Chat Tool Expandible (`ChatTool`):**
   - Cada tool call muestra estado (`running`, `done`, `error`), input colapsable (JSON/comando), output truncado con botón `Expand` y botón `Copy` rápido.
3. **Scroll Inteligente + Botón Flotante `Scroll to Bottom`:**
   - El viewport sigue el stream automáticamente, pero **suelta el lock al instante** si el usuario scrollea hacia arriba, mostrando un botón píldora flotante `"↓ New output"` sobre el composer.
4. **Follow-up Queue Integrada en el Composer:**
   - Permitir encolar mensajes mientras el bot está en streaming con chips editables/cancelables justo encima de la píldora del composer (mejorando `queue-tray.tsx`).

### D. De `reaviz/reachat` (Productividad Power-User — ver `docs/REACHAT_PLAN.md`)
1. **Smart Session Grouping** por fecha en `thread-panel.tsx`.
2. **Console vs Companion Mode** (vista completa vs compacta).
3. **Command Palette / Atajos de teclado** (`⌘K` para saltar entre bots/hilos, `⌘↑` historial de prompts, `Esc` parar stream).
4. **Markdown Enriquecido** (bloques de código con header de lenguaje + copy, tablas con scroll horizontal limpio, JSON colapsable).

---

## 3. Plan de Ejecución por Fases (Delegable a los Bots)

### Fase 1 — Ergonomía 1:1 y Navegación (Prioridad Alta)
- **Objetivo:** Que GitBot sea comodísimo en pantallas `1:1`, ventanas divididas y móvil.
- **Entregables:**
  1. `Your bots` en modo **Icon Rail** colapsable + `Threads` en **Drawer** automático bajo `< 1024px` (`app-shell.tsx`, `thread-panel.tsx`, `chat-redesign.css`).
  2. **Drafts persistentes** por `threadId` en `localStorage` (`chat.tsx`).
  3. **Scroll inteligente** + botón flotante `ScrollToBottom` sobre el composer.
- **Asignación:** `Diseño` (CSS responsive/rail) + `Frontend` (estado de rail/drawer, drafts y scroll).

### Fase 2 — Quick Replies, Separadores y Presencia Viva
- **Objetivo:** Reducir fricción al operar múltiples bots a la vez.
- **Entregables:**
  1. `ui/app/components/chat-ui/quick-replies.tsx` (barra contextual de chips sobre el composer).
  2. `MessageSeparator` (divisores de fecha en el hilo).
  3. Badges de presencia en vivo en el sidebar (`Streaming`, `Waiting Approval`, `Error`) para saber qué bot necesita atención sin entrar al hilo.
- **Asignación:** `UX/UI` (componentes) + `Frontend` (wiring en `chat.tsx` y `app-shell.tsx`).

### Fase 3 — Profundidad Agéntica (Chain of Thought + Chat Tool + Rich Cards)
- **Objetivo:** Hacer legibles los turnos largos con 10–30 tool calls.
- **Entregables:**
  1. `ui/app/components/chat-ui/chain-of-thought.tsx` (timeline vertical colapsable con `TextShimmer`).
  2. `ui/app/components/chat-ui/chat-tool-card.tsx` (input/output expandible, estado de error, copy).
  3. `ui/app/components/chat-ui/rich-cards.tsx` (*Build Result Card* y *Diff Summary Card*).
- **Asignación:** `Diseño` + `UX/UI` + `Frontend`.

### Fase 4 — Power-User & Polish (`reachat` + QA)
- **Objetivo:** Ejecutar las fases de `docs/REACHAT_PLAN.md` (*Smart Session Grouping*, *Console/Companion Mode*, *Atajos `⌘K`*, *Markdown enriquecido*) y auditoría completa.
- **Asignación:** `Frontend` + `QA` (smoke visual en `1:1`, `16:9` y mobile, `npm run build:ui`, `npx tsc --noEmit`).

---

## 4. Criterios de Aceptación Globales

- `npx tsc --noEmit` en `ui/` pasa con `EXIT 0`.
- `npm run build:ui` pasa sin warnings bloqueantes.
- Cero overflow horizontal (`scrollWidth <= clientWidth`) en viewports `720×720` (1:1), `1280×800` y `1920×1080`.
- Todas las animaciones respetan `@media (prefers-reduced-motion: reduce)`.
- Ningún cambio rompe SSE streaming, `@mentions`, permisos, subagentes ni routing groups.
