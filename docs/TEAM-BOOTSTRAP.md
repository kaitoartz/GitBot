# Runbook para agentes: crear el equipo GitBot de un proyecto nuevo

Este documento es para el agente que abre GitBot en un proyecto por primera vez.
Su trabajo: dejar el proyecto con bots útiles (orquestador, producto, frontend,
backend, UX/UI, diseño, QA, docs), cada uno con **grupo de modelos Magpie que
funcionan hoy**, **skills** y **reglas del proyecto**.

No se escribe nada a mano en la UI: dos scripts crean todo y se pueden re-ejecutar.

```
GitBot/scripts/magpie-catalog.mjs   → catálogo + probe de modelos
GitBot/scripts/gitbot-team.mjs      → grupos + bots vía API
GitBot/scripts/presets/*.json       → plantilla del equipo
```

## Atajo: `gitbot start --bootstrap`

Para un proyecto nuevo, la vía corta es arrancar con el flag **desde la carpeta
del proyecto**:

```bash
cd C:/ruta/a/mi-proyecto
gitbot start --bootstrap
```

El flag fuerza el almacén `./.gitbot` **de esta carpeta**, creándolo si no
existe — aunque ya tengas un `~/.gitbot` global con bots de otros proyectos. Así
el equipo nuevo no se mezcla ni se salta el bootstrap por bots ajenos. (Sin el
flag, un proyecto sin `.gitbot` sigue cayendo al global, comportamiento
histórico. Para forzar a mano, `GITBOT_DATA_DIR` sigue teniendo prioridad.)

Si el proyecto **no tiene bots todavía**, el server:

1. corre `scripts/magpie-catalog.mjs --probe` (tarda unos minutos) y se queda
   solo con los ids que respondieron;
2. crea los 8 grupos de rol + el grupo "Lab · todos" y los 8 bots del roster
   (Orquestador, Planeador, Frontend, Backend, UX/UI, Diseño, QA, Docs) con sus
   skills y su `temperature`;
3. escribe en `.gitbot/` del proyecto:
   - `agents/<rol>.md` — una ficha por bot (instrucciones, skills, grupo);
   - `team-bootstrap.md` — la guía del Orquestador: contrato de la API de GitBot
     y tabla de bots a los que puede delegar.

Si ya hay bots, no toca nada. Si arrancas **sin** el flag y no hay bots, el
server imprime el recordatorio con el comando exacto. Un
`.gitbot/team-preset.json` propio (mismo shape que `scripts/presets/team-webapp.json`)
reemplaza el roster por defecto.

Los scripts de abajo siguen siendo la vía manual/re-ejecutable.

---

## 0. Reglas duras

1. **Nunca inventes ids de modelo.** Solo entran ids con `probed: true` del
   catálogo recién generado.
2. **No toques `.agents/` del proyecto.** Solo se lee. Si hay skills propias,
   se usan; no se copian ni se renombran.
3. **No borres bots existentes.** El script es idempotente: actualiza por nombre.
4. **No hardcodees secretos** ni los pongas en instrucciones de bots.
5. **No hagas commit ni push** sin que el humano lo pida.
6. Si falta una skill, el script **aborta**. Instálala desde Magpie → Library →
   Skills y vuelve a correr. No la reemplaces por una inventada.
7. Si el proyecto tiene `AGENTS.md` o `.agents/`, sus reglas mandan sobre este
   runbook.

---

## 1. Leer el proyecto antes de crear nada

El agente debe recolectar contexto real, no suponerlo:

| Qué mirar | Para qué |
| --- | --- |
| `AGENTS.md`, `CLAUDE.md`, `README.md` | reglas, stack, comandos |
| `.agents/` (si existe) | `skills/`, `modules/`, `rules/`, `docs/` |
| `.agents/skills/*/SKILL.md` | skills propias del proyecto (prioridad sobre globales) |
| `package.json` / `pyproject.toml` / `*.csproj` | stack y scripts de verificación |
| `docs/` | arquitectura, convenciones, roadmap |
| `git status` + `git branch` | no pisar trabajo en curso |

Si `.agents/` existe, el preset debe apoyarse en sus skills y sus reglas; el
`context` del preset se lo recuerda a cada bot:

```
Contexto del proyecto: antes de actuar, lee AGENTS.md y revisa .agents/ …
Sus reglas mandan sobre las tuyas. Si .agents/skills trae skills propias,
úsalas antes que las globales. La gestión de tareas/kanban se hace en
producción vía Gamaflow MCP: no uses PROJECT_SYNC.md ni archivos locales de
tareas.
```

Ese texto vive en `preset.context` y el script lo antepone a las instrucciones
de **todos** los bots.

### Gestión de tareas: Gamaflow MCP (no archivos locales)

Las tareas y el kanban se gestionan en **producción** con **Gamaflow MCP**
(proyecto `Gitbot`, id `p2`, clave `GIT`) usando `list_projects`, `list_tasks`,
`get_task`, `create_task`, `update_task`, `manage_subtasks` y `add_comment`.
`docs/PROJECT_SYNC.md` y `.gr8r/tasks.json` quedan **deprecados/históricos**: no
se usan como fuente ni destino de tareas. El Orquestador y el Planeador lo tienen
explícito en sus instrucciones.

---

## 2. Verificar el entorno

Antes de crear bots, comprobar:

```powershell
# Magpie gateway (catálogo y modelos)
Invoke-RestMethod http://127.0.0.1:3425/v1/models | Select-Object -Expand data | Measure-Object

# OpenCode v1 (GitBot habla la API v1, NO v2)
Invoke-RestMethod http://127.0.0.1:4096/global/health
# esperado: healthy=true, version=1.x

# GitBot API
Invoke-RestMethod http://127.0.0.1:3000/bots
```

Reglas:

- GitBot necesita OpenCode **1.x**. La 2.x sirve otro `/api` con password y no
  es compatible.
- Si el `opencode` del PATH es 2.x, GitBot no puede spawnearlo. Opciones:
  - lanzar GitBot con el shim v1 (`~\tools\opencode-v1\gitbot.cmd`), o
  - definir `GITBOT_OPENCODE_BIN` apuntando al exe 1.x, o
  - dejar un `opencode serve --port 4096` v1 ya corriendo.
- Si Magpie no responde, el catálogo sale `unavailable` y el script aborta.

---

## 3. Exportar los modelos que funcionan hoy

```powershell
node <ruta-a-GitBot>/scripts/magpie-catalog.mjs --probe
```

Salida:

- `docs/magpie-models.json` — máquina (lo lee el equipo).
- `docs/MAGPIE-MODELS.md` — humano, por lane, con working/fallos.

El probe manda **1 completion de 1 token** por modelo: barato, pero tarda unos
minutos. Resultado típico: ~440 modelos, ~250 responden.

Interpretación:

- `probed: true` → usable.
- 429 / "free usage limit" / "no active usage" → **no usar ahora**.
- Timeout o 5xx → inestable, no usar como líder (puede ir al final).
- El probe es una foto del momento. Re-ejecutar cuando Magpie cambie.

Flags útiles: `--only-free`, `--concurrency 10`, `--timeout 25000`,
`--json <ruta>`, `--md <ruta>`.

### 3b. Auto-apply: modelo 200-ok → routing group (sin tocar grupos a mano)

Además de volcar el catálogo, el script puede **empujar los modelos que
responden** a un routing group de GitBot, así un test de modelo que da 200
cae automáticamente en un grupo utilizable:

```powershell
# Una vez: prueba y crea/actualiza el grupo "Magpie · auto working"
node <ruta-a-GitBot>/scripts/magpie-catalog.mjs --probe --apply

# Solo refrescar el grupo reusando el último probe (no re-proba)
node <ruta-a-GitBot>/scripts/magpie-catalog.mjs --apply

# Automático: re-proba y aplica cada N minutos (daemon, Ctrl+C para parar)
node <ruta-a-GitBot>/scripts/magpie-catalog.mjs --watch --interval 60
```

- `--apply` crea/actualiza el grupo **`Magpie · auto working`** (nombre
  overriddeable con `--group`) con todos los `probed: true`, `auto/` primero
  (failover nativo de Magpie). Los `group/` refs se excluyen.
- `--apply` sin `--probe` reusa `docs/magpie-probe.json` (cache escrita solo en
  `--probe`), así no golpeás cada modelo de nuevo para solo refrescar un grupo.
- `--watch` repite el ciclo cada `--interval` minutos (default 60) en bucle
  infinito; cada ciclo re-proba para pescar proveedores que vuelven.
- `--gitbot-url` apunta a la API de GitBot (default `http://127.0.0.1:3000`).
- El grupo queda listo para asignar a un bot (`model: group:<id>`) o para que
  un bot lo use como pool de fallback. No toca los grupos "Rol" (eso lo hace
  `gitbot-team --apply --groups-only`).

### 3c. Clasificación de errores de proveedor (por qué un modelo se salta)

Cuando un modelo del grupo falla, `classifyError` (`src/routing.ts`) decide si
el grupo **rota** al siguiente o se queda:

| Error | Clasificación | Rota |
| --- | --- | --- |
| 429 / `rate limit` / `quota` / `usage limit` / `capacity` | `quota` | sí |
| `out of credit` / `credits consumed` / `student plan` / `add balance` / `no active usage` (403 o 400) | `quota` | sí |
| límite diario/mensual (`daily limit`, `per-day limit`) | `daily` | sí (se salta hoy) |
| 401/403 de auth real (`unauthorized`, `invalid api key`, `no auth`) | `auth` | **no** |
| 5xx / timeout / 405 | `provider` | sí |
| 404 / `model not found` / `unsupported client` | `model` | sí |
| 400 de payload malo | `fatal` | **no** |

Un error de cuota NO es `auth`: los 403/400 de crédito agotado rotan. Solo
`auth` y `fatal` detienen el grupo (el siguiente modelo no arreglaría eso).

---

## 4. Elegir el roster

Roster por defecto (probado en un proyecto web). Adaptar nombres y skills, no
multiplicar bots sin motivo.

| Bot | Rol | temp | Tareas |
| --- | --- | ---: | --- |
| 🧭 Orquestador | parte el objetivo, asigna, cierra | 0.3 | no escribe código |
| 🗺️ Planeador | producto, MVP, métricas | 0.4 | docs y decisiones |
| 🖥️ Frontend | UI, React/Next, Tailwind, a11y | 0.3 | implementa |
| ⚙️ Backend | API, datos, integraciones | 0.3 | implementa |
| 🎛️ UX/UI | jerarquía, flujos, microcopy | 0.4 | audita y propone |
| 🎨 Diseño | identidad, paleta, assets | 0.5 | specs visuales |
| 🧪 QA | build, tests, regresiones | 0.2 | solo lectura |
| 📚 Docs | READMEs, changelog, soporte | 0.3 | solo docs |

Adaptaciones:

- **API/servicio**: backend + QA + docs; frontend opcional.
- **Mobile**: añadir un bot de plataforma (iOS/Android/Flutter) y bajar diseño.
- **Juego**: roles de gameplay, arte, audio, level design.
- **Solo librería**: orquestador, coder, QA, docs.
- **Proyecto con `.agents/modules/openagentic`**: reusar sus roles si existen;
  no dupliques con nombres distintos.

Cada bot necesita: `name`, `emoji`, `description`, `group`, `temperature`,
`skills`, `instructions`. Las instrucciones son un contrato corto: qué hace, qué
NO hace, qué entrega al final. Sin párrafos motivacionales.

---

## 5. Asignar skills

El bot guarda **ids** (`<source>:<name>`), no copias. El agente lee el
`SKILL.md` instalado cuando la tarea coincide, así los skills con `scripts/`
siguen funcionando.

Resolución de ids (gana el primero):

1. `.agents/skills` del proyecto → `repo:<name>`
2. `.agents/modules/openagentic/skills` → `openagentic:<name>`
3. `.claude/skills` del proyecto → `repo-claude:<name>`
4. Magpie Library → `magpie:<name>`
5. `~/.agents/skills`, `~/.claude/skills`, `~/.config/opencode/skill`

El preset escribe **nombres** y el script los resuelve contra
`GET /skills?repoPath=<proyecto>`. Si el proyecto trae su propia versión de una
skill, gana la del proyecto sin cambiar el preset.

Mapa recomendado:

| Rol | Skills |
| --- | --- |
| Orquestador | `sprint-planning`, `full-output-enforcement`, `trello-skill`, `design-critique` |
| Planeador | `product-brief`, `mvp-scope`, `persona-gen`, `metrics-dashboard`, `validate-idea`, `go-to-market` |
| Frontend | `design-taste-frontend`, `vercel-react-best-practices`, `tailwind-design-system`, `responsive-design`, `core-web-vitals`, `web-design-guidelines` |
| Backend | `ponytail`, `ponytail-audit`, `folder-organization`, `full-output-enforcement`, `webapp-testing` |
| UX/UI | `ui-ux-pro-max`, `impeccable`, `ux-writing`, `web-design-guidelines`, `accessibility`, `design-critique` |
| Diseño | `brandkit`, `imagegen-frontend-web`, `high-end-visual-design`, `ckm:design-system`, `emil-design-eng`, `brand-guidelines` |
| QA | `webapp-testing`, `web-quality-audit`, `ponytail-review`, `core-web-vitals`, `accessibility` |
| Docs | `markdown-craft`, `crafting-effective-readmes`, `caveman-commit`, `folder-organization` |

Regla: 4-6 skills por bot. Más ruido en el prompt, menos foco. Solo se listan
las que el rol va a usar de verdad.

---

## 6. Elegir modelos y armar los grupos

### Tiers

| Tier | Uso | Ejemplos que funcionaron |
| --- | --- | --- |
| `high` | orquestador, planeador | claude opus thinking, kimi-k3.1-pro, qwen3.8-max, glm-5.3-prime, deepseek-v4-pro |
| `mid-high` | frontend, backend | claude-sonnet-4-6, kimi-k2.7-code, deepseek-v4.1-flash |
| `mid` | UX/UI, diseño | qwen3.8-flash, gemini-3.8-flash, glm-5.3 |
| `low-mid` | QA | gemini-3.5-flash-lite, deepseek-v4.1-flash |
| `low` | docs | glm-5.3-flash-free, deepseek-v4.1-flash-free, nemotron-lightning-free |

### Reglas del selector

- `prefer[]` es **ordenado**: cada patrón regex aporta hasta 2 modelos; el
  primero es el líder, el resto failover.
- Los ids `auto/…` van primero: Magpie ya hace failover dentro de ellos.
- Se deduplica por nombre visible: el mismo modelo en 3 lanes cuenta una vez.
- `exclude` típico: `free|pre-mock|preview|flash-lite|nano|27b|omni`.
- **Cola free obligatoria** (`freeFallback` en el preset): después de todos los
  pagos, últimos recursos. Solo acepta `opencode-zen-free/*` e ids `:free` /
  `-free`; excluye routers dudosos (`dsh-free-inseguro…`, `free-ai`,
  `anyrouter`, `token-router`).
- Orden final de un grupo: **pago líder → failover pago → free último**.
- `max` = pagos; la cola free se suma aparte (`count`, por defecto 6).
- Un grupo de 10-14 modelos basta. Grupos gigantes esconden modelos muertos.

### Bot de laboratorio

`{"name":"Lab · todos (working)","allWorking":true,"max":0}` crea un grupo con
**todos** los modelos que respondieron el probe. Sirve para probar el catálogo
completo (el bot "A" en este repo). Excluye `pre-mock|dsh-free-inseguro`.
No lo uses como bot de trabajo diario.

---

## 7. Crear/editar el preset del proyecto

```powershell
cp <ruta-a-GitBot>/scripts/presets/team-webapp.json `
   <proyecto>/scripts/presets/team-<proyecto>.json
```

Campos:

```json
{
  "provider": "magpie",
  "repoPath": "D:/Proyects/MiProyecto",
  "context": "…texto que se antepone a cada bot…",
  "freeFallback": { "count": 6, "includeOnly": "^(auto|opencode-zen-free)/",
                    "exclude": "pre-mock|inseguro|free-ai|anyrouter|token-router",
                    "prefer": ["opencode-zen-free/glm-5\\.3-flash-free", "…"] },
  "groups": [ { "name": "Rol · orquestador", "max": 6, "min": 3,
                "prefer": ["claude-opus-4-6-thinking", "kimi-k3\\.1-pro", "…"],
                "exclude": "free|pre-mock|flash-lite" } ],
  "bots":   [ { "name": "Orquestador", "group": "Rol · orquestador",
                "temperature": 0.3, "skills": ["sprint-planning", "…"],
                "instructions": "…" } ],
  "repoint": [ { "bot": "A", "group": "Lab · todos (working)" } ]
}
```

Notas:

- `repoPath` es el directorio por defecto de los threads.
- Un grupo con `"freeFallback": false` no lleva cola free.
- `repoint` sirve para mover un bot existente que el preset no crea (el lab).
- `source: null` en el PATCH convierte un grupo dinámico en estático conservando
  la lista; el script ya maneja ese caso.

---

## 8. Aplicar y verificar

Con la API de GitBot corriendo (`gitbot start -p 3000` o
`npm run dev -- start -p 3000`):

```powershell
# 1. ensayo: imprime grupos, modelos y bots, no escribe
node <ruta-a-GitBot>/scripts/gitbot-team.mjs `
  --preset scripts/presets/team-<proyecto>.json `
  --url http://127.0.0.1:3000

# 2. aplicar
node <ruta-a-GitBot>/scripts/gitbot-team.mjs `
  --preset scripts/presets/team-<proyecto>.json `
  --url http://127.0.0.1:3000 --apply
```

Verificación mínima (no confiar en el resumen del script):

```powershell
# bots y su grupo
Invoke-RestMethod http://127.0.0.1:3000/bots |
  Select-Object -Expand bots |
  Select-Object name, model, temperature, @{n='skills';e={$_.skills.Count}}

# grupos y sus modelos
Invoke-RestMethod http://127.0.0.1:3000/routing-groups |
  Select-Object -Expand groups |
  Select-Object name, @{n='models';e={$_.models.Count}}, @{n='dynamic';e={[bool]$_.source}}
```

Checklist:

- [ ] Cada bot tiene `model = group:<id>` y el grupo existe.
- [ ] El último tramo de cada grupo es free (`opencode-zen-free` o `*:free`).
- [ ] Ningún grupo contiene ids con `probed: false`.
- [ ] Las skills resueltas no están vacías ni `missing`.
- [ ] `repoPath` apunta al proyecto correcto.
- [ ] No hay bots duplicados (mismo nombre dos veces).

---

## 9. Mantenimiento

```powershell
# Magpie agregó/retiró modelos
node <ruta-a-GitBot>/scripts/magpie-catalog.mjs --probe
node <ruta-a-GitBot>/scripts/gitbot-team.mjs --preset … --apply
```

El script es idempotente: actualiza grupos por nombre y bots por nombre, conserva
ids, threads e historial. No crea gemelos.

Si un modelo empieza a fallar entre probes, el grupo rota solo al siguiente
(quota, daily, 5xx o modelo desconocido). Para reiniciar el failover de un
thread: editor del grupo → **Reset ledger**.

---

## 10. Qué reportar al humano

Al terminar, entregar exactamente esto:

```
Proyecto: <ruta>
Magpie: <total> modelos, <working> funcionando (<fecha probe>)
Grupos: <n> (pagos + cola free), lab: <n>
Bots: <n>, cada uno con <skills> y temp <t>
Excluidos: <lanes/modelos inseguros o muertos>
Pendiente: <skills faltantes, decisiones, bots que no se tocaron>
```

Si algo falló, decir el comando exacto y el error exacto. No maquillar.

---

## Anexo: prompt para pegarle al agente

```text
Vas a preparar GitBot en este proyecto. Sigue el runbook:
<ruta-a-GitBot>/docs/TEAM-BOOTSTRAP.md

Resumen:
1. Lee AGENTS.md y .agents/ (skills, rules, docs). Si existen, mandan.
2. Verifica Magpie (127.0.0.1:3425), OpenCode v1 (4096) y GitBot API.
3. Corre scripts/magpie-catalog.mjs --probe dentro del proyecto.
4. Copia scripts/presets/team-webapp.json a team-<proyecto>.json y ajústalo:
   repoPath, roster según el stack, skills propias del proyecto primero,
   grupos high/mid/low con cola free, bot lab opcional.
5. Dry-run y luego --apply. No inventes modelos ni borres bots.
6. Verifica con /bots y /routing-groups. Reporta el resumen del paso 10.
7. No hagas commit ni push.
```