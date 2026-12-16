# UX/UI — memoria de trabajo

## 2026-12-07 · Paso 2 — consolidación de CSS y fix de mojibake

### Qué hice
- **CSS canónico verificado:** `ui/app/chat-redesign.css` contiene las 5 clases de control (`.gb-model-option`, `.gb-plan-card`, `.gb-history-pill-text`, `.gb-activity-row`, `.gb-plan-btn--approve`). La hoja paralela fue eliminada.
- **Eliminado** `ui/app/components/chat-ui/chat-redesign.css` (ya fusionado por Diseño).
- **Quitado** `import "./chat-redesign.css"` de los 4 componentes (los 4 tenían `had=True → still=False`).
- **Corregido mojibake** en `model-picker-popover.tsx`:
  - `L135` (antes ~L136): `No models match No models match "{query}".›.` → `No models match &ldquo;{query}&rdquo;.` (HTML entities; React renderiza curly-quotes).
  - `L162` (antes ~L163): `\u00b7` literal → bytes `C2 B7` (UTF-8 de U+00B7 `·`).
- Todas las escrituras de bytes con `WriteAllText/WriteAllBytes` + `UTF8Encoding($false)` (sin BOM).

### Verificación
- `npx tsc --noEmit` en `ui/` → **TSC_OK**
- `npm run build:ui` desde raíz → **BUILD_OK** (Compiled 7.6s, 9/9 páginas estáticas, 23 top-level entries)

### Pendiente (sin cambios)
- Integrar los 4 componentes en `chat.tsx` (tarea de Frontend).
- Alta de tarea en `docs/PROJECT_SYNC.md` (tarea del Orquestador, sugerido `GIT-CHAT-UI-1`).

## 2026-12-07 · Paso 3 — TextShimmer + ChatSource/ChatSources

### Qué hice
- **`text-shimmer.tsx`** — `TextShimmer`: único `<span>` con `data-slot="text-shimmer"`, `data-active`. Acepta `active?` (default `true`), `className`, `children` y todos los `ComponentProps<"span">`. El CSS canónico ya define la animación `gb-text-shimmer` que lee `--spread` y `--duration` vía CSS custom properties. No desmonta el elemento al cambiar `active → false`; solo cambia `data-active`.
- **`chat-source.tsx`** — Dos exports con subcomponentes:
  - `ChatSource` (root + `Trigger`, `Icon`, `DocumentIcon`, `Title`, `Preview`): hover/focus open/close con `openDelay`/`closeDelay` (200 ms default), Escape cierra; `Trigger` renderiza `<a>` si href segura o `<span role="button">` si no; `Icon` carga favicon con `loading="lazy"` / `referrerPolicy="no-referrer"` y fallback a inicial; `sourceType` inferido de `href`.
  - `ChatSources` (root + `Trigger`, `Content`, `List`): controlled (`open`+`onOpenChange`) y uncontrolled (`defaultOpen`), `disabled`, `aria-expanded`, Escape cierra; `Content` usa `grid-template-rows: 0fr/1fr` del CSS canónico para expand animado.
  - Todos los `data-slot="chat-source*"` y `data-source-type` presentes.
- **`activity-shimmer.tsx`** — Reemplazado el `<span className="gb-activity-label">` por `<TextShimmer className="gb-activity-label">`.

### Verificación
- `npx tsc --noEmit` → **limpio** (sin output).
- No se tocó `chat.tsx` ni el CSS canónico.

### Notas para Frontend / Orquestador
- `ChatSources.Trigger` siempre inyecta el chevron `IconChevronDown`; si quieren un trigger 100% custom, pueden usar el slot de contenido de la raíz directamente.
- `ChatSource.Preview` desaparece del DOM cuando `open=false` (retorna null) — no afecta a-11y porque `role="tooltip"` no necesita permanecer en el árbol.
- `--spread` y `--duration` se pasan como CSS custom properties (style={{ "--spread": "6ch", "--duration": "2s" } as React.CSSProperties}) o vía Tailwind si se definen en la config.


### Qué hice
Creé `ui/app/components/chat-ui/` con 4 componentes modulares `"use client"` + la hoja de estilos compartida:

- `chat-redesign.css` — **no existía** en el repo. Definí ahí todas las clases `.gb-*` (popover de modelos, overlay de historial, shimmer de actividad, tarjeta de aprobación) usando los tokens de `app/globals.css` (`--surface`, `--border`, `--accent`, `--radius-*`, `--duration-*`, etc.) y `prefers-reduced-motion`.
- `model-picker-popover.tsx` — buscador + lista filtrable, ícono por proveedor, check en el activo. Props: `models`, `value`, `onSelect`, `open`, `onClose`. Posiciona arriba (`bottom: 100% + 8px`) con scrim fixed z-55 / panel z-60, igual que `.composer-permission-menu`/`.menu-scrim` del chat actual. Teclado: ↑/↓/Enter/Escape; foco al input al abrir.
- `prompt-history-overlay.tsx` — overlay full-screen con `backdrop-filter: blur(14px)`, píldoras alineadas a la derecha, click → `onJump(id)` + `onClose()`, X y Escape. Bloquea scroll del body mientras está abierto.
- `activity-shimmer.tsx` — dot-grid 3×3 animado, texto con shimmer, fila de chips con dot de estado (`running|done|ok|error|failed|pending`). `role="status" aria-live="polite"`.
- `plan-approval-card.tsx` — tarjeta oscura forzada (independiente del tema), badge shield, título, descripción, to-dos opcionales, Deny / Approve all opcional / Approve blanco píldora. Atajo Cmd/Ctrl+Enter. Agregué `onView?: () => void` opcional (no estaba en el contrato) para cubrir la variante "Deny / View".

### Verificación
- `npx tsc --noEmit` en `ui/` → limpio.
- No toqué `ui/app/components/chat.tsx` (integra Frontend).

### Hallazgos / riesgos
- **Gap de contexto**: la tarea decía "clases `.gb-*` definidas en chat-redesign.css", pero ni el archivo ni las clases existían. Las creé desde cero con la paleta real del proyecto. Si el orquestador/UX tenía otro spec visual, revisar `chat-redesign.css` antes de integrar.
- El CSS se importa desde cada componente (`import "./chat-redesign.css"`); Next 16 permite CSS global en componentes del `app/` y lo deduplica.
- `model-picker-popover` requiere un contenedor `position: relative` en el composer (mismo requisito que el menú de routing actual).
- El atajo Cmd/Ctrl+Enter de la tarjeta escucha en `window`: si se montan varias tarjetas a la vez, todas disparan `onApprove`. Frontend debe renderizar solo la solicitud activa (o pedir un prop `active`).

### Pendiente (para el orquestador / Frontend)
- Integrar los 4 componentes en `chat.tsx` (badge de modelo, historial de prompts, indicador de actividad, perm-card/plan).
- Decidir si `chat-redesign.css` se importa una sola vez desde `globals.css` en vez de por componente.
- Agregar la tarea al `docs/PROJECT_SYNC.md` (no lo edité para no pisar IDs del orquestador). Sugerido: `GIT-CHAT-UI-1`.

## 2026-12-07 · Revisión menor de ChatSources

- `chat-source.tsx:310-317`: `toggle` ahora usa `useCallback`; listener Escape usa `[open, toggle]` y conserva cleanup.
- `chat-source.tsx:18-33`: `sanitizeHref` ahora rechaza controles C0/DEL y prefijos `\\`, normaliza barras invertidas antes de validar y bloquea `//` protocol-relative.
- Verificación: `npx tsc --noEmit` en `ui/` limpio tras el build; `npm run build:ui` desde raíz completado. Primer typecheck concurrente con build falló por carrera al recrear `.next/types`, no por tipos; repetición secuencial pasó.

## 2026-12-07 · Fake door Companion Mode

- `ui/app/components/top-bar.tsx:1-44`: marcado client; botón Companion antes de `{actions}`, registra click y muestra “Coming soon” tras activarse. Props y UserChip intactos.
- `ui/app/components/onboarding-flow.tsx:1-210`: encuesta Yes / No / Maybe en hero, antes de acciones; registra respuesta, oculta tras responder, muestra agradecimiento. Estado inicial sincronizado desde `hasAnsweredCompanionSurvey()` al montar.
- Verificación: `npx tsc --noEmit` en `ui/` limpio. No se tocó CSS, lib, `chat.tsx`, tablero, artefactos generados ni git.
