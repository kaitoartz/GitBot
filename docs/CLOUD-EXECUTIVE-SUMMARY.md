# Gamagitos — Resumen ejecutivo y técnico

**Qué es:** GitBot renombrado a **Gamagitos** (`https://gamagitos.gamatory.com`). Es un servidor que pone agentes de código (OpenCode 1.x en la nube; Claude Code, OpenCode y Codex en local) en una UI web/móvil, con bots reutilizables y conversaciones por carpeta/repo.

**Para quién es este documento:** un ingeniero que quiere entender el sistema completo en 10 minutos, ver qué está realmente desplegado y darte feedback concreto sobre la Fase 2.

**Estado:** Fase 1 desplegada y usable por una sola persona. Fase 2 (colaboradores + BYOK aislado) y Fase 3 (endurecimiento) todavía no existen en código.

---

## 1. Qué es Gamagitos y qué problema resuelve

Un **bot** es un preset portable: nombre, emoji, instrucciones, agente, permisos, tools y skills. Un **thread** es una conversación entre un bot y una carpeta. La gracia es que el equipo de bots viaja con el repo, no con la máquina de cada persona.

El contrato de datos ya existe (Fase 0):

| Archivo | Viaja en Git | Contenido |
|---|---|---|
| `.gitbot/bots.json` | sí | Solo campos portables del bot (sin `model`, `repoPath`, `setupStatus`, `setupThreadId`) |
| `.gitbot/models.local.json` | no | Overrides locales: modelo por bot, ruta, estado de setup, `defaultModel` |
| `.gitbot/.gitignore` | sí | Auto-generado; ignora hilos, routing, lock, keys y datos de OpenCode |

En local, `gitbot start` lee `.gitbot/` del proyecto. En la nube (Fase 1) todavía usa un catálogo **global** en `/data/gitbot`; leer `.gitbot/` por repo es trabajo de Fase 2. Esa diferencia está explicada en [ARCHITECTURE.md](ARCHITECTURE.md).

**Por qué no puede ser un sitio estático en Vercel/Pages/Workers:** Gamagitos no solo sirve HTML. Necesita:

- lanzar y mantener vivo un proceso `opencode serve` (1.19.3) en la máquina;
- ejecutar `git`, `bash` y herramientas del sistema en el repo clonado;
- disco persistente para clones, hilos y estado de OpenCode;
- SSE de larga duración para el chat, sin el límite de ejecución de una función serverless;
- cookies same-origin de sesión y un proxy que no bufferee `text/event-stream`.

Por eso es **una VM con Docker**, no un deploy estático.

---

## 2. Estado real hoy (Fase 1 desplegada)

### Lo que ya funciona

| Pieza | Estado real |
|---|---|
| Host | VM Ubuntu en Azure con crédito GitHub Student Pack, `Standard_B2ats_v2` (1 GiB RAM) + **4 GB swap** |
| Empaquetado | `Dockerfile` multi-stage: build con Node 22 + `npm ci` + Next.js static export; runtime `node:22-bookworm-slim` con `git`, `curl`, `ca-certificates` y solo dependencias de producción |
| OpenCode | `opencode-ai@1.19.3` fijo en `/opt/opencode-v1`; `GITBOT_OPENCODE_BIN` apunta al binario y un symlink `opencode.exe` se expone en `/usr/local/bin/opencode` para que el chequeo de `--version` lo encuentre |
| Red | Named Cloudflare Tunnel (`cloudflared`) hacia `http://127.0.0.1:3000`; **no se abren 80/443**; Docker publica solo `127.0.0.1:3000` |
| SSE | Heartbeat `: ping\n\n` cada 25 s en `GET /events` y `GET /permissions/events` (`GITBOT_SSE_HEARTBEAT_MS`), para no chocar con el corte de 125 s de Cloudflare (Error 524) |
| Auth | GitHub OAuth con allowlist cerrada (`GITBOT_ALLOWED_USERS`), cookies `gitbot_session` y `gitbot_oauth_state` `HttpOnly; SameSite=Lax`, firmadas con HMAC-SHA256 (`GITBOT_AUTH_SECRET`); TTL 7 días para sesión y 10 min para state |
| Fix Set-Cookie | Las respuestas con varias cookies emiten `Set-Cookie` como **array** (una cabecera por cookie), no un `join(", ")`; así el `Max-Age=0` que limpia state/sesión sí llega al navegador |
| Repos | `GET /github/repos` lista repos del usuario; `POST /github/repos/open` verifica acceso, clona a `/data/repos/<owner>/<repo>` o hace `git pull --ff-only`; el token va por `GIT_CONFIG_*`, nunca en argv ni `.git/config` |
| Datos | Volúmenes `gitbot-data:/data/gitbot` (bots, hilos, `models.local.json`, OpenCode) y `gitbot-repos:/data/repos` (clones) |
| UI | La misma UI web sirve escritorio y móvil; login, selector de repo, hilos y chat funcionan desde 4G |

Verificación y operación: [CLOUD-DEPLOY.md](CLOUD-DEPLOY.md). Contrato HTTP: [API.md](API.md#cloud).

### Lo que falta

| Fase | Trabajo | Qué cambia |
|---|---|---|
| **Fase 2 — GIT-217** | BYOK: `keys.enc` por usuario con AES-256-GCM; `models.local.json` por usuario; **1 contenedor OpenCode aislado por usuario activo** (`--memory=1g --cpus=1`, idle-stop 15 min); validar permiso del colaborador sobre el repo antes de abrir | Deja de ser single-user con una key global en env |
| **Fase 2 — GIT-217** | Leer `.gitbot/bots.json` del repo abierto, no solo el catálogo global de `/data/gitbot` | Los bots pasan a viajar con el repo |
| **Fase 2 — rebrand** | GIT-223 / GIT-224: rebrand visual completo a Gamagitos | Hoy el nombre público ya es Gamagitos, pero la UI conserva logo, mascotas y paleta GitBot como base |
| **Fase 3** | GitHub App granular en vez de OAuth App con scope `repo` | Permisos por repositorio, tokens de instalación, menos superficie |
| **Fase 3** | Cuotas de disco, alertas de crédito Azure, observabilidad (Sentry opcional) | Solo cuando el uso real lo pida |

---

## 3. Stack y por qué se eligió

| Tecnología | Rol | Por qué esta y no otra |
|---|---|---|
| **Azure VM (Student Pack)** | Host Docker persistente | Necesita shell, Docker, disco y procesos largos. App Service/Heroku tienen disco efímero o límites; Vercel/Pages no ejecutan binarios ni mantienen `opencode serve` |
| **Cloudflare Named Tunnel** | Entrada HTTPS sin abrir puertos | Evita IP whitelist (rompe en 4G), NGINX + Certbot y abrir 80/443. Soporta SSE; los Quick Tunnels no |
| **Docker multi-stage** | Imagen reproducible | Build y runtime separados; runtime sin devDependencies; OpenCode fijo evita que un `latest` rompa la API v1 |
| **Node 22 + TypeScript (CommonJS)** | Servidor/CLI | Un solo proceso sirve UI estática + API + SSE; sin framework extra |
| **Next.js 16 static export + React 19 + Tailwind v4** | UI same-origin | Export estático servido por el mismo Node; evita CORS, cookies cross-origin y un segundo deploy |
| **OpenCode 1.19.3** | Agente en cloud | GitBot habla la API v1; OpenCode 2.x es incompatible. En local también soporta Claude Code y Codex |
| **JSON en disco + escritura atómica** | Persistencia | Colecciones chicas, cero ops, volúmenes Docker. Postgres/Mongo serían infraestructura extra sin necesidad hoy |
| **GitHub OAuth App** | Login Fase 1 | Rápido para una sola cuenta. El scope `repo` es amplio; GitHub App queda para Fase 3 |
| **Sesiones en memoria** | Auth de un proceso | Simple y suficiente con una instancia; Redis recién cuando haya varias |

**Descartado por YAGNI/Ponytail:** runner local con puente WebSocket, File System Access en navegador, whitelist de IP/DDNS, Heroku, base de datos externa, billing/organizaciones, builds nativos Windows/Mac/GPU en cloud. El plan completo está en [CLOUD-MASTERPLAN.md](CLOUD-MASTERPLAN.md).

---

## 4. Arquitectura en un diagrama

```text
Móvil / PC
   │ HTTPS  (cookies HttpOnly, SSE)
   ▼
Cloudflare Edge  (zona gamatory.com, Universal SSL)
   │ Named Tunnel — cloudflared, sin puertos 80/443
   ▼
Azure VM Ubuntu  (Student Pack, B2ats_v2 1 GiB + 4 GB swap)
   └── Docker: Gamagitos
         ├── Node 22 — UI estática + API + SSE en 127.0.0.1:3000
         ├── GitHub OAuth + allowlist + cookie HMAC
         ├── /data/gitbot   bots.json, threads.json, models.local.json, OpenCode
         ├── /data/repos    <owner>/<repo> clonados por GitHub API
         └── opencode serve 1.19.3 (127.0.0.1:4096)
               └── git + bash + tools dentro del repo del thread
```

Flujo de un turno: el navegador manda `POST /chat` → el server elige el thread/repo → OpenCode ejecuta tools en ese repo → los eventos salen por `GET /events` (SSE con `seq` e `id:`) → Cloudflare los reenvía al móvil. El heartbeat mantiene viva la conexión cuando el agente piensa o corre una tool larga.

---

## 5. Trade-offs y limitaciones honestas

| Limitación actual | Impacto real | Mitigación / plan |
|---|---|---|
| **Sesiones en memoria** | Reiniciar el contenedor desloguea a todos; no hay multi-instancia | Aceptable en Fase 1; Redis o sesión stateless cuando escale |
| **Single-user con una key LLM en env** | Todos los turnos usan la misma `OPENROUTER_API_KEY`/`ANTHROPIC_API_KEY`; no hay BYOK ni aislamiento por colaborador | GIT-217: `keys.enc` + contenedor OpenCode por usuario |
| **B2ats_v2: 1 GiB RAM + 4 GB swap** | Un turno OpenCode puede ir justo; compilar la imagen en la VM es lento y puede meter presión de memoria | Swap ayuda; build fuera de la VM o subir a B2ms al abrir Fase 2 |
| **Bots globales en `/data/gitbot`** | Abrir otro repo no cambia el catálogo de bots; todavía no se lee `.gitbot/bots.json` del repo | Fase 2: cargar el catálogo del repo y mergear overrides locales |
| **OAuth App con scope `repo`** | Permiso amplio sobre todos los repos del usuario | Allowlist cerrada hoy; GitHub App granular en Fase 3 |
| **Un solo proceso/instancia** | No hay alta disponibilidad; si el contenedor cae, cae el servicio | `--restart unless-stopped`; HA recién con uso real |
| **Puerto fijo 3000** | Cambiarlo exige override del CMD o rebuild | Documentado en CLOUD-DEPLOY; no es un parámetro de entorno |
| **Sin backups automáticos** | Perder el volumen borra bots, hilos y clones | Snapshot manual del volumen; automatizar en Fase 3 |
| **Sin aislamiento entre usuarios todavía** | Compartir la instancia con otra persona expondría archivos/keys | No abrir a colaboradores hasta completar GIT-217 |

---

## 6. Preguntas concretas para pedir consejo

1. **Aislamiento multi-usuario:** ¿1 contenedor OpenCode por usuario activo es el piso correcto, o conviene 1 por thread/repo? ¿Docker sibling containers desde el server, o un launcher separado con systemd/Fly Machines?
2. **Sesiones y auth:** con una sola instancia, ¿seguimos con cookie HMAC + `Map` en memoria o pasamos ya a sesión stateless/JWT firmada? ¿Cómo manejamos revocación y reinicios sin Redis?
3. **BYOK:** `keys.enc` por usuario con AES-256-GCM y una master key en env, ¿es suficiente para el threat model? ¿Vale la pena KMS/OS keyring o es sobre-ingeniería para Fase 2?
4. **GitHub App vs OAuth App:** ¿migramos a GitHub App antes de abrir colaboradores o alcanza con validar permisos del repo vía API? ¿Qué permission set mínimo necesitamos para clonar/pull sin scope `repo`?
5. **Escala en 1 GiB:** ¿cuánta RAM real consume un `opencode serve` + un turno típico? ¿Cuándo conviene mover el launcher a contenedores gestionados en vez de seguir en la VM?
6. **Contrato `.gitbot/`:** al leer bots del repo, ¿merge repo → local → defaults, o al revés? ¿Cómo versionamos el schema sin romper repos viejos?
7. **Operación:** ¿qué métricas alertar primero en esta etapa: OOM, reinicios del contenedor, errores 524/SSE, latencia de turnos o fallos de GitHub API? ¿Backup diario del volumen o snapshots de Azure?

---

## Referencias rápidas

- Deploy y checklist: [CLOUD-DEPLOY.md](CLOUD-DEPLOY.md)
- Plan de producto y fases: [CLOUD-MASTERPLAN.md](CLOUD-MASTERPLAN.md)
- API Cloud (gate, OAuth, repos): [API.md](API.md#cloud)
- Persistencia portable vs local: [ARCHITECTURE.md](ARCHITECTURE.md#portable-state-vs-machine-local-state)
- Marca y tokens: [../ui/BRANDING.md](../ui/BRANDING.md)
