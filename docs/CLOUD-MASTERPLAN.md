# Master Plan — GitBot Cloud (`gamagitos.gamatory.com`)

> Plan de producto y arquitectura mínima (criterio Ponytail) para operar GitBot en la nube, conectarlo a repositorios de GitHub y compartir equipos de bots con colaboradores usando sus propias API keys (BYOK).

---

## 1. Problema y usuarios

| Usuario | Dolor actual | Objetivo |
| --- | --- | --- |
| **Dueño (admin)** | GitBot solo corre en `localhost`; no sirve desde móvil ni otros dispositivos sin dejar el PC prendido o abrir túneles manuales. | Abrir `https://gamagitos.gamatory.com` desde cualquier dispositivo, elegir un repo de GitHub y operar sus bots. |
| **Colaborador** | Los bots de un proyecto viven solo en el `.gitbot/` local del dueño; no hay forma segura de compartir los roles/instrucciones sin compartir API keys ni historial. | Entrar por GitHub al mismo repo, heredar los bots del proyecto, cargar **sus propias API keys (BYOK)** y asignar modelos sin ver credenciales ni hilos ajenos. |

**Evidencia del repositorio actual:**
- GitBot mezcla configuración portable y estado local en `.gitbot/` (`bots.json`, `threads.json`, `routing-groups.json`, `routing-ledger.json`, `server.lock`, `opencode-v1-data/` — ver `src/bot-store.ts`, `src/routing.ts`, `src/routing-ledger.ts`).
- La API HTTP actual no tiene autenticación (`README.md`, `src/server.ts`).
- Ya existen piezas reutilizables: `cloneRepo()` en `src/workspace.ts`, servicio de UI estática same-origin (`src/static-ui.ts` + `ui/app/lib/api.ts` con `BASE = ""`), lista allowlist de campos portables de un bot en `ui/app/lib/share.ts`, y reconexión SSE con `Last-Event-ID` en `src/server.ts`.

---

## 2. Arquitectura recomendada (2 piezas + Git)

```text
Navegador (PC / móvil / colaborador)
   │ HTTPS (Universal SSL gratis en *.gamatory.com)
   ▼
Cloudflare Edge (zona gamatory.com ya pagada)
   │ Named Cloudflare Tunnel (cloudflared — soporta SSE, 0 puertos abiertos)
   ▼
Azure VM Linux (crédito GitHub Student Pack)
   └── GitBot Cloud (Node — sirve UI + API en el mismo origin)
         ├── Auth: GitHub OAuth + validación de acceso al repo vía GitHub API
         ├── Config compartida (en Git): .gitbot/bots.json + .gitbot/skills/
         ├── Estado privado por usuario (/data/users/<gh_id>/):
         │     ├── keys.enc          (BYOK cifradas AES-256-GCM en servidor)
         │     ├── models.local.json (modelo por bot elegido por este usuario)
         │     └── threads.json
         └── Sandbox por usuario activo (Docker):
               1 contenedor OpenCode 1.x + git + su clone del repo + SOLO sus keys
```

### Decisiones clave de infraestructura

1. **Subdominio en Cloudflare (`gamagitos.gamatory.com`), NO un 3er Cloudflare Pages:**
   - Aunque Cloudflare Pages Free permite hasta **100 proyectos** y **100 custom domains por proyecto**, GitBot necesita `opencode`, `git`, `bash` y aislamiento de procesos, lo cual no corre en Pages ni Workers.
   - GitBot ya sirve su UI estática desde el mismo proceso Node (`BASE = ""`). Separar UI en Pages y API en Azure agrega CORS, cookies cross-origin y doble deploy sin beneficio.
   - `gamatory.com` y `gamaflow.gamatory.com` permanecen intactos en Cloudflare Pages. Universal SSL cubre gratis los subdominios de primer nivel (`*.gamatory.com`).
2. **Named Cloudflare Tunnel (`cloudflared`) en la VM Azure:**
   - Elimina necesidad de abrir puertos 80/443 en la VM y evita administrar Caddy/Let's Encrypt.
   - Soporta SSE (a diferencia de Quick Tunnels `*.trycloudflare.com`, que bufferean `text/event-stream`).
   - **Guarda obligatoria:** Cloudflare aplica `Proxy Read Timeout` de **125s** (`Error 524`) si el origen no emite bytes. `GET /events` (`src/server.ts`) debe emitir un heartbeat `: ping\n\n` cada 25s además de conservar `Last-Event-ID`. *(Plan B si algún día se requiere: pasar el registro DNS a nube gris DNS-only + Caddy).*
3. **Aislamiento obligatorio por usuario (seguridad no negociable):**
   - Los bots ejecutan `bash`. Compartir un único proceso `opencode serve` entre usuarios permitiría leer archivos o variables de entorno de terceros.
   - Piso mínimo para multi-usuario: **1 contenedor Docker efímero por usuario activo** (`--memory=1g --cpus=1`, idle-stop a 15 min), montando únicamente `/data/users/<gh_id>/repos/<repo>` e inyectando únicamente sus API keys descifradas.
4. **Cloudflare Secrets / Workers AI no se usan para BYOK:**
   - Los Secrets de Cloudflare pertenecen al despliegue del operador, no a credenciales dinámicas por colaborador. Las API keys BYOK viven cifradas en el disco del servidor (`/data/users/<gh_id>/keys.enc`) y nunca vuelven al navegador ni a logs.

---

## 3. Triage de herramientas disponibles

### Elegido para MVP ($0 extra)
- **Cloudflare (tu zona `gamatory.com` ya pagada):** DNS, Universal SSL, Named Tunnel (`cloudflared`) y opcionalmente Cloudflare Access Free en Fase 1 como candado extra antes de abrir a colaboradores.
- **Microsoft Azure (GitHub Student Pack — $100 crédito; extender con Visual Studio Dev Essentials si aplica):** 1 VM Linux Ubuntu (`B2s`/`B2ms`, 2 vCPU, 4–8 GB RAM) + Docker + volumen persistente.
- **GitHub Pro (Student Pack):** OAuth App en Fase 1 (solo dueño) → GitHub App en Fase 2 (permisos acotados a repos elegidos para colaboradores).

### Reserva (solo cuando aparezca necesidad medida)
- **Sentry (Student Pack):** sumar en Fase 2/3 si fallos remotos de UI/SSE no alcanzan con `docker logs`.
- **Doppler Team (Student Pack):** solo para secretos de infraestructura del servidor (`GITHUB_CLIENT_SECRET`, `MASTER_KEY`) si crece a múltiples entornos; nunca para BYOK de usuarios.
- **GitHub Codespaces Pro (Student Pack):** solo como `.devcontainer/devcontainer.json` opcional para desarrollo rápido; no como servidor persistente.

### Descartado (YAGNI)
- **Runner local + puente WebSocket:** reemplazado por sincronización vía Git (`.gitbot/`). Proyectos que requieran builds locales Windows/Mac/GPU siguen corriendo `gitbot start` en local sobre el mismo `.gitbot/`.
- **File System Access en navegador:** no ejecuta agentes/CLI y no funciona en móvil.
- **IP Whitelist / DDNS:** rompe en redes móviles (4G/5G) y con colaboradores; reemplazado por autenticación GitHub.
- **Name.com:** innecesario al tener `gamatory.com` en Cloudflare.
- **Heroku:** disco efímero, sin Docker para aislamiento, timeouts cortos.
- **Clerk Pro / MongoDB Atlas / Appwrite / Datadog / New Relic / AstraSecurity / ConfigCat / DevCycle / LocalStack / Camber:** redundantes o sobre-ingeniería para esta etapa.

---

## 4. Split de `.gitbot/` (compartido en Git vs privado)

Basado en la frontera portable de `ui/app/lib/share.ts`:

| Vive en Git (compartido en el repo) | Ignorado por Git (privado por usuario/máquina) |
| --- | --- |
| `.gitbot/bots.json` — solo campos portables: `id`/slug, `name`, `emoji`, `description`, `instructions`, `setupInstructions`, `permissionMode`, `allowedTools`, `disallowedTools`, `temperature`, `tools` (**sin** `model`, `repoPath`, `setupStatus`, `setupThreadId`). | `.gitbot/models.local.json` (modelo o grupo elegido por el usuario para cada bot). |
| `.gitbot/team-bootstrap.md` y `.gitbot/agents/*.md`. | `keys.enc` (API keys BYOK cifradas en servidor). |
| `.gitbot/skills/` (skills propias del proyecto, sin secretos). | `threads.json`, `routing-groups.json`, `routing-ledger.json`, `server.lock`, `opencode-v1-data/`. |
| `.gitbot/.gitignore` (auto-generado). | Skills globales del PC (`~/.config/magpie/...`) y MCPs personales con credenciales. |

Resultado: un mismo repositorio sirve tanto en **GitBot Cloud** como en **`gitbot start` local** sin duplicar definiciones de bots.

---

## 5. Alcance MVP (6 capacidades)

1. **Split portable de `.gitbot/`:** `.gitignore` automático y merge al leer entre `.gitbot/bots.json` del repo y `models.local.json` del usuario.
2. **Autenticación GitHub OAuth:** login/logout, cookie `HttpOnly` + `Secure` firmada con HMAC (`crypto` stdlib) y allowlist inicial de usuarios GitHub.
3. **Selector de repositorios de GitHub:** listado vía GitHub API + clone/pull aislado por usuario en `/data/users/<gh_id>/repos/<owner>/<repo>`.
4. **BYOK por usuario:** formulario simple para registrar/rotar API keys de proveedores (ej. OpenRouter, Anthropic, OpenAI) cifradas en servidor; nunca expuestas en respuestas ni logs.
5. **Asignación de modelo por usuario:** modelo default global del usuario para todos los bots + override opcional por bot en `models.local.json`.
6. **Sandbox OpenCode por usuario:** contenedor Docker OpenCode 1.x levantado bajo demanda con las keys del usuario, límites de CPU/RAM e idle-stop (15 min).

**Explícitamente fuera del MVP:**
- Runner local / protocolo WebSocket.
- Apertura de carpetas locales desde navegador (File System Access).
- Claude Code y Codex en nube (OpenCode como único harness en cloud).
- Sincronización de MCPs o skills locales del PC del usuario hacia la nube.
- Base de datos externa (Postgres/Mongo), billing/Stripe o gestión de organizaciones custom (GitHub gobierna permisos del repo).
- Builds nativos Windows/Mac/GPU (ej. Unity/Unreal).

---

## 6. Flujo crítico de usuario

1. **Dueño (una vez por repo):** prepara `.gitbot/` con `.gitignore` y sube `.gitbot/bots.json` (sin `model` ni rutas locales) a GitHub.
2. **Dueño o Colaborador** abre `https://gamagitos.gamatory.com` → "Sign in with GitHub".
3. **Selecciona repositorio** de su lista de GitHub → el servidor verifica acceso, clona/actualiza en su carpeta aislada y carga los bots del repo.
4. **Configura BYOK (solo primera vez):** pega su API key de proveedor y elige un modelo default (con opción de override por bot).
5. **Abre thread y chatea:** el bot corre en el contenedor aislado del usuario → revisa diffs → decide si hace commit/push o PR.

---

## 7. Fases de ejecución

### Fase 0 — Split `.gitbot/` (local, 1–2 días)
- Separar `bots.json` portable de `models.local.json` y generar `.gitbot/.gitignore`.
- **Aceptación:** clonar un repo con `.gitbot/bots.json` en otra carpeta permite levantar `gitbot start`, asignar modelos propios y correr un turno sin contaminar `git status`.

### Fase 1 — `gamagitos.gamatory.com` single-user (2–3 días)
- Levantar 1 VM Linux Ubuntu en Azure (Student Pack) + Docker + Named Cloudflare Tunnel hacia `gamagitos.gamatory.com`.
- Agregar heartbeat SSE cada 25s en `GET /events` (`src/server.ts`).
- Agregar GitHub OAuth (allowlist = solo tu cuenta) + selector de repos GitHub + clone/pull.
- *(Opcional sin código)* Activar Cloudflare Access Free delante del subdominio mientras dure la fase privada.
- **Aceptación:** desde el celular (4G/Wi-Fi), iniciar sesión en `https://gamagitos.gamatory.com`, abrir un repo propio y completar un turno de OpenCode sin errores `524` ni cortes de SSE.

### Fase 2 — Colaboradores + BYOK aislado (5–7 días)
- Implementar almacenamiento cifrado `/data/users/<gh_id>/keys.enc` (AES-256-GCM) y `models.local.json` por usuario.
- Implementar launcher Docker (1 contenedor OpenCode 1.x por usuario activo, `--memory=1g --cpus=1`, idle-stop 15 min).
- Validar permisos del colaborador sobre el repo vía GitHub API antes de clonar/abrir.
- **Aceptación:** un colaborador entra con su GitHub a un repo compartido, carga su propia API key, elige su modelo y corre un turno; desde `bash` en su contenedor no puede leer archivos ni keys de otro usuario.

### Fase 3 — Endurecimiento (solo con uso real)
- Migrar de GitHub OAuth App a **GitHub App** (acceso granular por repositorio en lugar de scope `repo` amplio).
- Cuotas de disco por usuario, alertas de crédito Azure ($50 / $80), y Sentry del Student Pack si hace falta observabilidad en producción.

*Techo Ponytail declarado:* 1 VM `B2ms` (8 GB RAM) sostiene ~4–6 contenedores OpenCode concurrentes. Al superar ~10 usuarios concurrentes, reemplazar únicamente el launcher de contenedores (ej. Fly Machines / Azure Container Apps) conservando el mismo contrato `.gitbot/` y la misma API.

---

## 8. Métricas de 90 días

| Métrica | Definición | Objetivo 90d |
| --- | --- | --- |
| Uso remoto del dueño | Turnos completados en `gamagitos.gamatory.com` fuera de `localhost` | >= 10 turnos/semana |
| Tiempo de onboarding colaborador | Minutos desde primer login hasta primer turno completado con BYOK propio | < 5 min |
| Colaboradores activos | Colaboradores distintos que completan >= 1 turno en un repo compartido | >= 2 |
| Incidentes de secretos | API keys o `threads.json` expuestos en Git, logs, respuestas HTTP o entre usuarios | 0 |
| Confiabilidad de SSE | Turnos que terminan sin `524` ni bloqueo permanente tras reconexión móvil | >= 95% |
| Costo real fuera de créditos | Gasto mensual adicional sobre dominio Cloudflare existente + créditos Student Pack | $0/mes |

---

## 9. Riesgos y supuestos a validar

1. **Cambio de BYOK exige reinicio del contenedor del usuario:** OpenCode 1.x carga proveedores al iniciar; guardar una nueva key debe recrear el contenedor del usuario (~2s).
2. **Consumo de crédito Azure:** configurar alertas de presupuesto ($50 y $80) y tamaño inicial `B2s`/`B2ms`. Al empaquetar en Docker, migrar a cualquier VPS de $5/mes toma ~15 min.
3. **Permisos de GitHub OAuth:** el scope `repo` es amplio; aceptable para Fase 1 (solo dueño), obligatorio pasar a GitHub App antes de abrir a colaboradores externos.
4. **Skills y MCPs locales no viajan a la nube:** documentar que en cloud solo operan skills versionadas en el repo (`.agents/skills`, `.gitbot/skills`) y herramientas dentro de la imagen Docker.
5. **Streaming SSE en Cloudflare Tunnel:** validar explícitamente en Fase 1 un turno > 3 minutos con heartbeat cada 25s para confirmar 0 errores `524`.

---

## 10. Decisiones abiertas y siguiente experimento

### Decisiones pedidas al usuario
1. **¿Partimos por Fase 0 (split `.gitbot/` local) o Fase 1 (spike `gamagitos.gamatory.com` en Azure con túnel)?** *(Recomendado: Fase 0 primero porque destraba el contrato de datos y sirve hoy mismo en local).*
2. **¿Allowlist cerrada para Fase 1 (solo tu usuario GitHub) y colaboradores recién en Fase 2?** *(Recomendado: sí, evita construir aislamiento multi-usuario antes de validar uso remoto real).*

### Siguiente experimento más barato (hoy, 20 min, $0)
En un repo real tuyo:
1. Crear `.gitbot/.gitignore` excluyendo `threads.json`, `routing-groups.json`, `routing-ledger.json`, `server.lock`, `opencode-v1-data/`, `models.local.json`, `keys.enc`.
2. Clonar el repo en una carpeta temporal con solo `.gitbot/bots.json` limpio (sin `model` ni `repoPath`).
3. Ejecutar `gitbot start` simulando a un colaborador y verificar si asignar un modelo propio sobre bots heredados cumple el flujo esperado antes de aprovisionar Azure.
