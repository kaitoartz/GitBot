# UX Spec: GitBot Cloud (GIT-216)

## 1. Sign In (GitHub OAuth)
- **Pantalla:** Centrada, minimalista, estilo GitBot (Mascot animado + "GitBot Cloud").
- **Flujo:**
  - Botón: "Sign in with GitHub" (primario, estándar).
  - Estados: 
    - `Cargando`: Spinner en botón, inhabilitar.
    - `Error/Acceso denegado`: Toast o tarjeta de error con "Contact your administrator" (estilo limpio, no técnico).
  - **Accesibilidad:** Foco visible en botón, `aria-label` descriptivo.
- **Microcopy:** "Welcome back, developer.", "Log in to access your cloud workspace."

## 2. Selector de Repositorios
- **Ubicación:** Landing inicial post-login (antes de `app-shell`).
- **Funcionalidad:**
  - Búsqueda (input `search` con icono), filtro por organizaciones.
  - Lista: Nombre, privacidad, botón "Open" o "Sync".
  - Estados:
    - `Vacio`: "No repositories found under your GitHub account."
    - `Carga`: Lista esqueletal (shimmer).
    - `Pulling`: Badge "Cloning..." con spinner.
- **Accesibilidad:** `aria-live` para cambios en lista, navegación con flechas.

## 3. Configuración BYOK & Modelos
- **Ubicación:** `TopBar` (icono settings) + `BotForm` (Advanced).
- **BYOK (Write-only):**
  - Input `password` (enmascarado).
  - Comportamiento: Nunca re-exponer valor (leer del server = `********`).
  - Acción: "Update Key" (sustituye siempre, no permite ver).
- **Asignación de Modelos:**
  - `Global Default`: Select en Settings (SettingsModal).
  - `Bot Override`: Select en BotForm (Advanced), lee `models.local.json`.
- **Microcopy:** "Your API keys are encrypted at rest and never shared.", "Override model settings for this bot only."

## 4. Inserción UI (Puntos clave)
- **`ui/app/components/top-bar.tsx`:** 
  - Añadir botón "Cloud Sync" (solo si es GitBot Cloud) junto al usuario.
  - Usar icono `IconCloud` (Tabler).
- **`ui/app/components/app-shell.tsx`:**
  - Inyectar lógica de repo activo/selector en la parte superior (header del sidebar).
  - Mantener coherencia visual con `bots` list (mismo ancho/padding).

## Accesibilidad (Minimal)
- Foco: `ring-2` (Tailwind) en botones y inputs.
- Labels: `aria-label` para todos los iconos de acción (sin texto).
- Teclado: Navegación lógica (`Tab` -> `Search` -> `List` -> `Save`).
