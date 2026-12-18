# Procedimiento de Smoke Autenticado — E2E BYOK en Cloud (GIT-235)

> **Estado actual del entorno:** La VM de Azure se encuentra apagada para ahorrar créditos. El smoke test real contra producción queda **BLOQUEADO** hasta que el usuario la encienda.

## 1. Prerrequisitos de Infraestructura
1. VM de Azure encendida y corriendo con `gitbot` en modo cloud (`GITBOT_CLOUD_MODE=1`).
2. Túnel Cloudflare (`cloudflared`) activo apuntando a `gitbot.gamatory.com`.
3. Variables de entorno obligatorias configuradas en el servidor:
   - `MASTER_KEY` (clave simétrica para cifrado AES-256-GCM de keys BYOK)
   - `GITBOT_AUTH_SECRET` (firma de cookies HMAC)
   - `GITBOT_ALLOWED_USERS` (allowlist de logins GitHub)
   - `GITHUB_CLIENT_ID` y `GITHUB_CLIENT_SECRET` (GitHub OAuth App)

## 2. Pasos del Procedimiento de Smoke
1. **Login GitHub OAuth:**
   - Navegar a `https://gitbot.gamatory.com`.
   - Hacer clic en "Sign in with GitHub".
   - Completar la autorización en GitHub y verificar la redirección exitosa al workspace con cookie `HttpOnly` `gitbot_auth`.
2. **Configuración de Proveedor (BYOK):**
   - Abrir el panel de Settings / Modelos / Proveedores.
   - Introducir una API key falsa o de prueba (ej. `sk-ant-test-...`) en el campo del proveedor (Anthropic / OpenAI).
   - Enviar la petición de guardado (`POST /cloud/keys`).
   - **Verificación de red:** Comprobar mediante las Developer Tools del navegador que el cuerpo de la petición envía la key pero la respuesta del servidor devuelve **únicamente metadatos sin revelar el secreto** (contrato write-only).
3. **Listado de Proveedores:**
   - Ejecutar `GET /cloud/keys` (o verificar que la UI refresca el estado) y confirmar que la respuesta retorna únicamente los IDs de proveedores configurados (`[{ id: "anthropic", configured: true }]`), sin rastro de la clave.
4. **Verificación de Turno de Bot:**
   - Seleccionar un bot y enviar un prompt breve en el chat.
   - Comprobar que el backend enruta la ejecución utilizando el cliente configurado con la llave cifrada del usuario almacenada en `/data/users/<gh_id>/keys.enc`.

## 3. Pruebas Automatizadas con Mocks
- Ejecutar el test de adaptadores validando la seguridad del contrato:
  ```bash
  node --test scripts/cloud-byok-adapters.test.mjs
  ```
