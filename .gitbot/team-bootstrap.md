# Team Bootstrap

Este proyecto tiene su equipo GitBot creado automáticamente al arrancar con
`gitbot start --bootstrap`. Cada bot tiene su propio routing group y sus
skills resueltas del catálogo Magpie probeado.

## Contrato de delegación (API de GitBot)

El Orquestador puede crear threads y enviar prompts a cualquier bot de este
equipo usando la API de GitBot que está sirviendo este mismo servidor:

- `POST /threads { botId, repoPath?, title? }` → `{ thread: { id } }`
- `POST /chat { threadId, prompt }` → inicia el turno y devuelve al instante
- `GET /threads/:id/messages` → `{ messages, state }` — `state` es `not_started` | `running` | `idle`
- `GET /runs` → turnos activos de todos los bots
- `GET /permissions` → aprobaciones pendientes (bots son `ask-permissions`)

Nunca afirmes que una delegación tuvo éxito sin un `200` de `POST /chat`.

## Bots del equipo

### 🎛️ Orquestador
- Grupo: `group:d5ca0d87-63b1-4bce-a841-5dafa836d8d6`
- Skills: sprint-planning, full-output-enforcement, trello-skill, design-critique

### 📐 Planeador
- Grupo: `group:a23dd2fc-c169-48e6-922c-cc88060a6747`
- Skills: product-brief, mvp-scope, persona-gen, metrics-dashboard, validate-idea, go-to-market

### 🎨 Frontend
- Grupo: `group:e72a8708-4c3f-4e2a-b8bd-9f52cfc31177`
- Skills: design-taste-frontend, vercel-react-best-practices, tailwind-design-system, responsive-design, core-web-vitals, web-design-guidelines

### ⚙️ Backend
- Grupo: `group:674f8801-97cb-45d7-863a-1dfb5a6d3670`
- Skills: ponytail, ponytail-audit, folder-organization, full-output-enforcement, webapp-testing

### ✨ UX/UI
- Grupo: `group:22e9a00a-3550-4e82-bae5-27a99827072e`
- Skills: ui-ux-pro-max, impeccable, ux-writing, web-design-guidelines, accessibility, design-critique

### 🖌️ Diseño
- Grupo: `group:7a6f0599-2f43-4f88-ac11-35f53583140f`
- Skills: brandkit, imagegen-frontend-web, high-end-visual-design, ckm:design-system, emil-design-eng, brand-guidelines

### 🔍 QA
- Grupo: `group:3a219e29-129c-40a7-9891-b99008234c74`
- Skills: webapp-testing, web-quality-audit, ponytail-review, core-web-vitals, accessibility

### 📚 Docs
- Grupo: `group:8b7df63e-b6ff-4a64-99d6-0cf53183d0ef`
- Skills: markdown-craft, crafting-effective-readmes, caveman-commit, folder-organization


## Flujo de delegación

1. El Orquestador recibe el objetivo y lo divide en piezas.
2. Para cada pieza, elige el bot dueño por rol.
3. Crea un thread: `POST /threads { botId, repoPath, title }`.
4. Envía el prompt: `POST /chat { threadId, prompt }`.
5. Poll `GET /threads/:id/messages` hasta que `state` sea `idle` o aparezca un mensaje `assistant`.
6. Si `state` es `running` con `pendingPermissions`, el bot espera aprobación: avisa al usuario en lugar de reintentar.

## Gestión de tareas (Gamaflow MCP)

Las tareas y el kanban viven en producción en **Gamaflow MCP** (usa `list_projects` para ubicar el proyecto de este repo).
Se leen y registran con las herramientas de Gamaflow MCP (`list_projects`, `list_tasks`, `get_task`,
`create_task`, `update_task`, `manage_subtasks`, `add_comment`). No se usa `PROJECT_SYNC.md` ni
archivos locales de tareas: quedan deprecados/históricos.

## Uso de Skills, MCPs y Herramientas del Workspace

- **Skills asignadas**: Cada bot debe revisar y aplicar las skills que tiene asignadas (leyendo su `SKILL.md` correspondiente cuando la tarea lo requiera) en lugar de improvisar.
- **Servidores MCP**: Los bots deben utilizar los servidores MCP configurados en el workspace siempre que aporten contexto, lectura/escritura o integración directa.
- **Herramientas del workspace**: Aprovechar todas las herramientas disponibles en el entorno (búsqueda, lectura/edición de archivos, terminal, tests, etc.) para verificar cambios antes de reportar resultados.
