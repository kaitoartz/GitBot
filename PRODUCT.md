# PRODUCT — Gamagitos (contexto estratégico para skills de diseño)

## Qué es
Gamagitos (https://gamagitos.gamatory.com) es un SaaS multi-usuario y también self-hosted para correr agentes de IA (bots) en el navegador sobre repos de GitHub. UI en `ui/` (Next.js 16 + React + Tailwind v4), backend Node/SSE/OpenCode en `src/`. Marca pública: **Gamagitos** (ecommerce/gamatory.com).

## Personalidad (3 rasgos)
1. **Premium sereno** — carbón profundo (#070708/#0e0e10/#121214/#18181b), hairlines #292929, sin ruido visual (estética `gb-settings-shell`).
2. **Directo y técnico** — flujos claros: login → elegir repo → chat con agentes; microcopy sentence case, conciso, sin adornos.
3. **Confiable** — estados explícitos (Loading/Empty/Error/Overflow), accesibilidad real (teclado, ARIA, foco) y seguridad visible (BYOK write-only, nunca mostrar secretos).

## Referencia de interfaz
- Vista viva oficial: `/design-system` (`ui/app/components/design-system/showcase.tsx`).
- Fuente de verdad visual: `ui/BRANDING.md` (paleta, superficies, contrato Polaris/Atlassian de 5 pilares) y `ui/app/globals.css` (tokens).

## Estilos/patrones a EVITAR
- Colores hex fuera de tokens (prohibido hardcodear).
- Gradientes decorativos, sombras pesadas, glassmorphism, neon, ilustraciones ruidosas.
- Cards dentro de cards con doble borde; más de un botón primario por vista/modal.
- Copiar el look de GamaFlow (solo guía estructural de secciones, NO su estilo visual).
- Texto generico tipo marketing; usar microcopy funcional y claro.
- Romper keys/rutas internas heredadas (`GITBOT_*`, `.gitbot/`, `gitbot-*`): solo texto visible cambia.

## Accesibilidad
- WCAG 2.2 AA como mínimo (contraste, foco visible, `prefers-reduced-motion`), navegación completa por teclado (Tab/Enter/Escape/flechas), roles/ARIA por defecto, restauración de foco al cerrar overlays.
- Todo estado must have: Loading, Empty, Error (sin perder input del usuario), Overflow (truncado + tooltip o salto de línea).
