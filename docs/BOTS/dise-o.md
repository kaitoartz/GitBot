# Diseño — memoria de trabajo

## 2026-12-07 · Rediseño del chat (v1)

### Qué hice
- Creé `ui/app/chat-redesign.css`: sistema de estilos modular con prefijo `.gb-`, dark-first,
  inspirado en assistant-ui / Create UI (superficies `#141414` / `#1b1b1b`, hairlines `#262626`).
- Agregué `@import "./chat-redesign.css";` al final de `ui/app/globals.css`.
- No toqué `ui/app/components/chat.tsx` ni lógica de negocio (regla del pedido).

### Decisiones visuales
- Tokens propios `--gb-*` declarados en `:root` (nombres únicos, no colisionan con `--surface` etc.),
  así cada clase `.gb-` funciona aunque Frontend no agregue un wrapper.
- `.gb-chat` solo fija `color-scheme: dark`, `font-family` y `color`. Tema claro vía
  `[data-theme="light"] .gb-chat` (requiere el wrapper).
- Tipografía: se respeta `--font-sans` / `--font-mono` del repo (BRANDING dice stacks de sistema,
  sin webfonts). NO se introdujo Syne/Inter.
- Escala: usa `--text-*` y `--space-*` existentes con fallbacks literales.
- Movimiento: `--gb-ease` / `--gb-ease-spring`; shimmer y dot-grid con loops; todo desactivado
  bajo `prefers-reduced-motion`.
- Radios: pill `999px`, card `18px`, md `12px`, sm `9px`.
- Ring de progreso con `@property --gb-progress` + `conic-gradient` + mask.

### Inventario de clases (handoff a Frontend)
1. Composer: `.gb-composer-dock`, `.gb-composer-pill` (+ `.is-multiline`, `.is-dragover`),
   `.gb-composer-attach`, `.gb-composer-input`, `.gb-composer-model` (+ `-dot`, `-name`, `-caret`),
   `.gb-composer-history`, `.gb-composer-send` (+ `.is-stop`, `.gb-stop-glyph`), `.gb-composer-actions`.
2. Popover: `.gb-model-popover`, `.gb-model-search` / `-input`, `.gb-model-list`, `.gb-model-group-label`,
   `.gb-model-row` (+ `[aria-selected="true"]` / `.is-active`), `.gb-model-icon`, `.gb-model-copy`,
   `.gb-model-name`, `.gb-model-meta`, `.gb-model-check`, `.gb-model-empty`.
3. Historial: `.gb-history-overlay` (blur 10px), `.gb-history-head`, `.gb-history-close`,
   `.gb-history-list`, `.gb-history-pill` (derecha, cola inferior-derecha), `.gb-history-time`, `.gb-history-empty`.
4. Actividad/tools: `.gb-activity`, `.gb-dot-grid`, `.gb-activity-shimmer`, `.gb-activity-elapsed`,
   `.gb-tool-chip-row`, `.gb-tool-chip` (+ `.is-running`, `.is-done`, `.is-error`), `.gb-tool-chip-name/-file`.
5. Aprobación: `.gb-approval-card`, `.gb-approval-head`, `.gb-approval-badge`, `.gb-approval-heading`,
   `.gb-approval-title`, `.gb-approval-desc`, `.gb-approval-progress`, `.gb-approval-ring`,
   `.gb-approval-progress-value`, `.gb-approval-todos`, `.gb-approval-todo` (+ `.is-active`, `.is-done`),
   `.gb-todo-dot`, `.gb-approval-actions`, `.gb-btn-secondary`, `.gb-btn-primary`.
6. Burbujas: `.gb-thread`, `.gb-msg` (+ `-user`, `-assistant`), `.gb-bubble-user`, `.gb-md`,
   `.gb-inline-code`, `.gb-code-block`, `.gb-msg-actions`, `.gb-msg-action` (+ `.is-copied`),
   `.gb-msg-meta`, `.gb-caret`.

### Verificación
- `npm run build` en `ui/` OK (Next 16.3.5 webpack). Webpack inlina el `@import` final:
  el CSS emitido contiene `.gb-composer-pill`, `.gb-approval-card`, `@property --gb-progress`, etc.
- Nota: aunque el import quedó "al final" como pidió el usuario, css-loader lo hoistea; no rompe.

### Pendiente / siguiente
- Frontend debe cablear las clases en `chat.tsx` (composer, popover de modelos, overlay de historial,
  actividad, approval card, burbujas). Yo NO edité ese archivo.
- Para tema claro, envolver el chat en `.gb-chat`.
- No agregué tarea al kanban de `docs/PROJECT_SYNC.md` (el pedido limitó los archivos a crear);
  si Orquestador quiere tracking, crear una entrada `GIT-CHAT-6` o similar.

## 2026-12-08 · Ola final de UI (6 bloques)

### Qué hice
- Extendí SOLO `ui/app/chat-redesign.css` (+~990 líneas, 3185 totales). No toqué ningún `.tsx`.
- Bloques agregados al final del archivo, con el mismo sistema `--gb-*` y data-slots:
  1. **Smart Session Grouping**: `[data-slot="session-group"]`, `-header` (sticky `top:0`, blur, compacto
     uppercase), `-label`, `-count` (pill), `-body`, `-chevron`. Chevron rota -90° al colapsar vía
     `[data-collapsed="true"]`, `[data-state="closed"]` o `[aria-expanded="false"]`; body se oculta igual.
  2. **Companion mode**: `[data-view-mode="companion"]` oculta `.side` y `.tray-main > .threads`
     (`width:0 !important`, opacity, pointer-events, transition 200ms), esconde `.side-handle`, `gap:0`
     en `.tray-main`, centra `.chat-col` (`--gb-companion-max: 900px`) y aplica `env(safe-area-inset-*)`
     en `.tray`. Estilos completos de `[data-slot="companion-switcher"]` (+ `-trigger`, `-icon`, `-name`,
     `-chevron`, `-menu`, `-search`, `-item`, `-empty`).
  3. **Quick Replies**: fila horizontal scrolleable sin scrollbar (`scrollbar-width:none` +
     `::-webkit-scrollbar{display:none}`), `scroll-snap`, chips píldora con hover limpio.
  4. **ScrollToBottom**: píldora flotante `position:absolute` anclada arriba del composer
     (`bottom: calc(100% + 12px)`), estado `[data-visible="true"]`/`.is-visible`, flecha + label.
  5. **MessageSeparator**: divisor con `::before/::after` (hairline) y label central (Hoy/Ayer).
  6. **ChainOfThought**: rail vertical con `::before`, dot `::after` (o `cot-step-marker`), estados
     running/done/error vía `data-status`. **ChatToolCard**: card colapsable, chevron que rota,
     body con `grid-template-rows` 0fr→1fr y badges de estado (`chat-tool-card-status`) con dot.
- Tema claro: agregué un bloque global `[data-theme="light"] { --gb-* }` porque estos componentes viven
  fuera de `.gb-chat` (TopBar, thread panel) y no heredaban el set light existente.
- `prefers-reduced-motion` desactiva transiciones/animaciones de todos los bloques; `forced-colors`
  da bordes/texto CanvasText. Breakpoint 640px ajusta companion y quick replies.

### Verificación
- `postcss.parse` OK (401 reglas), llaves balanceadas (419/419).
- `npm run build` en `ui/` OK (Next 16.3.5 webpack, TypeScript OK, 9 páginas).

### Decisiones / notas
- Los selectores de companion asumen que Frontend pone `data-view-mode="companion"` en un ancestro
  (`.page`/`.page-body`). Los sidebars reales son `.side` y `.tray-main > .threads` (el chat vive dentro
  de `.tray`, por eso NO oculto `.tray`).
- ScrollToBottom asume que se renderiza dentro de `.gb-composer-dock` (ancestro posicionado).
- Smart Session Grouping: header sticky `top:0` funciona dentro de `.side-scroll-region` / `.threads-list`.

### Pendiente / handoff a Frontend
- Cablear los data-slots nuevos en `app-shell.tsx` (grupos + data-view-mode + switchers),
  `chat.tsx` (quick replies, scroll-to-bottom, separadores, CoT, tool card) y `top-bar.tsx`.
- Persistencia `gitbot-view-mode`, auto-switch <768px y localStorage de colapso quedan del lado TSX.
- Tracking kanban: esto cubre visualmente GIT-UI-10..14 (CSS). No edité `docs/PROJECT_SYNC.md` por la
  regla estricta del pedido; Orquestador puede marcar el avance de CSS.
