# Agent Guidelines

## Gestión de tareas: Gamaflow MCP (producción)

- Las tareas/kanban del proyecto se leen y registran **en producción vía Gamaflow MCP**: proyecto `Gitbot`, id `p2`, clave `GIT`.
- Herramientas: `list_projects`, `list_tasks`, `get_task`, `create_task`, `update_task`, `manage_subtasks`, `add_comment`.
- **`docs/PROJECT_SYNC.md` y `.gr8r/tasks.json` quedan deprecados/históricos**: no usarlos como fuente ni destino de tareas, no editarlos a mano.
- No inventes IDs ni estados: lee la tarea real con `get_task`/`list_tasks` antes de reportar.
