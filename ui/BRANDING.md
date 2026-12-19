# GitBot branding

## Marca: Gamagitos

El nombre público/de producto es **Gamagitos**, servido en `https://gamagitos.gamatory.com`. Vive dentro del ecosistema `gamatory.com`, junto a Gamaflow. La paleta, las mascotas y los tokens de este documento se mantienen como base hasta el rebrand visual de la UI; este cambio de nombre no es todavía un rediseño.

Single source of truth for brand color. Check this file before adding
any color to the UI.

## Palette

| Token          | Hex     | Use                                    |
| -------------- | ------- | -------------------------------------- |
| `--brand-sun`   | #FECE00 | Primary brand, highlights              |
| `--brand-candy` | #FEA1CD | Playful accents                        |
| `--brand-ember` | #FF7300 | Energy, active states                  |
| `--brand-leaf`  | #31CC66 | Success, online                        |
| `--brand-sky`   | #00A3FE | Links, info                            |
| `--brand-honey` | #FEA501 | Warnings, pending                      |

## Surfaces (pure grayscale / deep charcoal neutrals)

| Token        | Light   | Dark (Deep Charcoal) |
| ------------ | ------- | -------------------- |
| `--bg`        | #F7F7F7 | #070708              |
| `--bg-side`   | #EFEFEF | #121214              |
| `--surface`   | #FFFFFF | #0E0E10              |
| `--surface-2` | #F0F0F0 | #18181B              |
| `--surface-3` | #E6E6E6 | #242429              |
| `--surface-active` | #FFFFFF | #232327         |
| `--text`      | #161616 | #F4F4F5              |
| `--muted`     | #717171 | #8A8A93              |
| `--faint`     | #A1A1A1 | #63636B              |
| `--border`    | #E4E4E4 | #292929              |

Radios estándar (`gb-settings-shell` aesthetic): `--radius-sm: 10px`, `--radius-md: 14px` (cards), `--radius-lg: 16px` (contenedores/modales), `--radius-full: 999px` (pills, selects y segmented controls).

## Contrato de Componentes para Agentes (Estándar Polaris / Atlassian)

Todo componente nuevo o rediseñado en `ui/` (ver vista viva en `/design-system`) debe respetar estos 5 pilares:
1. **Anatomía y Propósito (The Why):** declarar cuándo usar y cuándo NO usar el componente, y sus partes obligatorias (ej. todo modal lleva título + botón de cierre explícito).
2. **Do / Don't binarios:** máximo un botón primario por vista/modal; verbos en infinitivo/imperativo; prohibido hardcodear colores hex fuera de tokens.
3. **Edge Cases obligatorios:** definir explícitamente `Loading`, `Empty`, `Error` (sin perder input del usuario) y `Overflow` (truncado + tooltip o salto de línea).
4. **Accesibilidad (A11y técnico):** navegación por teclado (`Tab`, `Enter`, `Escape`, flechas), roles/ARIA por defecto y restauración de foco al cerrar overlays.
5. **Guías de Contenido:** Sentence case, microcopy conciso, títulos de alertas sin punto final.

Hover containers use `--surface-2`, active/selected containers use
`--surface` — no borders or rings on either. Accent (`--accent`),
`--danger`, and `--ok` keep their hues as semantic colors.

## User avatar

- `--user-avatar-bg: #FEEEA6` — light tint of `--brand-sun` for the user's
  avatar, with dark `#16161a` initials. Fixed in both modes (the bar is
  always dark).

## Logo

- Source: `Design/GitBot Logo.svg` (full lockup) and
  `Design/GitBot LogoMark.svg` (mark only). Component:
  `app/components/logo.tsx`.
- Theme-aware via vars: `--logo-ink` (body/wordmark), `--logo-eye`,
  `--logo-pupil`. Light = near-black ink, white eyes; dark = inverted.
- The red annotation path in the source files is a design guide —
  intentionally dropped, not artwork.
- The face is live: rotates between neutral and excited only, rotating every 6s with a
  flubber morph. The logo mascot is Neutral at 333/217 scale, so
  expression paths map with one scale transform. Motion (float/blink/
  gaze) is amplified ~2.5x vs the mascot files so it reads at 30px.

## Bot avatars

- Each bot gets one palette color, assigned by stable hash of its id
  (see `botTile()` in `app/components/bot-avatar.tsx`). Stable, not
  random per render — color is identity, it must not shift.
- The mascot body itself carries the bot's brand color. Artwork is
  traced from the design files (`app/components/mascot-art.tsx`,
  extracted from `Design/expressions/figma-expressions/`): shared silhouette,
  per-expression eye whites (stay white) and pupils (stay `#24211f`).
- No tile or box behind the mascot — it floats free with a soft drop
  shadow for depth: `drop-shadow(0 3px 8px rgb(0 0 0 / 0.3))`.
- Brand colors stay identical in light and dark mode — identity colors
  never change with theme.

---

## Design System contract (GIT-238)

### Fuente de verdad estética

La estética obligatoria es `gb-settings-shell` (settings-modal.tsx +
chat-redesign.css): cards redondeadas con borde sutil 1px, filas con
divisores suaves, pills/segmented controls, superficies neutras, sin ruido.
Gamagitos es SOLO guía estructural de secciones, no se copia su estilo visual.

### Tokens semánticos (globals.css)

Todos los tokens viven en `ui/app/globals.css`, definidos una sola vez para
los tres temas: `light`, `dark` y `system` (vía `prefers-color-scheme`).
No redefinir `--brand-*` ni duplicar valores.

| Categoría | Tokens clave | Tema |
|-----------|-------------|------|
| Surfaces | `--bg`, `--surface`, `--surface-2`, `--surface-3`, `--surface-active`, `--surface-glass`, `--surface-glass-2` | light / dark / system |
| Text | `--text`, `--text-2`, `--text-3`, `--muted`, `--faint`, `--placeholder` | light / dark / system |
| Borders | `--border`, `--border-strong`, `--border-subtle` | light / dark / system |
| Semantic | `--accent`, `--ok`, `--danger`, `--warn`, `--info` (+ glow variants) | light / dark / system |
| Brand | `--brand-sun`, `--brand-candy`, `--brand-ember`, `--brand-leaf`, `--brand-sky`, `--brand-honey` | identity (no change) |
| Typography | `--font-sans`, `--font-mono`, `--text-*` scale | shared |
| Spacing | `--space-1`..`--space-16` (base 4pt) | shared |
| Shape | `--radius-sm`..`--radius-full` | shared |
| Elevation | `--shadow-card`, `--shadow-card-hover`, `--shadow-pop`, `--shadow-drag` | light / dark |
| Motion | `--duration-*`, `--ease-*`, `--transition-control` | shared |

### Primitivos de botones (ds- prefix en globals.css)

- `ds-btn-primary` — fondo `--text`, color `--bg`, hover opacidad 0.88
- `ds-btn-secondary` — fondo `--surface-2`, borde 1px `--border`
- `ds-btn-ghost` — fondo transparente, hover `--surface-2`
- `ds-btn-danger` — fondo `--danger`, color #fff
- `ds-btn-icon` — 32x32, fondo `--surface-2`, sin borde visible
- Estados: `:hover`, `:active` (scale 0.97), `:disabled` (opacidad 0.45), `:focus-visible` (outline 2px `--accent`)

### Inputs y controles

- `ds-input`, `ds-select`, `ds-textarea` — borde 1px `--border`, radius `--radius-full`, focus ring `--accent`
- `ds-search` — pill con lupa integrada
- `ds-checkbox`, `ds-radio` — acento `--accent`, disabled opacidad 0.45
- `ds-switch` — pill 42x24, off `--surface-2` alpha, on `--brand-sun`
- `ds-btn-seg` — segmented control pill-shaped, activo fondo `--text` color `--bg`

### Feedback y overlays

- `ds-alert-*` (danger/ok/warn/info) — color-mix sobre `--danger`/`--ok`/`--warn`/`--info` al 8% bg, 40% border
- `ds-toast` — fondo `--surface-active`, borde `--border`, sombra `--shadow-card`
- `ds-badge-*` (brand/ok/warn/danger/info/ghost) — pill, color-mix sobre token de marca
- `ds-pill-*` (online/away/offline/working) — status dot + texto
- `ds-progress` / `ds-progress-indeterminate` — barra 6px, fondo `--surface-2`

### Data display

- `ds-card` — fondo `--surface`, borde 1px `--border`, radius `--radius-md`
- `ds-avatar` (sm/lg/xl) — círculo, fondo token de marca, iniciales `#16161a`
- `ds-progress-row` — label + barra + porcentaje

### Página viva

Ruta `/design-system` → `ui/app/components/design-system/showcase.tsx`.
Muestra todos los componentes reales con switcher Light/Dark/System que
escribe `data-theme` en `<html>` y persiste en `localStorage` (`gitbot-theme`).

### Propuesta para ui/AGENTS.md (no editar)

Agregar bajo "Conventions for new changes":

> - Los componentes de UI nuevos usan las clases `ds-*` de
>   `ui/app/globals.css` (estética gb-settings-shell, tokens de
>   `ui/BRANDING.md`). No definir colores hex nuevos ni duplicar tokens.
> - La página de referencia del Design System vive en `/design-system`
>   y muestra todos los primitivos con switcher Light/Dark/System.

---

## Migración de primitives a `ui/components/ui/*` (Design System oficial)

Tabla para que los agentes sepan qué componente de
`ui/components/ui/*` usar en vez de `<button>`, `<input>`, `<select>`,
`<modal>` u otros elementos sueltos. Fuente de verdad visual: vista viva en
`/design-system`.

| Primitive (`ui/components/ui/*`) | Cuando usarlo | Cuando NO usarlo |
|----------------------------------|---------------|------------------|
| `Button` | Acciones primarias/secundarias/ghost/destructive, icon buttons, submit de formularios. | Nunca más de un primario por vista/modal; nunca para navegación simple (usar enlace). |
| `Input` | Campos de texto, email, password, number, search con label asociado. | Sin label visible ni aria-label; no para texto largo multilinea (no existe Textarea en los 10). |
| `Select` | Desplegables de opciones con valor único, trigger + contenido. | `<select>` nativo; multiselect (no soportado por los 10). |
| `Switch` | Estados encendido/apagado (binarios persistentes), preferencias. | Acciones inmediatas (usar Button); tri-state (no soportado). |
| `Badge` | Etiquetas cortas, estados, pills de categoría, chips. | Textos largos (truncan); botones/actions (usar Button). |
| `Tabs` | Navegación entre paneles de una misma vista, rol tablist. | Más de un nivel de anidación profundo; usar Dialog para contenido aislado. |
| `Dialog` | Modales con título, descripción, acciones y cierre explícito. | Más de un modal a la vez; toast/notificación (usar Badge o Dialog pequeño). |
| `Tooltip` | Texto auxiliar breve en hover sobre íconos o controles sin label. | Información crítica (usar label visible); contenido interactivo. |
| `Separator` | División visual entre secciones o grupos de ítems. | Reglas decorativas pesadas; reemplazo de bordes de card. |
| `Card` | Contenedores con header/título/descripción/contenido/footer. | Cards dentro de cards con doble borde; contenedores simples sin estructura. |

**Nota:** Checkbox, Radio, Textarea, Alert, Toast, Avatar, Progress y Status pill
no existen como primitives en `ui/components/ui/*` (solo los 10 listados arriba).
Reutilizar `Badge` para pills/estados y `Card` como contenedor hasta que existan
primitives dedicados.
