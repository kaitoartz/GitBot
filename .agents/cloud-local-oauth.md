# Cloud Mode local — OAuth y smoke (FUENTE DE VERDAD)

Los agentes NO deben preguntar cómo levantar Cloud Mode local ni inventar credenciales. Todo lo necesario está acá. Los valores reales los inyecta el usuario; los agentes nunca los leen ni los piden en chat.

## Estado
- OAuth local **ya existe y está configurado** por el usuario (GitHub OAuth App con callback `http://127.0.0.1:3003/auth/github/callback`). No preguntar si está configurado.
- Las 4 env vars reales las tiene el usuario. Un agente NUNCA las pide, NUNCA las lee de archivos, NUNCA las pega en un diff/log/chat.
- Las sesiones viven en un `Map` en memoria (`src/cloud-auth.ts:75`), creadas en el callback OAuth (`:422`). No se pueden inyectar a mano: para smoke autenticado hay que completar OAuth real en un browser.

## Levantar Cloud Mode local (el usuario lo corre)
```powershell
$env:GITBOT_CLOUD_MODE="1"
$env:GITBOT_DATA_DIR="$env:TEMP\gitbot-cloud-qa"
$env:GITHUB_CLIENT_ID="<real>"
$env:GITHUB_CLIENT_SECRET="<real>"
$env:GITBOT_AUTH_SECRET="<real>"
$env:GITBOT_ALLOWED_USERS="kaitoartz"
npx tsx src/index.ts start --port 3003
```
Usar `tsx src/index.ts` (fuente), NO `node dist/index.js` (build viejo). `--port 3003` para no chocar con el `:3000` que corre a los bots.

## Smoke autenticado (sin VM de Azure)
1. Verificar `GET /health` → `{"status":"ok"}` y `GET /auth/me` → `{"cloudMode":true,...}`.
2. En el browser del usuario: abrir `http://127.0.0.1:3003`, clic **Sign in with GitHub** (botón en `ui/app/components/cloud-entry.tsx`), autorizar.
3. Con la cookie de sesión del browser logueado verificar:
   - `GET /auth/me` → `{"cloudMode":true,"authenticated":true,"user":{...}}`
   - `GET /providers` → `200` con `{providers:[{id:"openrouter",...},{id:"opencode",...}]}`
   - `GET /cloud/keys` → `200` con `{providers:[...ids]}` (nunca la key)
   - `POST /cloud/keys` con `{keys:{openrouter:"sk-..."}}` → respuesta write-only sin el secreto
4. Correr `node --test scripts/cloud-byok-adapters.test.mjs` (mocks del contrato write-only).

## Notas
- `GITBOT_AUTH_SECRET` y `MASTER_KEY` son **distintos**: el primero firma la cookie, el segundo cifra `keys.enc` (BYOK, `src/user-keys.ts:22`). Generar cada uno con `openssl rand -hex 32`.
- `curl` en PowerShell es alias de `Invoke-WebRequest`: usar `curl.exe`.
- Producción corre en imagen GHCR (`ghcr.io/kaitoartz/gamagitos-cloud:latest`) detrás de `https://gamagitos.gamatory.com`. VM de Azure `gamagitos-vm`, RG `gamagitos-rg`, subscription `5d593381-...`. La tool de Azure pide *elicitation* para escribir (start/deallocate): el usuario la opera por portal/CLI.
