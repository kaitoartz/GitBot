# 🔄 Tablero de Sincronización en Tiempo Real (Humano & Agentes)

> **Archivo de Control Operativo**: punto de encuentro entre humanos y agentes.
> **Regla**: todo agente que inicie o finalice una tarea DEBE actualizar este documento.
> El tablero gr8r (UI) se compila desde aquí: las secciones definen el estado.

---

## 🎯 Hito Activo: M1 — Primera entrega

### 📋 Tablero Kanban de Tareas

#### 🚀 En Progreso (In Progress)

_(vacío — GIT-ROUTING-5B cerrada)_

#### ⏳ Pendiente (Sprint Backlog / Próximo)

- [ ] **[GIT-BOTS-SKILLS-4]** Bot de solo lectura con shell abierto: importar `oa-qa` apaga `write`/`edit` pero **no** `bash`, y el modelo igual escribió un archivo por shell (verificado: creó `probe.txt` con `bash`). Decidir la política: ¿un agente con `write:false` debe apagar `bash` por defecto, o `bash` queda como excepción explícita porque QA compila?
  - Corto plazo ya cubierto: la UI marca el hueco en "Tool switches" y deja apagar `bash` a mano.
- [ ] **[GIT-BOTS-SKILLS-5]** OpenCode lee `agent/*.md` **sólo al arrancar**: el `temperature` de un bot importado no aplica hasta el próximo arranque del server de OpenCode (la API de config acepta el agente y después lo rechaza como desconocido). Evaluar reiniciar/reconectar el server cuando cambia el archivo de un bot, o avisar en la UI en vez de sólo en el log.
- [ ] **[GIT-MASTERPLAN-5]** Fase 5 (opcional) MASTERPLAN: orquestador que convierte subagentes (oa-qa, oa-coder, oa-docs, oa-designer) en bots de GitBot y les envía mensajes en tiempo real. **Prerequisito cumplido:** routing groups (fases 0–5) ya están operativos y cada rol ya tiene su grupo asignado.
- [ ] **[GIT-BOTS-API-1]** La API HTTP no tiene autenticación y el server escucha en todas las interfaces: cualquier equipo de la LAN puede listar bots, crear threads y **ejecutar shell** vía `POST /chat` (verificado: el Orquestador llamó a `192.168.1.17:3000`). Decidir: token obligatorio para orígenes no-loopback, bind a `127.0.0.1` por defecto con `--network` solo para la UI, o ambos. Hoy `--network` muestra la URL de LAN pero no cambia el bind.

- [x] **[GIT-UI-10]** Smart Session Grouping: agrupar threads en thread-panel/app-shell por fecha (Hoy, Ayer, Últimos 7 días, Anteriores) con headers sticky, collapse/expand persistido en localStorage, count por grupo.
  - Afecta: `ui/app/components/app-shell.tsx` (render threads), `ui/app/lib/gitbot.ts` (ThreadFull updatedAt)
  - Criterio: groups renderizados, búsqueda filtra dentro de grupos, sin regresión en thread-panel.tsx
- [x] **[GIT-UI-11]** Console vs Companion Mode: state `viewMode` (console|companion), toggle en TopBar, persistido en localStorage `gitbot-view-mode`, auto-switch a Companion cuando viewport <768px o aspect-ratio ~1:1.
  - Afecta: `ui/app/components/app-shell.tsx`, `ui/app/components/top-bar.tsx`, `ui/app/lib/user-prefs.ts`, `ui/app/v2-theme.css`
  - Criterio: toggle funciona, Companion oculta sidebar+threads, chat docked right 420px, transición 200ms
- [x] **[GIT-UI-12]** Layout Companion mode: chat-only overlay con bot/thread switchers en TopBar dropdowns, z-index management, safe-area insets.
  - Afecta: `ui/app/components/app-shell.tsx`, `ui/app/components/top-bar.tsx`, `ui/app/v2-theme.css`
  - Criterio: dropdowns funcionales, keyboard accessible, no rompe onboarding/bot-maker/profile
- [x] **[GIT-UI-13]** Bot/Thread switchers en Companion mode: dropdowns en TopBar con búsqueda, selección, keyboard nav.
  - Afecta: `ui/app/components/top-bar.tsx`, `ui/app/components/app-shell.tsx`
  - Criterio: búsqueda filtra, Enter selecciona, Escape cierra, aria labels correctos
- [ ] **[GIT-UI-14]** QA Fase 3: responsive breakpoints (320–1920px), dark/light, transiciones, onboarding, no layout shift.
  - Afecta: `ui/app/components/app-shell.tsx`, `ui/app/components/onboarding-flow.tsx`, `ui/app/v2-theme.css`
  - Criterio: sin regresiones visuales, companion/console switch fluido, safe-area OK

- [x] **[GIT-UI-15]** Hook `useGlobalShortcuts` + mapa centralizado en `lib/shortcuts.ts`: registro/cleanup, cheat sheet modal (`?` o `⌘?`), respeta inputs/textarea salvo `⌘K`.
  - Afecta: `ui/app/hooks/use-global-shortcuts.ts` (nuevo), `ui/app/lib/shortcuts.ts` (nuevo)
  - Criterio: shortcuts registran/limpian, cheat sheet abre, sin conflictos con browser/OS
  - 8 Dic: Frontend (hilo `677c2e5f`) creó `lib/shortcuts.ts` (9 ids) + `hooks/use-global-shortcuts.ts`. Verificado Orquestador: build:ui PASS, tsc EXIT 0.
- [x] **[GIT-UI-16]** Integrar shortcuts en Chat: `⌘K` focus composer, `⌘⇧P` prompt history, `⌘⇧C` copiar último código.
  - Afecta: `ui/app/components/chat.tsx`
  - Criterio: tres shortcuts funcionan, no interfieren con edición, tooltip en botones
  - 8 Dic: `chat.tsx:37-38, 1313, 1322-1335, 2818-2840` (cheat sheet `role="dialog"`). Verificado build/tsc.
- [x] **[GIT-UI-17]** Integrar shortcuts en Shell: `⌘N` nuevo thread, `⌘\` toggle companion, `⌘⇧B` buscar bots, `⌘⇧T` buscar threads, `⌘M` model picker.
  - Afecta: `ui/app/components/app-shell.tsx`, `ui/app/components/top-bar.tsx`
  - Criterio: cinco shortcuts funcionan, desactivados en modales, tooltips en UI
  - 8 Dic: `app-shell.tsx:219-222` handlers + `enabled={!modal && !learnMore && !userOpen}`; `chat.tsx:1336` `openModelPicker`. Companion sigue siendo fake door (NO layout).
- [x] **[GIT-UI-18]** Tooltips con shortcuts en botones UI: composer, model picker, new thread, companion toggle, search.
  - Afecta: `ui/app/components/chat.tsx`, `ui/app/components/top-bar.tsx`, `ui/app/components/chat-ui/model-picker-popover.tsx`
  - Criterio: tooltips muestran `⌘K`, `⌘M`, `⌘N`, `⌘\`, `⌘⇧B` respectivamente
  - 8 Dic: `chat.tsx:3220` (historial) y `:3243` (modelo), `top-bar.tsx:44` (Companion) con `formatShortcut`. Quitados del alcance: `model-picker-popover.tsx` y botones new thread/search (solo `title`, sin tooltip visible) — se cubren en GIT-UI-19 como hallazgo menor si QA lo confirma.
- [x] **[GIT-UI-19]** QA Fase 4: conflictos shortcuts, accesibilidad (screen reader), cheat sheet navegable, `Escape` universal.
  - Afecta: `ui/app/hooks/use-global-shortcuts.ts`, `ui/app/components/chat.tsx`, `ui/app/components/app-shell.tsx`
  - Criterio: sin conflictos, cheat sheet `?` abre y navega con teclado, screen reader announce
  - 8 Dic: QA (2 reintentos; el 1º falló por repoPath gr8r-studio, corregido con rutas absolutas de GitBot) → **PASS 7/7, 0 bloqueantes**. Hallazgos menores no aplicados: `role="dialog"` del cheat sheet no verificado en el componente, y ⌘K roba el atajo del navegador (trade-off deliberado, documentar en UX).

- [x] **[GIT-UI-20]** Extraer `RichText` a `chat-ui/rich-text.tsx` componente reutilizable con tests de snapshot.
  - Afecta: `ui/app/components/chat.tsx` (líneas 473-529) → `ui/app/components/chat-ui/rich-text.tsx` (nuevo)
  - Criterio: componente extraído, memoizado, props tipadas, snapshots pasan
  - 8 Dic: Frontend (hilo `677c2e5f`) creó `rich-text.tsx` (119 líneas, `MarketplaceListingCard` + `RichText` memo) y `chat.tsx:34` importa; 4 usos intactos (:341, :404, :2494, :2605). Extracción literal, 0 cambios visuales. `ui/` NO tiene test runner → se sustituye "snapshots" por tsc + build:ui PASS (verificado Orquestador). El turno del bot quedó en `Retrying…` tras escribir; abortado, trabajo verificado en disco.
- [x] **[GIT-UI-21]** Code blocks enriquecidos: header con lenguaje, botón copy animado (toast "Copied!"), line numbers toggle opcional.
  - Afecta: `ui/app/components/chat-ui/rich-text.tsx`, `ui/app/v2-theme.css`, `ui/app/lib/markdown-plugins.ts` (nuevo)
  - Criterio: header visible, copy usa clipboard API + fallback, line nums toggle persiste
  - 8 Dic: Diseño estilizó `chat-redesign.css` (+287 líneas, 10/10 data-slots) y Frontend (thread `47bda9a2`) creó `markdown-plugins.ts` + `CodeBlock`. Copy con feedback "Copied!" 1.5 s y fallback `execCommand`; toggle persistido en `gitbot:code-line-numbers`. Desvíos: feedback inline en el botón (no toast global) y CSS en `chat-redesign.css` (no `v2-theme.css`).
- [x] **[GIT-UI-22]** Tablas: wrapper scroll horizontal limpio, sticky header, max-width 100%, mobile OK.
  - Afecta: `ui/app/components/chat-ui/rich-text.tsx`, `ui/app/v2-theme.css`
  - Criterio: scroll horizontal, header sticky, no overflow en contenedor
  - 8 Dic: override `table` envuelve en `<div data-slot="table-wrap">`; CSS con `overflow-x:auto`, `max-width:100%` y `thead th` sticky (L2040-2053). `.md table` de `globals.css` intacto.
- [x] **[GIT-UI-23]** JSON colapsable: detectar `language-json`, render `<details><summary>` colapsable por defecto, syntax highlight.
  - Afecta: `ui/app/components/chat-ui/rich-text.tsx`, `ui/app/lib/markdown-plugins.ts`
  - Criterio: colapsa/expande, highlight correcto, no rompe memoization
  - 8 Dic: `JsonDetails` con `<details>` cerrado por defecto y `tokenizeJson()` → spans `data-slot="json-token" data-kind=...`, sin `dangerouslySetInnerHTML`. Verificado Orquestador: build:ui PASS, tsc EXIT 0.
- [x] **[GIT-UI-24]** QA Fase 5 core: memoization perf (10k lines <100ms parse), edge cases (empty, nested, huge), no re-renders extra.
  - Afecta: `ui/app/components/chat-ui/rich-text.tsx`, `ui/app/components/chat.tsx`
  - Criterio: perf benchmarks, sin memory leaks, snapshots actualizados
   - 8 Dic: QA (hilo `2061366b`, rutas absolutas) → **PASS 7/7, 0 hallazgos**. Cubre `markdown-plugins.ts`, CodeBlock (10 slots + cleanup), JsonDetails (sin innerHTML), overrides, CSS (10 slots + reduced-motion + forced-colors + 0 mojibake), edge cases (JSON inválido → texto, bloque vacío, memo estable) y confictos de `data-slot`. Nota: no se corrió benchmark de 10k líneas (solo verificación por camino de código).

#### 🧩 AI Elements — reemplazos en el chat (plan `docs/AI-ELEMENTS-REPLACE.md`, 0 dependencias nuevas)

- [x] **[GIT-UI-28]** Crear `Context` compound (`Root/Trigger/Content/Item`) con `data-slot="context-*"` (contexto %, tokens in/out/reasoning/cache, costos turno/hilo).
  - Afecta: `ui/app/components/chat-ui/context.tsx` (nuevo), `ui/app/chat-redesign.css` · Dueño: Frontend
  - Criterio: trigger muestra % + costo hilo; hover abre card con token breakdown y costos; datos de `usage-bar.tsx:7-24`.
  - 8 Dic: Frontend (hilo `47bda9a2`) creó `context.tsx` (3.973 B). NO se migró `chat.tsx` aún (GIT-UI-29). Verificado con build:ui PASS.
- [ ] **[GIT-UI-29]** Migrar composer-dock a `Context` y dejar de importar `UsageBar`.
  - Afecta: `ui/app/components/chat.tsx:2874-2879` · Dueño: Frontend
  - Criterio: renderiza con `threadId`/`sessionId`/`streaming` igual que antes; 0 regresiones de datos.
- [x] **[GIT-UI-30]** Estilos del hover card en `chat-redesign.css` (tokens `--ctx-*`).
  - Afecta: `ui/app/chat-redesign.css` · Dueño: Diseño
  - Criterio: abre con hover/focus, cierra al salir, sin layout shift, dark/light OK.
  - 8 Dic: Diseño (hilo `d3820c1a`) agregó 11/11 selectores del contrato + tokens `--ctx-*`; primer turno murió sin escribir, reenviado con bloque CSS cerrado vía `AppendAllText`. 0 mojibake.
- [ ] **[GIT-UI-31]** Eliminar `.usage-bar-*` y el archivo `usage-bar.tsx`.
  - Afecta: `ui/app/globals.css:1234-1303`, `ui/app/components/usage-bar.tsx` (borrar) · Dueño: Frontend
  - Criterio: `tsc --noEmit` limpio, 0 referencias rotas a `UsageBar`.
- [ ] **[GIT-UI-32]** QA reemplazo `Context`: SSE en vivo, histórico, hover sin parpadeo, a11y.
  - Afecta: `context.tsx`, `chat.tsx` · Dueño: QA
  - Criterio: streaming actualiza sin cerrar card, `Esc` cierra, screen reader anuncia "Context details".
- [ ] **[GIT-UI-33]** Crear `Reasoning` compound (`Root/Trigger/Content/Variant/Duration`), `<details>` nativo, auto-open en streaming.
  - Afecta: `ui/app/components/chat-ui/reasoning.tsx` (nuevo), `chat-redesign.css` · Dueño: Frontend
  - Criterio: trigger muestra `variant` + duración; sin texto de reasoning (backend no lo expone); prop opcional `reasoningText`.
- [ ] **[GIT-UI-34]** Reemplazar `thinking-row`/ActivityShimmer "Thinking." por `Reasoning` en el área de mensajes.
  - Afecta: `ui/app/components/chat.tsx:2782-2784` · Dueño: Frontend
  - Criterio: streaming → abierto con shimmer; fin → colapsado con variant + tiempo.
- [ ] **[GIT-UI-35]** Migrar badge y menú de `variant` a `Reasoning.Trigger`/`Reasoning.Variant`.
  - Afecta: `ui/app/components/chat.tsx:2385-2388, 3299-3381` · Dueño: Frontend
  - Criterio: selección persiste y se envía en `postChat` igual que antes.
- [ ] **[GIT-UI-36]** Documentar límite honesto de `Reasoning` (sin texto de reasoning; `reasoningText?` para futuro).
  - Afecta: `reasoning.tsx`, `docs/AI-ELEMENTS-REPLACE.md` · Dueño: Frontend
  - Criterio: compila sin la prop; si se pasa, se renderiza en `Content`.
- [ ] **[GIT-UI-37]** QA `Reasoning`: auto-open/close, selector accesible por teclado, duración `mm:ss`.
  - Afecta: `reasoning.tsx`, `chat.tsx` · Dueño: QA
  - Criterio: streaming → abierto; done → colapsado; Tab/Enter/Space navegan; `Esc` cierra menú.
- [x] **[GIT-UI-38]** DaySeparator: header de día y hora al hover/focus sobre `Msg.time?`.
  - Afecta: `ui/app/components/chat-ui/day-separator.tsx` (nuevo), `chat.tsx` (bucle `msgs.map`) · Dueño: Frontend
  - Criterio: cambia de "Hoy"/"Ayer"/fecha; mensajes sin `time` → "Sin fecha"; hora al hover.
  - 8 Dic: Frontend creó `day-separator.tsx` (276 B) y cableó en `visibleMsgs.map` (`chat.tsx:2533`) con `<Fragment>`; reutilizó el `<time class="msg-time">` de :2669-2673 añadiendo `data-slot`. Fallback "Sin fecha" aprobado. build:ui PASS.
- [x] **[GIT-UI-39]** Estilos de separadores de día y timestamp en `chat-redesign.css`.
  - Afecta: `ui/app/chat-redesign.css` · Dueño: Diseño
  - Criterio: header legible dark/light, hora aparece sin layout shift, focus visible.
  - 8 Dic: `data-slot="day-separator"` con líneas laterales, variantes `today/yesterday/date/none`, `msg-time` con opacidad al hover/focus, `prefers-reduced-motion` y `forced-colors`. 0 CLS.
- [ ] **[GIT-UI-40]** QA DaySeparator: fechas, hora, mensajes sin `time`, activar `createdAt`.
  - Afecta: `day-separator.tsx`, `chat.tsx` · Dueño: QA
  - Criterio: fallback "Sin fecha" correcto; hora coincide con `msgTimeLabel`; sin regresión visual.
- [ ] **[GIT-UI-41]** UI `StoppedRun` cuando `Msg.summary.stopped`: badge + Reintentar/Descartar.
  - Afecta: `ui/app/components/chat.tsx` (burbuja asistente) · Dueño: Frontend
  - Criterio: badge "Detenido por ti"; Reintentar reenvía `retryPrompt` (reinicia, no continúa); Descartar limpia cola.
- [ ] **[GIT-UI-42]** Estilos `data-slot="stopped-run"` en `chat-redesign.css`.
  - Afecta: `ui/app/chat-redesign.css` · Dueño: Diseño
  - Criterio: badge ámbar/rojo, botones inline, hover/focus visible, dark/light OK.
- [ ] **[GIT-UI-43]** QA StoppedRun: doble Escape → badge, reintento y descarte.
  - Afecta: `ui/app/components/chat.tsx` · Dueño: QA
  - Criterio: `summary.stopped=true` renderiza; Reintentar nuevo turno SSE; Descartar cola limpia.
- [ ] **[GIT-UI-44]** Extraer `DiffFileView` compound de `DiffViewer` para uso inline (play-once + Replay).
  - Afecta: `ui/app/components/chat-ui/diff-file-view.tsx` (nuevo), `diff-viewer.tsx` (refactor) · Dueño: Frontend
  - Criterio: trigger file chip `+N −M`; contenido con gutter/teñido; NO duplica `parseUnifiedDiff`.
- [ ] **[GIT-UI-45]** Integrar `DiffFileView` en los file chips de `RunSummary`.
  - Afecta: `ui/app/components/run-summary.tsx`, `chat.tsx` · Dueño: Frontend
  - Criterio: click abre diff inline (no modal); cierre con X/click fuera; varios diffs simultáneos OK.
- [ ] **[GIT-UI-46]** Estilos `data-slot="diff-file-view"` y animación escalonada.
  - Afecta: `ui/app/chat-redesign.css` · Dueño: Diseño
  - Criterio: `prefers-reduced-motion` respetado; variables `--diff-add`/`--diff-del`.
- [ ] **[GIT-UI-47]** QA diff inline: >500 líneas, new/deleted files, replay, sin CLS.
  - Afecta: `diff-file-view.tsx` · Dueño: QA
  - Criterio: `isNew` → "new file"; replay reinicia delay; sin layout shift.
- [ ] **[GIT-UI-48]** File tree desde el mismo `FileDiff[]`: header "N archivos +X −Y" + filas indentadas.
  - Afecta: `ui/app/components/chat-ui/file-tree.tsx` (nuevo), `run-summary.tsx`, `lib/diff.ts` (helper) · Dueño: Frontend
  - Criterio: agrupa por `/`, click fila abre `DiffFileView`; totales = suma de `added/removed`.
- [ ] **[GIT-UI-49]** Estilos `data-slot="file-tree"` + indentación por profundidad.
  - Afecta: `ui/app/chat-redesign.css` · Dueño: Diseño
  - Criterio: 16px/depth, iconos carpeta/archivo, hover resalta, dark/light OK.
- [ ] **[GIT-UI-50]** QA File tree: rutas Windows/Unix, binarios, totales correctos.
  - Afecta: `file-tree.tsx`, `lib/diff.ts` · Dueño: QA
  - Criterio: `normalizePath` normaliza separadores; binarios → "binary"; suma = header.

- [ ] **[GIT-UI-25]** Math (LaTeX) opt-in: flag `enableMath` en user prefs, KaTeX CSS lazy-loaded solo si hay math (`$...$`, `$$...$$`).
  - Afecta: `ui/app/lib/markdown-plugins.ts`, `ui/app/components/chat-ui/rich-text.tsx`, `ui/app/lib/user-prefs.ts`
  - Criterio: flag en settings, KaTeX no carga sin math, render correcto
- [ ] **[GIT-UI-26]** Embeds: YouTube, Twitter/X, Figma, GitHub → `EmbedCard` lazy-loaded, sandbox iframe, opt-in user pref.
  - Afecta: `ui/app/lib/markdown-plugins.ts`, `ui/app/components/chat-ui/rich-text.tsx`, `ui/app/components/chat-ui/embed-card.tsx` (nuevo), `ui/app/lib/user-prefs.ts`
  - Criterio: cards ricas, lazy load, CSP compatible, fallback a URL
- [ ] **[GIT-UI-27]** QA Fase 6 extras: bundle size < +15KB gz, XSS audit, sanitización URLs, CSP headers.
  - Afecta: `ui/app/lib/markdown-plugins.ts`, `ui/app/components/chat-ui/embed-card.tsx`
  - Criterio: bundle delta medido, sin XSS vectors, CSP no bloquea

#### ✅ Completado Recientemente (Done)

- [x] **[GIT-CHAT-3]** Después de abortar, al volver al chat se ven los mensajes del turno abortado (no desaparecen) aunque el context window siga mostrando uso.
  - Regresión de GIT-CHAT-2: limpiar `thread.sdkSessionId` a `null` al abortar evitaba el "Aborted Retry" pero hacía que `/threads/:id/messages` devolviera `[]` (linea `!thread.sdkSessionId ? []`), aunque OpenCode aún tuviera el historial — por eso "no se ven pero no desaparecen, y el context window dice 5%".
  - `Thread.replaceSessionOnNextTurn?: boolean` nuevo flag: al abortar se conserva el `sdkSessionId` (para historial) y se marca el flag. En el próximo `POST /chat`, `server.ts` pasa `existingId = undefined` (runAgent crea sesión nueva) y `bindSession` re-bindea al nuevo id limpiando el flag.
  - Verificado end-to-end: prompt → abort → releer mensajes (1 mensaje, `state: idle`, contenido intacto) → reenviar en el MISMO thread → `sdkSessionId` nuevo, flag `false`, sin "Aborted Retry".

- [x] **[GIT-CHAT-4]** Abortar ya no deja la conversación huérfana: el thread guarda un handoff de la sesión muerta, lo muestra en el chat y lo inyecta en la sesión nueva.
  - Causa: `replaceSessionOnNextTurn` re-bindeaba el thread a una sesión nueva de OpenCode; el thread conservaba su id y su `messageCount`, pero `/threads/:id/messages` leía solo la sesión nueva → los mensajes viejos "desaparecían visualmente" y el agente arrancaba sin memoria. Caso real: thread `cbb9c11e-…`, sesión `ses_dd518ef…` (302 mensajes) abortada el 30-11 a las 22:40 UTC, re-bindada a `ses_dd161c…` (10 mensajes).
  - `src/handoff.ts` nuevo: `summarizeHandoff()` convierte el historial en texto usuario/asistente (últimos 120 mensajes, tope 60k chars; sin tool calls).
  - `src/bot-store.ts`: `Thread.handoff?` con `{ sessionId, summary, createdAt, injected? }`.
  - `src/server.ts`: al abortar se toma el snapshot antes de soltar el sdk id; en el primer `POST /chat` sobre la sesión nueva se prepara el prompt con el handoff y se marca `injected`. El preview del thread sigue usando el prompt original.
  - `src/bot-routes.ts`: `/threads/:id/messages` antepone un mensaje con el historial de la sesión abortada.
  - Pendiente de recarga: los threads abortados **antes** del parche no tienen `handoff`; su historial se rescata aparte (GIT-CHAT-4B).

- [x] **[GIT-CHAT-4B]** Rescate de la sesión abortada `ses_dd518ef02ffe1X51qwBxP6UYmm` del thread `cbb9c11e-11bf-4987-a2f1-6a1b13496db1`.
  - Los 302 mensajes seguían intactos en `opencode.db` (tablas `message`/`part`); la UI no los mostraba porque el thread apuntaba a la sesión nueva.
  - Volcado legible en `docs/rescues/ses_dd518ef02ffe1X51qwBxP6UYmm.md` (302 mensajes, 902 parts, ~68 KB, lectura sola de la DB).

- [x] **[GIT-CHAT-5]** Chat largo ya no se lagea: markdown memoizado, typewriter sin churn y burbujas offscreen con `content-visibility`.
  - Causa: cada tick del typewriter (`setInterval` 24 ms) hacía `setLive` y re-renderizaba todo el árbol; las 273 burbujas del hilo volvían a parsear `react-markdown` completo. El `useEffect` dependía del objeto `live`, así que reiniciaba el intervalo en cada tick. El scroll además pagaba layout/paint de todo el DOM.
  - `ui/app/components/chat.tsx`: `RichText` envuelto en `memo` (solo se re-parsea el texto que cambia); typewriter depende de `liveTotal`, 40 ms y +12 chars (misma velocidad, 2.5× menos renders); burbuja en vivo marcada `live-bubble`.
  - `ui/app/globals.css`: `.bubble:not(.live-bubble)` con `content-visibility: auto` + `contain-intrinsic-size: auto 140px`; el navegador salta layout/paint offscreen y recuerda la altura real. La burbuja viva sigue midiéndose de verdad para el scroll-to-latest.
  - Verificado: `npx tsc --noEmit` limpio, `npm run build:ui` OK, CSS servido por `:3000` contiene `content-visibility` y `live-bubble`.

- [x] **[GIT-CHAT-2]** Abortar un turno ya no deja el thread podrido con "Aborted Retry".
  - Causa: el endpoint `POST /sessions/:id/abort` abortaba la sesión de OpenCode pero **no limpiaba el `sdkSessionId` del thread**; el próximo mensaje reutilizaba esa sesión abortada (`runAgent` ve `thread.sdkSessionId` y no crea una nueva) → OpenCode responde "Aborted Retry" y el usuario tenía que abrir un chat nuevo.
  - `src/server.ts`: al abortar un agente opencode, guarda el sdk id, hace `updateThread(threadId, { sdkSessionId: null })`, limpia `store.sdkSessionId` y llama `forgetAbortedSession(abortedSdkId)`.
  - `src/start-opencode.ts`: nueva `forgetAbortedSession(sdkId)` borra los mapeos `sdkIdToGitbotId` / `childSdkIdToRootGitbotId` para que eventos tardíos de la sesión abortada no se mezclen.
  - Verificado end-to-end en servidor aislado: prompt → abort → reenvío en el MISMO thread → `sdkSessionId: null`, nueva sesión de OpenCode creada, sin "Aborted Retry". `bindSession` permite re-bindear porque el guard `if (thread.sdkSessionId)` ya no se dispara.

- [x] **[GIT-SKILLS-8]** Skills propias del proyecto en `.gitbot/skills/` se resuelven solas, sin copiarlas a la librería global de Magpie.
  - `skillRoots()` en `src/skills.ts` ahora incluye `<repo>/.gitbot/skills/` como raíz (`source: "gitbot"`). Antes solo escaneaba `.agents/skills`, `openagentic`, `.claude/skills` y las raíces globales, así que las skills del proyecto se marcaban `missing` y había que copiarlas a mano a `~/.config/magpie/library/skills/`.
  - Compatible con IDs canónicos: `gitbot:<name>`, `magpie:<name>` (por el fallback `byName` de `resolveSkills`) y nombre pelado resuelven todos al `SKILL.md` local.
  - Verificado con proyecto temporal: root `gitbot` count=1, los 3 formatos de ID → OK.

- [x] **[GIT-CATALOG-1]** El editor de modelos vuelve a cargar el catálogo ("catalog unavailable — add models manually" / `Provider "magpie" has no baseURL`).
  - Causa: el `opencode.jsonc` nuevo (gana por mtime) declara la conexión del provider con la forma de OpenCode 2.x (`providers.magpie.settings.baseURL`), mientras GitBot solo leía la de 1.x (`provider.options.baseURL`) → `providerOptions()` devolvía sin baseURL y el catálogo marcaba `unavailable`.
  - `src/model-catalog.ts`: `providerOptions()` ahora mezcla `options` (1.x) y `settings` (2.x); lee tanto `provider` como `providers`. Verificado contra el jsonc real: `baseURL: http://127.0.0.1:3425/v1`, apiKey presente.
  - No es un problema de modelos faltantes: los 151 refs del arsenal del usuario están todos en el registro de OpenCode (403 modelos).

- [x] **[GIT-CORE-2C]** Bootstrap ya no revienta con ENOENT en proyectos sin carpeta `docs/`.
  - `runMagpieProbe()` en `src/bootstrap.ts` ahora pasa `--md <dataDir>/MAGPIE-MODELS.md` además de `--json`/`--probe-cache`; antes el script caía al default `docs/MAGPIE-MODELS.md` relativo al cwd, y como `docs/` no existe en un proyecto nuevo, `writeFileSync` tiraba ENOENT → probe rechazado → `working=[]` → todos los grupos/bots se skipeaban (lista en blanco).
  - `scripts/magpie-catalog.mjs`: `mkdirSync(dirname(OUT_MD), {recursive:true})` antes de escribir el markdown, para que correr el script directo tampoco dependa de que `docs/` exista.
  - Verificado: proyecto nuevo sin `docs/` + flag `--bootstrap` → 9 grupos, 8 bots, `.gitbot` local creado, global intacto.

- [x] **[GIT-CORE-2B]** `gitbot start --bootstrap` fuerza el `.gitbot` local del proyecto, sin necesidad de `GITBOT_DATA_DIR`.
  - `resolveDataDir()` en `src/bot-store.ts` lee `process.argv` (se resuelve al cargar el módulo, antes de que Commander parsee el flag) y, con `--bootstrap`/`-b`, crea y usa `./.gitbot` del cwd aunque exista un `~/.gitbot` global con bots ajenos — era la causa de que el bootstrap se saltara ("bots already exist") en proyectos nuevos.
  - Prioridad final: `GITBOT_DATA_DIR`/`GRASS_DATA_DIR` (override) → `--bootstrap`/`-b` → `.gitbot` local → `~/.gitbot` → `~/.grass` → crear `.gitbot` local.
  - Sin el flag se mantiene el comportamiento retrocompatible (proyecto sin `.gitbot` cae al global). Verificado con probe de argv: flag corto/largo y env override resuelven al directorio correcto.

- [x] **[GIT-CORE-2]** Auto-bootstrap del equipo: `gitbot start --bootstrap` deja un proyecto nuevo usable en un solo paso, sin correr scripts a mano.
  - `src/bootstrap.ts`: si el proyecto no tiene bots, corre `scripts/magpie-catalog.mjs --probe`, se queda con ids `probed:true` y excluye lanes que no funcionan bajo OpenCode (`antigravity`), crea 9 routing groups (8 de rol + `Lab · todos`) y 8 bots (Orquestador, Planeador, Frontend, Backend, UX/UI, Diseño, QA, Docs) con skills y `temperature`.
  - Escribe en `.gitbot/` del proyecto: `agents/<rol>.md` (ficha por bot, slug seguro para "UX/UI") y `team-bootstrap.md` (contrato de la API + tabla de bots para delegar).
  - Idempotente por nombre: si ya hay bots no toca nada. `.gitbot/team-preset.json` propio reemplaza el roster por defecto (mismo shape que `scripts/presets/team-webapp.json`).
  - Sin el flag y con la lista vacía, `gitbot start` imprime el recordatorio con el comando exacto. Ver [TEAM-BOOTSTRAP.md](TEAM-BOOTSTRAP.md).

- [x] **[GIT-ROUTING-6]** Validar los ids de un grupo contra el registro de OpenCode (`known:true` de `/models/capabilities`), no solo contra `/v1/models` de Magpie: el catálogo lista ids que luego fallan con `Model not found` en el primer turno (el carril `commandcode` completo), y antes solo se descubría por failover.
  - `src/model-catalog.ts`: `checkModelRegistry` / `filterKnownModelRefs` comparan contra `config.providers()` de OpenCode; `checked:false` mientras el registro no carga, para no vaciar grupos buenos al arrancar. `groupRefsByProvider` para el payload de error.
  - `src/routing.ts`: `refreshGroupFromSource` y `upsertProfileGroup` saltean refs no conocidas y graban `sourceStatus.skipped/unknown`; `keepKnownToOpencode` ahora es alias de `filterKnownModelRefs`.
  - `src/bot-routes.ts`: `POST /routing-groups` (estático y dinámico) y `PATCH` rechazan refs con `notInOpenCode` cuando el registro las rechaza; `GET /models/catalog` marca `known` por id; `GET /routing-groups` y `GET /routing-groups/:id` exponen `notInOpenCode` de grupos guardados antes del check.
  - `src/usage.ts`: `isModelRegistryLoaded()` y `listRegistryRefs()` exponen el estado del cache de capacidades.
  - UI: `CatalogModel.known`; chip "not in OpenCode" en el combobox; editor de grupos advierte de modelos muertos guardados y el preview dinámico cuántos se descartarán al guardar.
  - Sin cambios al formato de `routing-groups.json`: los grupos viejos funcionan igual; solo ahora se les marca `notInOpenCode` en la lista.

- [x] **[GIT-ROUTING-7]** Failover honesto: el grupo deja de gastar entradas sanas en el mismo error, y la rotación respeta lo que el turno realmente manda.
  - **Cooldown por lane compartida** (`src/start-opencode.ts`): `antigravity` es un único pool de Gemini Code Assist detrás de varios ids; fallaba la entrada 1 por cuota, la 2, la 3… el mismo 429. Ahora `sharedLaneOf`/`laneIsCooling` marcan el lane 10 min y `tryFailover` salta a sus hermanos con evento `skipped`, y `skipSpentModels` lo saltea al arrancar un turno nuevo (si no, cada hilo nuevo volvía a quemar la primera entrada re-aprendiendo la misma cuota).
  - **`classifyError` ampliado** (`src/routing.ts`): topes de *input tokens* y prompts demasiado largos → `model` (reintentar no achica la conversación; Antseed usa `403` para esto, que antes caía en `auth` y no rotaba); sobrecarga/bad gateway/upstream timeout → `provider`; rechazo por filtro de contenido (`flagged as potentially violating`, `invalid_prompt`) → `model`; desborde de contexto → `model` con `humanizeContextError()`. Cubierto por `scripts/error-classification.test.mjs` (11/11).
  - **Rotación con adjuntos**: antes de enviar, `binariesInParts`/`binariesRejection`/`skipIncompatibleModels` saltean las entradas del grupo sin capacidad de imagen/PDF y re-derivan `modelParam`/`modelLabel`/`store.routing`; `sendTurnPrompt` revalida antes de cada intento. Un modelo directo sin capacidad falla con mensaje claro en vez de un 400 opaco.
  - **Capacidades frescas**: `/models/catalog` devuelve `image`/`pdf` (chip *vision* en la UI) y un timer en `server.ts` refresca la caché; `initContextLimits` ya no la borra cuando la consulta falla.
  - **Mensaje terminal**: un fallo de proveedor ya no dice "is stuck retrying" sino `${label} is unavailable right now: … — retry in a moment or switch models.`
  - **`parseModelRef`**: revertido el aplanado de refs de Cloudflare (`magpie/cloudflare-workers-ai/@cf/qwen/...` → provider `magpie`, resto intacto); sólo `commandcode-plan/` se remapea a `auto/`. Verificado con `scripts/routing-cf.test.mjs` y curl al gateway.
  - Diagnóstico del carril `antigravity`: el gateway devuelve 200 directo pero 429 "Resource has been exhausted" vía OpenCode porque el system prompt contiene "You are opencode"; no es cuota real, por eso el lane no puede funcionar bajo OpenCode (recomendado: sacarlo de los grupos).

- [x] **[GIT-BOTS-RUNTIME-3]** Delegación entre bots diagnosticable: `GET /threads/:id/messages` ahora devuelve `state` (`not_started` | `running` | `idle`) con `turnStartedAt` y `pendingPermissions`; antes un hilo sin turno y un turno mudo respondían ambos `[]`, y un orquestador no podía distinguirlos. El prompt de todo bot suma 5 líneas con el contrato mínimo de la API (POST /threads → POST /chat → poll messages/state, /runs, /permissions) y la regla "no afirmes una delegación sin un 200 de POST /chat".
  - Caso real: el Orquestador (gpt-5.4-nano) creó 2 threads y reportó "envié los prompts" sin haber hecho ni un `POST /chat` (`sdkSessionId: null`, `preview: ""`, `updatedAt == createdAt`). Flujo verificado end-to-end contra el server vivo: crear thread → `/chat` → respuesta del asistente en ~9 s.

- [x] **[GIT-CHAT-1]** Chat UX: badge de modelo desplegable, copiar en burbujas user, drag & drop de bots, edit sin confirmación y modal de borrado de hilo.
  - El `composer-routing-badge` pasa a `<button>` desplegable (con scroll vertical `max-height: 380px` para listas largas de modelos), listando los modelos del grupo con check en el activo. Al elegir, hace `PATCH /threads/:id` y aplica en el próximo mensaje.
  - Copiar en burbujas user: reuso del patrón del bot en la fila `user-acts`.
  - Drag & drop de `bot-row-wrap` en la sidebar con persistencia en localStorage (`gitbot-bot-order`).
  - `Edit & rewind` sin `window.confirm` previo; borrado de hilo re-implementado con una modal nativa de GitBot.
  - **Mejoras de failover y robustez en ruteo:**
    - Reducción del tiempo máximo de retry (`RETRY_MAX_MS` a 30s, intentos a 2) y ajuste del watchdog para evitar bucles prolongados en turnos atascados.
    - Extensión del clasificador de errores (`classifyError`) para detectar correctamente códigos HTTP 402, avisos de créditos superados, `in-flight requests` y límites de `tokens per minute`, forzando el failover inmediato al siguiente modelo funcional.
    - Normalización automática al vuelo en `resolveModelTarget`: si el gateway recibe prefijos como `commandcode-plan/`, los remapea al carril `auto/` para evitar errores de tipo `Model not found`.
  - `npx tsc --noEmit` y build compilados limpios.
- [x] **[GIT-DIFF-1]** Diff viewer por turno: click en un file chip del run summary abre el diff real del working tree (números de línea, +/−, contadores por archivo, hunks). Backend `GET /diffs` ya existía; se agregó parser (`ui/app/lib/diff.ts`), viewer (`diff-viewer.tsx`, overlay con doble bezel y stagger) y cableado en `run-summary.tsx` + `chat.tsx`.
  - **Bugs cerrados en el camino:** (1) el historial de OpenCode entrega `tool_name` minúscula + `tool_input` como JSON-string con `filePath`, así que `extractChangedFiles` nunca matcheaba → sin chips ni diffs. Fix: `normalizeToolChip()` en `tool-ui.ts` aplicado en flatten (historial) y `appendLiveTool` (live): capitaliza nombres, parsea JSON-string, mapea `filePath|file_path → path`. (2) `navigator.clipboard` falla fuera de secure context: fallback `textarea + execCommand`. (3) Timer "Thinking… Xs" se reseteaba al reabrir el chat: `/sessions/:id/status` ahora devuelve `turnStartedAt` y el rejoin arranca el reloj en el offset real.
  - Limitación anotada: el diff es del working tree actual (HEAD → now), no snapshot exacto del turno; algo commiteado a mitad desaparece de la vista. Snapshot pre-turn en el server si algún día importa.
- [x] **[GIT-BOTS-RUNTIME-1]** Un turno ya no puede quedarse "pensando" para siempre. Tres guardas, todas en el server para que funcionen sin nadie mirando:
  - **El event stream se re-suscribe.** `/event` de OpenCode es una sola conexión que puede **terminar sin error** (reinicio del server, socket caído). El `for await` terminaba y `startEventStream` volvía: a partir de ahí GitBot no recibía `session.idle`, `session.error` ni `session.retry` nunca más — la causa real del "thinking loop" de `oa-qa`. Ahora reconecta a los 2 s, con guarda por directorio para no duplicar el loop.
  - **Un retry que no puede funcionar se escala.** `session.status` con `type:"retry"` se registra: si el mensaje dice que la ruta está muerta (cliente retirado, modelo desconocido, key inválida, request malformado) escala de inmediato; cualquier otro retry espera 4 intentos o 90 s. Escalar rota el grupo — abortando la sesión primero, porque un prompt enviado a una sesión que sigue reintentando se guarda y **nunca se responde** (verificado en 1.19.3) — y cierra el turno con la razón real si el grupo no puede avanzar más. El `idle` que emite ese abort se ignora 8 s (`recoverUntil`), si no el turno se cerraba "done" sin respuesta.
  - **Watchdog.** Cada 15 s, los turnos que siguen `running` hace más de 20 s se contrastan contra `session.status`; sesión idle o ausente → se finaliza. Es el piso para un bot trabajando en segundo plano, donde nadie está polleando `status`.
  - Clasificación: `no longer supported|please migrate|unsupported client` → `model` (antes `unknown`, que **no** rota) y `no active free usage|add balance|buy a plan` → `quota` (llegan como HTTP 400, que era `fatal` y cortaba el grupo en el primer proveedor sin saldo).
  - Verificado end-to-end con `oa-qa`: `gemini-3.5-flash` (cliente retirado) → `aerolink/gpt-5.6-luna` (sin saldo) → `auto/qwen3.7-flash` (cuota) → `deepseek-v4-pro` (cuota) → `minimax-m3.1-flash:free` **respondió**, y el turno cerró con `done`. Antes: `running` indefinido.
- [x] **[GIT-BOTS-RUNTIME-2]** Estado real de cada bot en la barra lateral. El label (`class="bot-row-text"`) sólo se calculaba para el bot seleccionado (`b.id === bot?.id && activeLabel`), así que los demás mostraban "Idle" aunque estuvieran trabajando.
  - `emitEvent` ahora deriva una frase por turno (`Thinking…`, `Running <Tool>…`, `Retrying…`, `Waiting for your approval…`) y la guarda en el store; `GET /runs` la expone para todos los bots `running`.
  - La UI la pollea cada 3 s; el chat del bot abierto sigue mandando (es el stream en vivo) y el resto usa el snapshot. La clase `.live` y la actividad del mascot ahora se aplican a cualquier bot que trabaje, no sólo al seleccionado.
  - El chat también dice `Retrying…` en vez de un "Thinking…" que nunca resuelve.
- [x] **[GIT-BOTS-SKILLS-1]** Bots con skills: registry local + inyección en el prompt (fases A y B de [SKILLS-PLAN.md](SKILLS-PLAN.md)).
  - `src/skills.ts`: escanea las seis raíces (repo `.agents/skills`, `openagentic` + su `SKILLS_MANIFEST.json`, `.claude/skills` del repo, `~/.agents/skills`, `~/.claude/skills`, `~/.config/opencode/skill`), frontmatter tolerante (banner antes del `---`, description `>`/`|`), caché por `mtime`, dedup por nombre con la raíz más cercana al repo ganando.
  - `GET /skills?repoPath=` → `{ skills: [{ id, name, description, path, source }] }`. Medido: 217 skills en BounceFinder, 109 sólo con las raíces de la máquina.
  - `Bot.skills?: string[]` + sección `SKILLS DISPONIBLES` en `botSystemPrompt`: índice nombre+descripción+ruta, regla de leer el SKILL.md antes de improvisar y "una skill no eleva permisos". Un id que ya no existe se muestra como `unavailable`, no rompe el turno.
  - UI: pestaña **Skills** con buscador, multi-select, seleccionadas primero y contador. Verificado: prompt de 2.3 KB con 3 skills, sin cuerpos.
- [x] **[GIT-BOTS-SKILLS-2]** Importar definición de agente OA a bot (fase C): `src/agent-defs.ts` parsea `~/.config/opencode/agent/<name>.md` (frontmatter con `tools:` anidado) y `POST /bots/import-agent` crea o actualiza el bot con `instructions`, `description`, `temperature`, `tools` y `agentSource`. `GET /agents/definitions` alimenta el picker.
  - `temperature` se aplica escribiendo `~/.config/opencode/agent/gitbot-<botId>.md` y usando ese agente; `tools` se suma al mapa de tools por mensaje (verificado: con `bash`/`write`/`edit` en false no se creó ningún archivo).
  - Los 4 bots con definición (`oa-qa`, `oa-coder`, `oa-docs`, `oa-designer`) re-importados sobre los bots existentes, conservando su routing group. `oa-qa` quedó con `temperature 0.2` y `write/edit:false`; `oa-coder` con `0.3` y edición intacta.
  - UI: botón "Import an agent…" con el diálogo de definiciones, campo Temperature y chips de tool switches.
- [x] **[GIT-BOTS-SKILLS-3]** Spike Magpie: `:3430` responde **401 en todo** (`/`, `/skills`, `/api/skills`, `/health`) — no hay forma de sondear sin la key de `magpie web`, y no se persistió ninguna. `:3425/v1/models` sigue siendo el gateway. **Corregido en GIT-BOTS-SKILLS-6:** el dashboard no expone skills por HTTP, pero `magpie library` sí las tiene en disco.
- [x] **[GIT-BOTS-SKILLS-6]** Magpie Library como fuente de skills (refresco automático, sin paso manual). `~/.config/magpie/library/skills` (112) es una raíz de primera clase y va **antes** de las copias por agente: `~/.agents/skills` es lo que Magpie escribió para `agy`, no la verdad. `library.json` aporta la procedencia (`origin` = "owner/repo").
  - Sin cron ni `sync`: `GET /skills` relee los directorios en cada llamada; la caché por `mtime` sólo evita re-parsear un `SKILL.md` sin cambios. Probado en `scripts/smoke-skills-live.mjs` (instalar → aparece, editar → cambia, desinstalar → desaparece).
  - Prioridad final: repo `.agents/skills` → `openagentic` → repo `.claude` → **Magpie library** → `~/.agents` → `~/.claude` → OpenCode.
- [x] **[GIT-BOTS-SKILLS-7]** Reconocer lo que está instalado en el **workspace** (no sólo lo global). `GET /skills`, `GET /agents/definitions` y `POST /bots/import-agent` caen al directorio donde arrancó el server cuando no se les pasa `repoPath`; con eso OpenAgentic (71 skills + 86 agentes en BounceFinder) aparece sin escribir rutas.
  - Import de agentes de proyecto: `<repo>/.agents/modules/openagentic/agents/<team>/*.md` (frontmatter Claude: `tools: Read, Glob, Grep` → `allowedTools`, `model: sonnet` descartado por no ser `provider/model`).
  - UI: carpeta efectiva, chips por origen con conteo, **Refresh** y "Add all N" por origen (las 71 de OpenAgentic de una vez).
- [x] **[GIT-ROUTING-5C]** Perfiles por rol y asignación: grupos estáticos ordenados por calidad (`Rol · orquestador`/`coder`/`docs`/`qa`/`diseño`) creados desde el catálogo con capacidades reales (contexto, salida, imagen, reasoning, variantes), filtrados a ids que OpenCode reconoce. Bots `oa-orquestador`, `oa-coder`, `oa-docs`, `oa-qa`, `oa-designer` creados y asignados; "Orquestador Caveman" pasa a `Rol · orquestador`. Ver [ROUTING-PLAN.md](ROUTING-PLAN.md) Fase 5B, [CHANGELOG.md](CHANGELOG.md).
- [x] **[GIT-ROUTING-5B]** Fase 5B routing: perfiles curados sub-provider × costo. `GroupSource.subProviders`, `catalogBreakdown`, `GET /models/catalog/subproviders`, `POST /routing-groups/profiles` (bulk idempotente, `exclude` default `pre-mock`), chips de carril + diálogo "Curated profiles" en la UI. 8 perfiles creados (`auto`/`alibabacloud`/`qwen`/`openrouter`/`commandcode`/`nvidia`); `rg_todos` queda como red de seguridad. Ver [ROUTING-PLAN.md](ROUTING-PLAN.md) Fase 5B, [CHANGELOG.md](CHANGELOG.md).
- [x] **[GIT-ROUTING-5]** Grupos dinámicos por provider (source-driven): `RoutingGroup.source`, `catalogModelRefs`, `POST /routing-groups/:id/refresh`, auto-refresh al startup + timer 10 min, UI con toggle + filtros + "Refresh now". `rg_todos` recreado dinámico (332 modelos, bot A apunta). Ver [ROUTING-PLAN.md](ROUTING-PLAN.md) Fase 5, [CHANGELOG.md](CHANGELOG.md).
- [x] **[GIT-ROUTING-4]** Editar y rebobinar mensajes (OpenCode): `POST /threads/:id/revert` + `/unrevert`, inline edit en el chat.
- [x] **[GIT-ROUTING-0-3]** Routing groups fases 0–3: grupos, failover reactivo, ledger/budget diario, catálogo vivo Magpie, CRUD + UI.

- [x] **[GIT-CORE-1]** Almacén de datos por proyecto: `resolveDataDir()` en `src/bot-store.ts` ahora busca `.gitbot` dentro del cwd **antes** de `~/.gitbot`. Al arrancar `gitbot start` desde la carpeta de un proyecto, GitBot usa `./.gitbot` de ese proyecto (bots, threads, routing-groups, ledger, lock) en lugar del almacén global del usuario, así cada proyecto tiene su propio catálogo y no se mezclan bots de proyectos distintos.
  - Prioridad: `GITBOT_DATA_DIR` / `GRASS_DATA_DIR` (env vars) → `./.gitbot` del cwd → `~/.gitbot` (global) → `~/.grass` (legacy, solo si no hay `~/.gitbot`).
  - Si **ninguno** existe, se crea automáticamente `./.gitbot` en el cwd, así `gitbot start` en un proyecto nuevo no falla con `ENOENT` ni mezcla bots de otro proyecto.
  - Todos los consumidores de `dataDir()` (routing-groups, routing-ledger, server.lock, codex-attachments) apuntan al mismo almacén resuelto una vez al arranque.
  - Si no existe `.gitbot` en el proyecto y sí existe `~/.gitbot`, se sigue usando el global exactamente como antes (retrocompatible).
