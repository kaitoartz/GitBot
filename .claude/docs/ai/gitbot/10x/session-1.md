# 10x Analysis: GitBot (@gitbot-hq/gitbot)
Session 1 | 2026-11-07 | skills: game-changing-features + cro

## Current Value
CLI + servidor local (`gitbot start`) que pone un agente de código (Claude Code, Codex,
OpenCode) en el navegador de cualquier dispositivo de tu red: bots reutilizables con
instrucciones propias, threads, QR/Tailscale para acceso remoto, panel Next.js. En su
evolución interna de hoy, además: routing groups con failover/rotación de modelos,
presupuestos diarios por modelo, watchdogs (turnos colgados, salida degenerada), skills,
marketplace de bots (proxy), presets de equipo (`gitbot team --apply`), catálogo de modelos
con probe. Se usa en producción real para construir GamaFlow con un equipo de 8 bots.

## The Question
¿Qué convierte a GitBot de "panel para agentes" en algo que nadie puede vivir sin ello?

---

## Massive Opportunities

### 1. Teams App-Store: equipos completos instalables en un comando
**What**: El marketplace hoy es un proxy; el preset `scripts/presets/team-webapp.json` +
`gitbot team --apply` ya prueban el mecanismo. Faltan: registro curado de team-packs por
stack (Next.js SaaS, Rails, Flutter), reviews, versionado, "esto es lo que este equipo hizo
en mis repos".
**Why 10x**: hoy un usuario configura 1 bot; instalar un EQUIPO entero —orquestador,
QA, frontend, docs— probado por otro, con routing/failover incluido, es el efecto red que
cambia la categoría de "panel" a "plataforma de mano de obra IA".
**Unlocks**: distribución orgánica (los packs son la adquisición), creadores tipo skill,
pricing pro por packs privados. **Effort**: High. **Risk**: calidad/garbage de packs.
**Score**: 🔥

### 2. Cost-intelligence: el router que aprende qué modelo basta
**What**: Ya se registran tokens por modelo y reasoning por thread (ledger, spentToday,
usage). Faltan: benchmarks automáticos (probe de calidad por tarea tipo), y que el failover
prefiera "el modelo MÁS BARATO que pase el gate de calidad", no El siguiente de la lista.
**Why 10x**: une el dolor #1 del usuario de agentes (costo impredecible) con un moat
compuesto: cada turno generado anota datos que mejoran el routing. Nadie más tiene la data
de qué modelo terminó qué tarea con qué QA.
**Effort**: Medium. **Score**: 🔥

### 3. GitBot as headless: API del equipo para terceros
**What**: HTTP API ya existe — documentarla como producto ("corré un equipo de agentes sin
UI: POST /runs"): webhooks de entrada (commit, issue, Slack), result-events de salida, tokens
de usuario. GamaFlow sería el primer cliente (embed).
**Effort**: Medium. **Risk**: seguridad multiusuario. **Score**: 👍

## Medium Opportunities

### 1. Confiabilidad enlatada como selling point ("dead-team detector")
Hoy resolvimos: zombis por doble-bind, turnos busy eternos, JSON silencioso, output
degenerado. Empaquetar: página /health con uptime por bot, alerta cuando un bot mejora
(reglas de watchdog visibles), `gitbot doctor` que sondea agentes/modelos antes de arrancar.
**Why 10x**: el miedo #1 a escribir código con agentes es QUE SE CUELGUE SILENCIOSAMENTE;
nadie lo resuelve de frente. **Effort**: Low-Medium. **Score**: 🔥

### 2. De turnos a PRs: ciclo completo revisado por humano
Los bots ya tocan archivos; falta el pulido: branch por bot → PR con diff resumido ->
gatillo de approvals desde el panel → permisos (existen) atados al review. **Effort**: 
**Score**: 👍

### 3. Skills de bot compartibles con un click
skills.ts existe; npm cero fricción: desde el marketplacestack "añadir esta skill a tus 8
bots" (capability packs), versionadas. **Score**: 👍

## Small Gems

1. **`gitbot doctor`**: un comando que diagnostica (agentes disponibles, modelos vivos,
   puertos, lock) — transforma el onboarding y las horas de debugging de hoy en 10s.
   **Effort**: Low. **Score**: 🔥
2. **Demo GIF en el README + quickstart de 3 líneas**: hoy el README es funcional, no vendedor.
   **Effort**: Low. **Score**: 🔥
3. **Modo free-first por defecto**: al crear un bot, que el combobox sugiera primero los
   free/probed-OK del catálogo (el probe ya existe en scripts/magpie-catalog.mjs).
   **Effort**: Low. **Score**: 👍
4. **Run summary compartible** (run-summary.tsx existe): link read-only del resumen del turno
   — viral entre equipos. **Effort**: Low. **Score**: 👍

---

## Recommended Priority

### Do Now
1. doctor + quickstart/README brutal (gems 1-2): el CAC de un CLI es el README.
2. Dead-team detector visible en UI (Medium 1): el diferenciador de confianza Hoy.

### Do Next
1. Massive 1 (Teams App-Store MVP: curar 5 packs primeros).
2. Medium 2 (PRs revisados) — desbloquea equipos serios.

### Explore (strategic bets)
1. Massive 2 (routing por costo/calidad) — necesita data acumulada: arrancá a loguearla HOY.
2. Massive 3 (headless API) — valida con GamaFlow como cliente interno.

### Backlog
- Multi-usuario/rbac del servidor (hoy: red local + Tailscale).

---

## CRO: la "página de conversión" de GitBot (npm + GitHub README)

Página: npmjs.com/package/@gitbot-hq/gitbot + github.com/gitbot-hq/GitBot#readme
Meta de conversión: `npm install -g @gitbot-hq/gitbot` → primera corrida con 1 bot y 1 modelo.
Tráfico: búsquedas de agentes/coding + boca a boca.

### Quick Wins
1. **Hero específico con el gancho real**: la description actual ("Run Claude Code... from
   any device") es buena, pero el README debe abrir con demo GIF + "un equipo de agentes
   desde tu navegador en 2 minutos".
2. **Quickstart de 3 comandos** destacado (instalar, start, QR al celular): el QR/POC del
   panel es el momento "wow" — ponelo primero.
3. **Keywords SEO en npm**: faltan "ai team", "ai agents orchestration", "failover", "llm
   routing" — hoy solo 8 keywords genéricas.
4. **Badges + install count**: CI badge ya hay; sumar npm downloads y "PRs welcome".

### Alto impacto
- **Página de features con screenshot por flujo** (panel móvil por QR, watchdog, routing).
- **Presets/team packs como galería de entrada** ("instalá un equipo web completo") — CTA
  secundaria que sube el ticket de adopción.
- **Prueba social**: contadores de bots desplegados, casos GamaFlow-style.

### Test ideas
- README con GIF arriba vs. texto: tasa de instalación (pypi/npm proxies suelen medirlo).
- "works with your existing Claude/OpenCode subscription" vs. públicos genéricos.
- CTA móvil explícito ("escaneá el QR y corre tu bot desde el celular").
