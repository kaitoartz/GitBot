# Proveedores, MCPs y skills en la nube

> Qué queda en el PC y qué puede correr en `gamagitos.gamatory.com`. Verificado contra el código y la config local el 2026-12-17. Lo que todavía no existe en código va marcado como **plan**.

## 1. Proveedores: BYOK en OpenCode

| Dónde corre | Cómo se conecta la key | Estado |
|---|---|---|
| Local (`gitbot start`) | `opencode auth login` o `provider.options` en `~/.config/opencode/opencode.json`. La key la administra OpenCode; GitBot no la guarda | Hoy |
| Cloud Fase 1 | Una sola key de operador en `~/gitbot-cloud.env` (`OPENROUTER_API_KEY` / `ANTHROPIC_API_KEY`). `src/start-opencode.ts` hereda `process.env` al lanzar `opencode serve` | Hoy; no es BYOK |
| Cloud Fase 2 (BYOK) | Formulario write-only por usuario → `keys.enc` cifrado AES-256-GCM en `/data/users/<gh_id>/`; se descifra solo al crear el contenedor del usuario y nunca vuelve al navegador ni a logs. Cambiar la key recrea el contenedor. El modelo elegido vive en `models.local.json` | **Plan** (GIT-217) |

**Magpie queda local-only.** Es un gateway en `127.0.0.1:3425` que captura agentes y credenciales del PC (de ahí lanes como Antigravity). Llevarlo a la nube exigiría instalar esos plugins en el servidor, y apuntar al Magpie del PC exige que el PC esté prendido. Para BYOK cloud se usan las keys del usuario, no Magpie.

## 2. MCP: qué corre en el contenedor y qué no

Lista real en esta máquina: bloque `mcp` de `config.json` (local, gitignored), 11 servidores.

| MCP | Transporte | Depende de | ¿Contenedor? |
|---|---|---|---|
| `context7` | HTTP remoto (`mcp.context7.com`) | Red | Sí, si se declara |
| `cloudflare-docs` | HTTP remoto (`docs.mcp.cloudflare.com`) | Red | Sí, si se declara |
| `supabase` | HTTP remoto (`mcp.supabase.com`) | Red + auth de Supabase | Sí, si se declara |
| `skill-issue` | HTTP remoto (`skill-issue.in`) | Red | Sí, si se declara |
| `unityMCP` | HTTP loopback (`127.0.0.1:8080`) | Unity abierto en el PC | No |
| `magpie` | HTTP loopback (`127.0.0.1:3425`) | Magpie corriendo en el PC | No |
| `magpie-image` | stdio (`magpie.exe`) | Binario Windows del PC | No |
| `taskade` | stdio (`npx @taskade/mcp-server`) | `TASKADE_API_KEY` | No hoy; requiere npx + key |
| `playwright` | stdio (`npx @playwright/mcp`) | Navegadores instalados | No hoy; requiere navegadores |
| `memory` | stdio (`npx @modelcontextprotocol/server-memory`) | Archivo de memoria local | No hoy |
| `typedump` | stdio (`npx typedump-mcp`) | Node/npx | No hoy; requiere npx |

- La imagen Docker actual no configura ningún MCP; sus dependencias son Node, git, curl y OpenCode 1.19.3.
- El hub `magpie` expone además Gamaflow, azure, exa, github, magpie-memory, microsoft-learn, ydc-server y youdotcom. Todos pasan por el loopback local: mismo veredicto, local-only.
- **Inyección pendiente (GIT-228, Backend):** extender `OPENCODE_CONFIG_CONTENT` —hoy solo lleva `permission`— con un archivo de `GITBOT_DATA_DIR`, gitignored, nunca desde Git ni logs.

## 3. Skills: no viajan solas

- Globales: `~/.agents/skills` (`%USERPROFILE%\.agents\skills` en Windows) y la biblioteca de Magpie `~/.config/magpie/library/skills`; también `~/.claude/skills` y `~/.config/opencode/skill`. En esta máquina hay 119 y 162 con `SKILL.md`: 119 + 162 = 281 entradas antes de dedup. Están fuera del repo y no se clonan con él.
- `src/skills.ts` solo indexa: escanea raíces, lee el frontmatter y devuelve la ruta absoluta del `SKILL.md`. No copia nada, así que los scripts y referencias relativas de cada skill siguen funcionando.
- Raíces que escanea hoy, en orden: `<repo>/.gitbot/skills`, `<repo>/.agents/skills`, `<repo>/.agents/modules/openagentic/skills`, `<repo>/.claude/skills`, espejo (`GITBOT_SKILLS_DIR` o `GITBOT_DATA_DIR/skills`, `source: "mirror"`), `~/.config/magpie/library/skills`, `~/.agents/skills`, `~/.claude/skills`, `~/.config/opencode/skill`.
- Implementado (GIT-227): `skillRoots()` de `src/skills.ts` agrega la raíz del espejo, con override `GITBOT_SKILLS_DIR` y por defecto `join(dataDir(), "skills")` (`GITBOT_DATA_DIR/skills`), `source: "mirror"`. La raíz portable del repo sigue siendo `<repo>/.gitbot/skills`.

> [!IMPORTANT]
> **Decidido (2026-12-17):** clonar las skills globales completas al espejo (119 en `~/.agents/skills` + 162 en Magpie = 281 entradas antes de dedup), no un subconjunto curado. Los Gamagitos trabajan en proyectos distintos y necesitan skills distintas. Solo se inyecta el índice —nombre y descripción—, nunca el cuerpo del `SKILL.md`.

Ver [CLOUD-MASTERPLAN](CLOUD-MASTERPLAN.md) §4, §5 y §9.4, [SKILLS-PLAN](SKILLS-PLAN.md) y [API](API.md).
