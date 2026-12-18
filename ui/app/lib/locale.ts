"use client";

import { useEffect, useState } from "react";

export type Locale = "es" | "en";

const LOCALE_KEY = "gitbot-locale";

const es = {
  "settings.title": "Ajustes",
  "settings.search": "Buscar ajustes",
  "settings.close": "Cerrar ajustes",
  "settings.heading": "Ajustes",
  "nav.general": "General",
  "nav.appearance": "Apariencia",
  "nav.shortcuts": "Atajos",
  "nav.notifications": "Notificaciones",
  "nav.models": "Modelos",
  "nav.providers": "Proveedores",
  "general.title": "General",
  "general.desc": "Diseño del workspace y valores por defecto del agente.",
  "general.workspace": "Workspace",
  "general.layout": "Diseño adaptable",
  "general.layoutDesc": "Las barras laterales y el chat se adaptan automáticamente a móvil, tablet y escritorio.",
  "general.automatic": "Automático",
  "general.language": "Idioma",
  "general.languageDesc": "Elige el idioma de la interfaz.",
  "language.es": "Español",
  "language.en": "English",
  "appearance.title": "Apariencia",
  "appearance.desc": "Configura el tema visual y las preferencias de pantalla.",
  "appearance.chat": "Chat",
  "appearance.steps": "Pasos de conversación",
  "appearance.stepsDesc": "Elige cuánto detalle se muestra durante la conversación.",
  "appearance.default": "Por defecto",
  "appearance.verbose": "Detallado",
  "appearance.section": "Apariencia",
  "appearance.theme": "Tema",
  "appearance.contrast": "Contraste",
  "appearance.strong": "Fuerte",
  "appearance.font": "Fuente",
  "appearance.fontSize": "Tamaño de fuente",
  "appearance.darkTheme": "Tema oscuro",
  "appearance.preset": "Preajuste",
  "appearance.defaultDark": "Oscuro por defecto",
  "appearance.background": "Fondo",
  "appearance.foreground": "Texto",
  "appearance.accent": "Acento",
  "appearance.reset": "Restablecer colores",
  "notifications.title": "Notificaciones",
  "notifications.desc": "Sonidos de interfaz y alertas de escritorio.",
  "notifications.section": "Sonido y alertas",
  "notifications.sound": "Efectos de sonido",
  "notifications.soundDesc": "Reproduce avisos sutiles cuando termina un turno o pide aprobación.",
  "notifications.test": "Probar sonido",
  "notifications.testDesc": "Escucha el aviso del paquete uisfx.",
  "notifications.play": "Reproducir",
  "shortcuts.title": "Atajos",
  "shortcuts.desc": "Atajos de teclado activos en Gamagitos.",
  "models.title": "Modelos",
  "models.desc": "Iconos locales de proveedores y grupos de enrutamiento activos.",
  "models.icons": "Iconos de proveedores",
  "models.iconsDesc": "En caché local en /providers/ para renderizado instantáneo.",
  "models.cached": "16 en caché",
  "providers.title": "Proveedores",
  "providers.desc": "Conecta tus proveedores para usar tus propias claves en este workspace.",
  "providers.connect": "Conecta tus proveedores",
  "providers.hint": "Tus claves se cifran y nunca vuelven a mostrarse.",
  "providers.reload": "Recargar proveedores",
  "providers.loading": "Cargando proveedores…",
  "providers.empty": "No hay proveedores disponibles.",
  "providers.apiKey": "API key",
  "providers.save": "Guardar",
  "providers.saving": "Guardando…",
  "providers.connected": "Conectado",
  "providers.connectedTitle": "Proveedores conectados",
  "providers.delete": "Eliminar todas",
  "providers.deleting": "Eliminando…",
  "providers.custom": "Custom / OpenAI-compatible",
  "providers.customDesc": "Ollama, LM Studio, vLLM o un proxy propio",
  "providers.customId": "Provider ID",
  "providers.customBase": "Base URL (opcional)",
  "providers.customKey": "API key",
  "providers.placeholder": "Pega tu API key",
  "providers.replace": "Ingresa una nueva clave para reemplazarla",
  "providers.saved": "Clave guardada para",
  "providers.deleted": "Claves de proveedores eliminadas.",
  "providers.invalidId": "El ID debe empezar por letra o número y usar solo letras, números, . _ -",
  "providers.errorSave": "No se pudo guardar la clave",
  "providers.errorDelete": "No se pudieron eliminar las claves",
  "providers.errorLoad": "No se pudieron cargar los proveedores",
  "providers.errorLoadConnected": "No se pudieron cargar los proveedores conectados",
  "shell.bots": "Tus bots",
  "shell.threads": "Hilos",
  "shell.searchThreads": "Buscar hilos",
  "shell.newThread": "Nuevo hilo",
  "shell.settings": "Ajustes",
  "shell.openSettings": "Abrir ajustes",
  "shell.changeRepo": "Cambiar repo",
  "shell.logout": "Salir",
  "shell.goWorkspace": "Ir al workspace",
  "shell.marketplace": "Marketplace",
  "shell.bot": "Bot",
  "shell.thread": "Hilo",
  "shell.search": "Buscar",
  "shell.noMatch": "Sin coincidencias.",
  "shell.availableAfterSetup": "Disponible tras la configuración",
  "shell.newConversation": "Nueva conversación",
} as const;

export type MessageKey = keyof typeof es;

const en: Record<MessageKey, string> = {
  "settings.title": "Settings",
  "settings.search": "Search settings",
  "settings.close": "Close settings",
  "settings.heading": "Settings",
  "nav.general": "General",
  "nav.appearance": "Appearance",
  "nav.shortcuts": "Shortcuts",
  "nav.notifications": "Notifications",
  "nav.models": "Models",
  "nav.providers": "Providers",
  "general.title": "General",
  "general.desc": "Core workspace layout and agent defaults.",
  "general.workspace": "Workspace",
  "general.layout": "Responsive layout",
  "general.layoutDesc": "Sidebars and chat adapt automatically to mobile, tablet and desktop.",
  "general.automatic": "Automatic",
  "general.language": "Language",
  "general.languageDesc": "Choose the interface language.",
  "language.es": "Español",
  "language.en": "English",
  "appearance.title": "Appearance",
  "appearance.desc": "Configure the agent's visual theme and display preferences.",
  "appearance.chat": "Chat",
  "appearance.steps": "Conversation steps",
  "appearance.stepsDesc": "Choose how much detail is shown during a conversation.",
  "appearance.default": "Default",
  "appearance.verbose": "Verbose",
  "appearance.section": "Appearance",
  "appearance.theme": "Theme",
  "appearance.contrast": "Contrast",
  "appearance.strong": "Strong",
  "appearance.font": "Font",
  "appearance.fontSize": "Font size",
  "appearance.darkTheme": "Dark Theme",
  "appearance.preset": "Preset",
  "appearance.defaultDark": "Default Dark",
  "appearance.background": "Background",
  "appearance.foreground": "Foreground",
  "appearance.accent": "Accent",
  "appearance.reset": "Reset theme colors",
  "notifications.title": "Notifications",
  "notifications.desc": "Audio feedback powered by uisfx and desktop alerts.",
  "notifications.section": "Sound & Alerts",
  "notifications.sound": "Sound effects",
  "notifications.soundDesc": "Play subtle audio cues when a turn finishes or needs approval.",
  "notifications.test": "Test sound",
  "notifications.testDesc": "Preview the uisfx minimal pack cue.",
  "notifications.play": "Play",
  "shortcuts.title": "Shortcuts",
  "shortcuts.desc": "Keyboard shortcuts active across Gamagitos.",
  "models.title": "Models",
  "models.desc": "Local provider icons and routing groups are active.",
  "models.icons": "Provider icons",
  "models.iconsDesc": "Cached locally in /providers/ for instant offline rendering.",
  "models.cached": "16 cached",
  "providers.title": "Providers",
  "providers.desc": "Connect your providers to use your own keys in this workspace.",
  "providers.connect": "Connect your providers",
  "providers.hint": "Your keys are encrypted and never shown again.",
  "providers.reload": "Reload providers",
  "providers.loading": "Loading providers…",
  "providers.empty": "No providers available.",
  "providers.apiKey": "API key",
  "providers.save": "Save",
  "providers.saving": "Saving…",
  "providers.connected": "Connected",
  "providers.connectedTitle": "Connected providers",
  "providers.delete": "Delete all",
  "providers.deleting": "Deleting…",
  "providers.custom": "Custom / OpenAI-compatible",
  "providers.customDesc": "Ollama, LM Studio, vLLM or your own proxy",
  "providers.customId": "Provider ID",
  "providers.customBase": "Base URL (optional)",
  "providers.customKey": "API key",
  "providers.placeholder": "Paste your API key",
  "providers.replace": "Enter a new key to replace it",
  "providers.saved": "Key saved for",
  "providers.deleted": "Provider keys deleted.",
  "providers.invalidId": "The ID must start with a letter or number and use only letters, numbers, . _ -",
  "providers.errorSave": "Could not save the key",
  "providers.errorDelete": "Could not delete the keys",
  "providers.errorLoad": "Could not load providers",
  "providers.errorLoadConnected": "Could not load connected providers",
  "shell.bots": "Your bots",
  "shell.threads": "Threads",
  "shell.searchThreads": "Search threads",
  "shell.newThread": "New thread",
  "shell.settings": "Settings",
  "shell.openSettings": "Open settings",
  "shell.changeRepo": "Change repo",
  "shell.logout": "Log out",
  "shell.goWorkspace": "Go to workspace",
  "shell.marketplace": "Marketplace",
  "shell.bot": "Bot",
  "shell.thread": "Thread",
  "shell.search": "Search",
  "shell.noMatch": "No match.",
  "shell.availableAfterSetup": "Available after setup",
  "shell.newConversation": "New conversation",
};

const MESSAGES: Record<Locale, Record<MessageKey, string>> = { es, en };

export function getLocale(): Locale {
  if (typeof window === "undefined") return "es";
  try {
    return localStorage.getItem(LOCALE_KEY) === "en" ? "en" : "es";
  } catch {
    return "es";
  }
}

export function setLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_KEY, locale);
  } catch {
    // private mode — keep the in-memory event working
  }
  window.dispatchEvent(new Event("gitbot-locale"));
}

export function useLocale(): Locale {
  const [locale, setLocaleState] = useState<Locale>("es");
  useEffect(() => {
    const sync = () => setLocaleState(getLocale());
    sync();
    window.addEventListener("gitbot-locale", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("gitbot-locale", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return locale;
}

export function t(locale: Locale, key: MessageKey): string {
  return MESSAGES[locale][key];
}
