# GitBot Cloud — despliegue Fase 1 (`gamagitos.gamatory.com`)

Runbook de GIT-215: una VM Ubuntu en Azure (crédito Student Pack), un GitHub OAuth App (solo el dueño en la allowlist), GitBot en Docker y un Named Cloudflare Tunnel hacia `gamagitos.gamatory.com`. **No se abren puertos 80/443**: `cloudflared` sale hacia Cloudflare y habla con `127.0.0.1:3000` en la VM.

Cubre solo la Fase 1 (un usuario). BYOK, contenedores por usuario y GitHub App son Fase 2/3 y no existen todavía en el código. El auth y el selector de repos viven en `src/cloud-auth.ts`; el `Dockerfile` construye la UI estática, el CLI y empaqueta OpenCode 1.19.3 fijo en la imagen.

## 0. Requisitos

| Cosa | Detalle |
|---|---|
| Dominio | `gamatory.com` activo en Cloudflare |
| Azure | Suscripción con el crédito de GitHub Student Pack |
| GitHub | Cuenta dueña del repo y un OAuth App nuevo |
| Acceso | Cliente SSH para entrar a la VM |

## 1. Crear el GitHub OAuth App

1. GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Llena:

   | Campo | Valor |
   |---|---|
   | Application name | `GitBot Cloud` |
   | Homepage URL | `https://gamagitos.gamatory.com` |
   | Authorization callback URL | `https://gamagitos.gamatory.com/auth/github/callback` |

3. **Register application**.
4. Copia el **Client ID**.
5. **Generate a new client secret** y copia el valor (solo se muestra una vez).

Anota el login de GitHub que vas a usar (`@usuario`): es el que va en `GITBOT_ALLOWED_USERS`. El scope que pide GitBot es `read:user repo`; cualquier otra cuenta GitHub queda rechazada aunque se autentique.

## 2. Provisionar la VM en Azure

1. Portal de Azure → **Create a resource → Virtual Machine**.
2. Configuración mínima:
   - **Image:** Ubuntu Server 22.04 LTS o 24.04 LTS.
   - **Size:** `Standard_B2s` (2 vCPU, 4 GB) o `Standard_B2ms` (8 GB).
   - **Authentication:** SSH public key.
   - **Inbound ports:** solo **SSH (22)**. No abras 80 ni 443.
3. Crea la VM, anota su IP pública y entra:

```bash
ssh <usuario>@<IP_PUBLICA>
```

4. Instala Docker y git:

```bash
sudo apt-get update && sudo apt-get install -y docker.io git curl ca-certificates
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
newgrp docker
docker --version
```

## 3. Preparar secretos y env vars

Genera el secreto HMAC (obligatorio: sin él no se firma ninguna cookie y el login falla):

```bash
openssl rand -hex 32
```

Crea `/home/$USER/gitbot-cloud.env` con este contenido exacto:

```bash
GITBOT_CLOUD_MODE=1
GITHUB_CLIENT_ID=<client-id-del-paso-1>
GITHUB_CLIENT_SECRET=<client-secret-del-paso-1>
GITBOT_AUTH_SECRET=<salida-de-openssl-rand-hex-32>
GITBOT_ALLOWED_USERS=<tu-login-github>
GITBOT_PUBLIC_URL=https://gamagitos.gamatory.com
GITBOT_COOKIE_SECURE=1
GITBOT_DATA_DIR=/data/gitbot
GITBOT_REPOS_DIR=/data/repos
GITBOT_OPENCODE_DATA_HOME=/data/gitbot/opencode-v1-data
OPENROUTER_API_KEY=<tu-api-key-de-openrouter>
# o, si usas Anthropic directo:
# ANTHROPIC_API_KEY=<tu-api-key-de-anthropic>
```

`OPENROUTER_API_KEY` / `ANTHROPIC_API_KEY` es la key del proveedor LLM que usan los bots OpenCode en esta Fase 1 single-user: `src/start-opencode.ts` hereda `process.env` al lanzar `opencode serve`, así que la key que pongas acá es la que responde los turnos. No hay BYOK por usuario todavía; no la subas al repo y deja el env file con `chmod 600`.

```bash
chmod 600 ~/gitbot-cloud.env
```

Variables que lee `readCloudConfig()` en `src/cloud-auth.ts`:

| Variable | Requerida | Qué hace |
|---|---|---|
| `GITBOT_CLOUD_MODE` | sí (`1`) | Enciende el modo cloud y el gate de auth |
| `GITHUB_CLIENT_ID` | sí | Client ID del OAuth App. No vacío también enciende cloud mode |
| `GITHUB_CLIENT_SECRET` | sí | Client secret para el intercambio de `code` |
| `GITBOT_AUTH_SECRET` | sí | Clave HMAC-SHA256 de la cookie de sesión y del `state` OAuth |
| `GITBOT_ALLOWED_USERS` | sí | Logins GitHub permitidos, separados por coma, case-insensitive |
| `GITBOT_PUBLIC_URL` | sí | Base pública; arma el `redirect_uri` como `<url>/auth/github/callback` |
| `GITBOT_COOKIE_SECURE` | no | `1` = cookie siempre `Secure`; `0` = nunca; sin set = auto según `X-Forwarded-Proto` (Cloudflare manda `https`) |
| `GITBOT_GITHUB_OAUTH_URL` | no | Default `https://github.com` |
| `GITBOT_GITHUB_API_URL` | no | Default `https://api.github.com` |

Rutas de datos que usa la imagen:

| Variable | La lee | Contenido |
|---|---|---|
| `GITBOT_DATA_DIR=/data/gitbot` | `src/bot-store.ts` | `bots.json`, `threads.json`, `models.local.json`, `routing-*.json`, `server.lock` |
| `GITBOT_REPOS_DIR=/data/repos` | `src/cloud-auth.ts` | Clones en `/data/repos/<owner>/<repo>` |
| `GITBOT_OPENCODE_DATA_HOME=/data/gitbot/opencode-v1-data` | `src/start-opencode.ts` | `XDG_DATA_HOME` de OpenCode 1.x (SQLite y sesiones), separado de OpenCode 2.x |

El `Dockerfile` trae las rutas y `GITBOT_OPENCODE_BIN=/opt/opencode-v1/node_modules/opencode-ai/bin/opencode` como `ENV` por defecto. El env file repite lo necesario y fija `GITBOT_PUBLIC_URL=https://gamagitos.gamatory.com`, que es la URL con la que se arma el `redirect_uri` de OAuth. Los volúmenes de abajo son los que hacen persistentes `/data/gitbot` y `/data/repos`.

## 4. Construir y levantar el contenedor

```bash
git clone https://github.com/gitbot-hq/GitBot.git ~/GitBot
cd ~/GitBot
docker build -t gitbot-cloud:latest .
docker volume create gitbot-data
docker volume create gitbot-repos
```

El `.dockerignore` deja fuera del build context `node_modules`, `dist`, `.git`, `.env*`, `.gitbot` y otros directorios locales, así que la imagen se construye desde el repo limpio.

Arranca con el `CMD` por defecto de la imagen (no hace falta repetir comando):

```bash
docker run -d --name gitbot-cloud --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  -v gitbot-data:/data/gitbot \
  -v gitbot-repos:/data/repos \
  --env-file ~/gitbot-cloud.env \
  gitbot-cloud:latest
```

El `CMD` del Dockerfile arranca `node dist/index.js start --port 3000 --public-url <URL pública>`; en este runbook la URL es `https://gamagitos.gamatory.com`. La imagen es multi-stage (`node:22-bookworm-slim`), instala `git`, `ca-certificates` y `curl`, compila el CLI + la UI estática y trae OpenCode 1.19.3 en `/opt/opencode-v1` con `GITBOT_OPENCODE_BIN` ya apuntando ahí. El `HEALTHCHECK` consulta `http://127.0.0.1:3000/health` cada 30 s.

> [!NOTE]
> Si la imagen horneada todavía declara el host anterior en su `ENV GITBOT_PUBLIC_URL` o en el `CMD`, el valor que manda para OAuth es `GITBOT_PUBLIC_URL` de `~/gitbot-cloud.env`. Rebuild de la imagen cuando GIT-215 actualice el `Dockerfile` a `gamagitos.gamatory.com`.

Notas de por qué esos flags:

- `-p 127.0.0.1:3000:3000` publica el puerto solo en loopback de la VM; nadie entra desde fuera, solo `cloudflared` local.
- `--public-url` va en el `CMD` del Dockerfile y hace que el server escuche en todas las interfaces **dentro** del contenedor (sin él, `gitbot start` usa el modo local y bindea `127.0.0.1`, que el port mapping de Docker no alcanza). No reemplaza a `GITBOT_PUBLIC_URL`: esa env fija el `redirect_uri` de OAuth.
- `-v gitbot-data:/data/gitbot` guarda bots, hilos y estado de OpenCode; `-v gitbot-repos:/data/repos` guarda los clones. Sin esos volúmenes, `docker rm` pierde ambos.

> [!WARNING]
> **Puerto fijo en 3000.** `src/index.ts` define `-p, --port` con default `3000`, y el `CMD` del Dockerfile lo fija con `--port 3000`; no hay variable de entorno para el puerto (`PORT=3000` en la imagen solo lo usa el `HEALTHCHECK`). Para cambiarlo hay que reconstruir la imagen o sobreescribir el comando; en ese caso hay que volver a pasar `--public-url` (si no, el server bindea `127.0.0.1` dentro del contenedor y el port mapping deja de responder), actualizar `PORT` (que usa el `HEALTHCHECK`), `-p` y el `service` del tunnel. Lo mismo aplica a `--public-url`: cambiarlo exige override del `CMD` o rebuild.

Verifica el arranque:

```bash
docker logs -f gitbot-cloud
# en otra terminal
curl -s http://127.0.0.1:3000/health
```

Debe responder `{"status":"ok",...}`. Si un turno de OpenCode falla por proveedor, revisa que `OPENROUTER_API_KEY` o `ANTHROPIC_API_KEY` esté en `~/gitbot-cloud.env` y que el bot use un `model` en formato `provider/model`.

### 4.1 Memoria y carga en la VM 2c/4GB (GIT-245)

Perfil medido con `node scripts/bench-memory.mjs` (data dir temporal, sin red): el server queda estable en ~75 MB RSS base y ~15 MB de heap tras 2000 lecturas de `/bots` + `/threads`; el pico de heapTotal (~80 MB) es un high-water mark de V8, no un leak. Aun así conviene acotar el proceso y el contenedor:

- **Node heap cap:** `NODE_OPTIONS=--max-old-space-size=1024` en el env del contenedor (mitad de la RAM, deja aire al SO y a `opencode serve` por usuario). Sin esto V8 puede crecer hasta ~2 GB antes de comprimir.
- **Docker:** `docker run --memory=2g --memory-swap=3g --cpus=1.5 ... gitbot-cloud` (o `deploy.resources` en compose). El swap de 1 GB absorbe picos sin matar el proceso; 2 GB de límite dejan ~2 GB para `opencode serve` (uno por usuario cloud, ver GIT-230 para el sandbox Docker por usuario).
- **Swap:** si la VM no tiene, `sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile` (persistir en `/etc/fstab`).
- **Health:** `curl -s http://127.0.0.1:3000/health` cada 30 s (ya es el `HEALTHCHECK` de la imagen) y `docker stats gitbot-cloud` para vigilar RSS. No hay endpoint nuevo: `/health` y `/runs` ya alcanzan para saber si el server y los turnos están vivos.
- **Cotas del server (env opcionales, defaults seguros):** `GITBOT_SESSIONS_MAX` (200) corta sesiones terminadas viejas; `GITBOT_SESSION_IDLE_MS` (15 min) desaloja una sesión terminada tras ese tiempo. `opencode serve` de cada usuario tiene su propio `XDG_DATA_HOME` en `/data/gitbot/users/<gh_id>/opencode-v1-data`, así que su SQLite no se mezcla ni crece dentro del proceso Node.

## 5. Configurar el Named Cloudflare Tunnel

En el dashboard de Cloudflare (**Zero Trust → Networks → Tunnels**):

1. **Create a tunnel → Cloudflared**.
2. Nombre: `gitbot`.
3. Copia el **tunnel token**.
4. En la configuracion del tunnel, **Public hostname**:
   - Subdomain: `gitbot`
   - Domain: `gamatory.com`
   - Service: **HTTP** → `127.0.0.1:3000`
5. Guarda. Cloudflare crea el registro DNS `gamagitos.gamatory.com` (proxy naranja).

En la VM, instala `cloudflared` y registra el servicio con el token:

```bash
curl -L --output /tmp/cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i /tmp/cloudflared.deb
sudo cloudflared service install <TUNNEL_TOKEN>
sudo systemctl status cloudflared --no-pager
```

Comprueba desde tu PC:

```bash
curl -s https://gamagitos.gamatory.com/health
```

El Named Tunnel soporta SSE (a diferencia de los Quick Tunnels `*.trycloudflare.com`, que bufferean `text/event-stream`). El heartbeat `: ping\n\n` de `GET /events` y `GET /permissions/events` (25 s por defecto, `GITBOT_SSE_HEARTBEAT_MS`) evita el Error 524 de Cloudflare.

## 6. Cloudflare Access Free (opcional, Fase 1 privada)

Candado extra delante del subdominio, sin tocar código:

1. Zero Trust → **Access → Applications → Add an application → Self-hosted**.
2. Application name: `GitBot Cloud`.
3. Application domain: `gamagitos.gamatory.com`.
4. Policy: **Allow**, Include → **Emails** → tu email.
5. Guarda y prueba desde el móvil: primero pide login de Cloudflare Access, después el login de GitHub de GitBot.

Access no reemplaza la allowlist de GitBot: `GITBOT_ALLOWED_USERS` sigue siendo obligatoria. Mientras Access esté activo, los `curl` sin sesión de Access reciben redirección a Cloudflare Access en vez de la respuesta JSON de GitBot; haz las pruebas de API con navegador o antes de activarlo.

## 7. Checklist de verificación desde móvil

Marca cada punto con el celular en 4G (no solo Wi-Fi):

- [ ] **Salud pública:** `curl -s https://gamagitos.gamatory.com/health` responde `{"status":"ok",...}`.
- [ ] **Modo cloud activo:** `curl -s https://gamagitos.gamatory.com/auth/me` responde `{"cloudMode":true,"authenticated":false}` (200, sin cookie).
- [ ] **Gate cerrado:** `curl -s -o /dev/null -w "%{http_code}\n" https://gamagitos.gamatory.com/bots` devuelve `401` (sin Access; con Access puede ser `302`).
- [ ] **Login:** abrir `https://gamagitos.gamatory.com`, pulsar **Sign in with GitHub**, autorizar. Vuelve a `/` con el selector **Choose a repository** y `Signed in as @<tu-login>`.
- [ ] **Allowlist:** entrar con otra cuenta GitHub (si puedes) termina en `/?auth_error=forbidden`; no hay acceso.
- [ ] **Abrir repo:** elegir un repo → `Cloning…` la primera vez, `Sync` después. En la VM: `docker exec gitbot-cloud ls -la /data/repos/<owner>/<repo>` muestra el clon.
- [ ] **Turno OpenCode > 3 min:** con `OPENROUTER_API_KEY` o `ANTHROPIC_API_KEY` cargada en `~/gitbot-cloud.env`, abrir un hilo con un bot de `agent: opencode` y lanzar un prompt que tarde más de 3 minutos. Debe terminar sin **Error 524**, sin corte de SSE y sin botón de reintento.
- [ ] **Heartbeat visible:** en DevTools del navegador (Network → el stream `events`) aparecen comentarios `: ping` cada ~25 s durante el turno. Si `GITBOT_SSE_HEARTBEAT_MS` está en `0` o no numérico, el heartbeat se apaga y el 524 vuelve.
- [ ] **Recarga móvil:** recargar la página a mitad de turno y confirmar que el chat se reengancha y muestra el historial.
- [ ] **Logout:** **Sign out** vuelve a la pantalla de login; `/bots` responde `401` sin cookie.
- [ ] **Persistencia:** `docker restart gitbot-cloud` mantiene bots en `/data/gitbot` y clones en `/data/repos`, pero **cierra las sesiones** (viven en memoria): hay que iniciar sesión de nuevo.

## 8. Problemas comunes

| Síntoma | Causa probable | Arreglo |
|---|---|---|
| `/?auth_error=config` tras autorizar | Falta `GITBOT_AUTH_SECRET`, `GITHUB_CLIENT_ID` o `GITHUB_CLIENT_SECRET` | Revisa `~/gitbot-cloud.env` y reinicia el contenedor |
| `/?auth_error=state` | `state` no coincide con la cookie: `GITBOT_PUBLIC_URL` incorrecto, callback URL distinto o cookies bloqueadas | Verifica `https://gamagitos.gamatory.com/auth/github/callback` en el OAuth App y que el dominio sea exactamente el mismo |
| `/?auth_error=forbidden` | El login no está en `GITBOT_ALLOWED_USERS` | Agrega el login (sin `@`) separado por coma y reinicia |
| `/?auth_error=token` | `GITHUB_CLIENT_SECRET` inválido o regenerado | Genera otro secret en el OAuth App y actualiza el env |
| `/?auth_error=user` o `github` | Falla la API de GitHub (`GITBOT_GITHUB_API_URL`) o la red del contenedor | Prueba desde la VM `curl -s https://api.github.com` y revisa `docker logs gitbot-cloud \| grep cloud-auth` |
| `401 Authentication not configured` en API | Modo cloud sin `GITBOT_AUTH_SECRET` | Define el secreto y reinicia |
| `401 Session not found` | El contenedor se reinició; las sesiones son en memoria | Inicia sesión de nuevo |
| `502 Failed to list GitHub repositories` / `Failed to verify repository access` | GitHub API no responde o token vencido/revocado | Re-login y revisa conectividad del contenedor |
| `500 Git cloned failed` / `Git pulled failed` | Disco lleno o conflicto en `pull --ff-only` | `docker logs gitbot-cloud`, revisa espacio en el volumen `gitbot-repos` (`docker system df -v`) y resuelve el conflicto en `/data/repos/<owner>/<repo>` |
| Turno OpenCode falla por proveedor | Falta la API key LLM o el bot tiene un `model` inválido | Agrega `OPENROUTER_API_KEY` o `ANTHROPIC_API_KEY` a `~/gitbot-cloud.env`, reinicia el contenedor y usa un `model` `provider/model` válido |
| Error `524` en un turno largo | Heartbeat apagado o stream sin bytes | Deja `GITBOT_SSE_HEARTBEAT_MS` sin set (25 s) y verifica que el tunnel apunte a `http://127.0.0.1:3000` |
| `https://gamagitos.gamatory.com` no carga | `cloudflared` caído o DNS sin crear | `sudo systemctl status cloudflared`, revisa el Public hostname del tunnel |
