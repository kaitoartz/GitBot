# Agent Guidelines

## Gestión de tareas: Gamaflow MCP (producción)

- Las tareas/kanban del proyecto se leen y registran **en producción vía Gamaflow MCP**: proyecto `Gitbot`, id `p2`, clave `GIT`.
- Herramientas: `list_projects`, `list_tasks`, `get_task`, `create_task`, `update_task`, `manage_subtasks`, `add_comment`.
- **`docs/PROJECT_SYNC.md` y `.gr8r/tasks.json` quedan deprecados/históricos**: no usarlos como fuente ni destino de tareas, no editarlos a mano.
- No inventes IDs ni estados: lee la tarea real con `get_task`/`list_tasks` antes de reportar.

## Marca y memoria

La marca pública del producto es **Gamagitos** (https://gamagitos.gamatory.com); consulta [ui/BRANDING.md](ui/BRANDING.md) para identidad, paleta y reglas visuales. No renombres variables/rutas internas heredadas (`GITBOT_*`, `.gitbot/`) sin tarea explícita.

## Cloud Mode local
- [`.agents/cloud-local-oauth.md`](.agents/cloud-local-oauth.md) es la fuente de verdad para levantar Cloud Mode local y correr el smoke OAuth/BYOK. **No preguntes** cómo configurar el OAuth local ni por las env vars: ya existen y las inyecta el usuario. Nunca las leas ni las pegues en chat/diff/logs.
