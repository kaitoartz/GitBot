"use client";

import { useState, useCallback, useEffect } from "react";
import {
  IconSun,
  IconMoon,
  IconDeviceDesktop,
  IconAlertTriangle,
  IconCircleCheck,
  IconSearch,
  IconX,
  IconPlus,
  IconTrash,
  IconInfoCircle,
  IconBell,
  IconSettings,
  IconLayout,
  IconCode,
  IconPalette,
  IconShieldCheck,
  IconArrowLeft,
  IconChevronRight,
  IconCircle,
  IconGridDots,
} from "@tabler/icons-react";

type Theme = "light" | "dark" | "system";

function resolveTheme(stored: Theme | null): Theme {
  if (stored === "light" || stored === "dark") return stored;
  if (typeof window !== "undefined") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

export default function DesignSystemShowcase() {
  const [theme, setTheme] = useState<Theme>("system");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");

  const applyTheme = useCallback((next: Theme) => {
    setTheme(next);
    const root = document.documentElement;
    if (next === "system") {
      const os = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      root.dataset.theme = os;
      setResolvedTheme(os);
    } else {
      root.dataset.theme = next;
      setResolvedTheme(next);
    }
    try {
      localStorage.setItem("gitbot-theme", next);
    } catch {}
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem("gitbot-theme") as Theme | null;
    const initial = stored === "light" || stored === "dark" ? stored : "system";
    setTheme(initial);
    applyTheme(initial);
  }, [applyTheme]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => {
      if (theme === "system") {
        const os = mq.matches ? "dark" : "light";
        document.documentElement.dataset.theme = os;
        setResolvedTheme(os);
      }
    };
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [theme]);

  const themeLabel = theme === "system" ? "System" : theme === "light" ? "Light" : "Dark";
  const themeIcon = theme === "system" ? <IconDeviceDesktop size={16} stroke={1.8} /> : theme === "light" ? <IconSun size={16} stroke={1.8} /> : <IconMoon size={16} stroke={1.8} />;

  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <div className="ds-page-head-left">
          <a
            href="/"
            className="gb-settings-pill-btn"
            style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6, marginRight: 8 }}
          >
            <IconArrowLeft size={15} stroke={1.8} />
            Volver
          </a>
          <IconCode size={20} stroke={1.8} className="ds-page-icon" />
          <div>
            <h1 className="ds-page-title">Design System</h1>
            <p className="ds-page-sub">Gamagitos · UI primitives, tokens y estados · Fuente de verdad: <span className="ds-source">gb-settings-shell</span></p>
          </div>
        </div>
        <div className="ds-theme-bar">
          <span className="ds-theme-label">Tema</span>
          <div className="ds-segmented">
            <button
              type="button"
              className={theme === "system" ? "ds-btn-seg is-active" : "ds-btn-seg"}
              onClick={() => applyTheme("system")}
              title="System"
            >
              {themeIcon}
            </button>
            <button
              type="button"
              className={theme === "light" ? "ds-btn-seg is-active" : "ds-btn-seg"}
              onClick={() => applyTheme("light")}
              title="Light"
            >
              <IconSun size={16} stroke={1.8} />
            </button>
            <button
              type="button"
              className={theme === "dark" ? "ds-btn-seg is-active" : "ds-btn-seg"}
              onClick={() => applyTheme("dark")}
              title="Dark"
            >
              <IconMoon size={16} stroke={1.8} />
            </button>
          </div>
          <span className="ds-theme-active">{resolvedTheme === "dark" ? "Oscuro" : "Claro"}</span>
        </div>
      </header>

      <main className="ds-page-body">
        <section className="ds-section">
          <div className="ds-section-head">
            <h2 className="ds-section-title">Botones</h2>
            <p className="ds-section-desc">Primitivos con estados hover / active / disabled y focus-visible.</p>
          </div>
          <div className="ds-grid">
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Primary</h3>
                <div className="ds-btn-group">
                  <button className="ds-btn-primary">Guardar</button>
                  <button className="ds-btn-primary is-active">Activo</button>
                  <button className="ds-btn-primary" disabled>Deshabilitado</button>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Secondary</h3>
                <div className="ds-btn-group">
                  <button className="ds-btn-secondary">Cancelar</button>
                  <button className="ds-btn-secondary is-active">Activo</button>
                  <button className="ds-btn-secondary" disabled>Deshabilitado</button>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Ghost</h3>
                <div className="ds-btn-group">
                  <button className="ds-btn-ghost">Más acciones</button>
                  <button className="ds-btn-ghost is-active">Activo</button>
                  <button className="ds-btn-ghost" disabled>Deshabilitado</button>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Danger</h3>
                <div className="ds-btn-group">
                  <button className="ds-btn-danger">Eliminar</button>
                  <button className="ds-btn-danger is-active">Activo</button>
                  <button className="ds-btn-danger" disabled>Deshabilitado</button>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Icon</h3>
                <div className="ds-btn-group">
                  <button className="ds-btn-icon"><IconPlus size={14} stroke={1.8} /></button>
                  <button className="ds-btn-icon is-active"><IconDeviceDesktop size={14} stroke={1.8} /></button>
                  <button className="ds-btn-icon" disabled><IconX size={14} stroke={1.8} /></button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="ds-section">
          <div className="ds-section-head">
            <h2 className="ds-section-title">Inputs y controles</h2>
            <p className="ds-section-desc">Text, search, select, checkbox, radio, toggle, textarea y segmented.</p>
          </div>
          <div className="ds-grid">
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Text input</h3>
                <input type="text" className="ds-input" placeholder="Escribir algo..." />
                <input type="text" className="ds-input" placeholder="Deshabilitado" disabled />
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Search</h3>
                <div className="ds-search">
                  <IconSearch size={14} stroke={1.8} />
                  <input type="search" className="ds-input" placeholder="Buscar..." />
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Select</h3>
                <select className="ds-select">
                  <option>Seleccionar</option>
                  <option>Opción 1</option>
                  <option>Opción 2</option>
                </select>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Textarea</h3>
                <textarea className="ds-textarea" placeholder="Texto más largo..."></textarea>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Checkbox</h3>
                <label className="ds-checkbox">
                  <input type="checkbox" /> Aceptar términos
                </label>
                <br />
                <label className="ds-checkbox">
                  <input type="checkbox" checked /> Activo
                </label>
                <br />
                <label className="ds-checkbox">
                  <input type="checkbox" disabled /> Deshabilitado
                </label>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Radio</h3>
                <label className="ds-radio">
                  <input type="radio" name="ds-radio" /> Opción A
                </label>
                <br />
                <label className="ds-radio">
                  <input type="radio" name="ds-radio" checked /> Opción B
                </label>
                <br />
                <label className="ds-radio">
                  <input type="radio" name="ds-radio" disabled /> Opción C
                </label>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Toggle</h3>
                <button type="button" className="ds-switch" aria-checked="false">
                  <span className="ds-switch-thumb" />
                </button>
                <button type="button" className="ds-switch is-on" aria-checked="true">
                  <span className="ds-switch-thumb" />
                </button>
                <button type="button" className="ds-switch" disabled aria-checked="false">
                  <span className="ds-switch-thumb" />
                </button>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Segmented</h3>
                <div className="ds-segmented">
                  <button type="button" className="ds-btn-seg is-active">Todos</button>
                  <button type="button" className="ds-btn-seg">Activos</button>
                  <button type="button" className="ds-btn-seg">Archivados</button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="ds-section">
          <div className="ds-section-head">
            <h2 className="ds-section-title">Feedback y overlays</h2>
            <p className="ds-section-desc">Alertas, toasts, tooltips, modals, drawers y confirmaciones.</p>
          </div>
          <div className="ds-grid">
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Alert (danger)</h3>
                <div className="ds-alert ds-alert-danger">
                  <IconAlertTriangle size={14} stroke={1.9} className="ds-alert-icon" />
                  <span className="ds-alert-text">Operación no permitida en este bot.</span>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Alert (ok)</h3>
                <div className="ds-alert ds-alert-ok">
                  <IconCircleCheck size={14} stroke={2} className="ds-alert-icon" />
                  <span className="ds-alert-text">Cambios guardados correctamente.</span>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Alert (warn)</h3>
                <div className="ds-alert ds-alert-warn">
                  <IconAlertTriangle size={14} stroke={1.9} className="ds-alert-icon" />
                  <span className="ds-alert-text">Revisa la configuración antes de continuar.</span>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Alert (info)</h3>
                <div className="ds-alert ds-alert-info">
                  <IconInfoCircle size={14} stroke={1.9} className="ds-alert-icon" />
                  <span className="ds-alert-text">Nueva versión disponible: v2.1.0.</span>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Toast</h3>
                <button type="button" className="ds-btn-primary" onClick={() => {}}>Mostrar toast</button>
                <div className="ds-toast">
                  <IconBell size={14} stroke={1.8} className="ds-toast-icon" />
                  <span className="ds-toast-text">Tu mensaje se envió correctamente.</span>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Tooltip</h3>
                <button type="button" className="ds-btn-ghost" data-tip="Abrir configuración">
                  <IconSettings size={14} stroke={1.8} />
                </button>
                <p className="ds-note">Hover sobre el ícono para ver el tooltip.</p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Modal</h3>
                <button type="button" className="ds-btn-primary" onClick={() => {}}>Abrir modal</button>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Confirmation</h3>
                <button type="button" className="ds-btn-danger" onClick={() => {}}>Eliminar elemento</button>
              </div>
            </div>
          </div>
        </section>

        <section className="ds-section">
          <div className="ds-section-head">
            <h2 className="ds-section-title">Navegación y data display</h2>
            <p className="ds-section-desc">Cards, badges, status pills, avatars y progress.</p>
          </div>
          <div className="ds-grid">
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Card</h3>
                <div className="ds-card-preview">
                  <div className="ds-card-preview-head">
                    <span className="ds-badge ds-badge-brand">Nuevo</span>
                  </div>
                  <div className="ds-card-preview-body">
                    <h4 className="ds-card-preview-title">Título de la card</h4>
                    <p className="ds-card-preview-desc">Descripción breve de la tarjeta con contenido de ejemplo.</p>
                  </div>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Badges</h3>
                <div className="ds-badge-group">
                  <span className="ds-badge ds-badge-brand">Brand</span>
                  <span className="ds-badge ds-badge-ok">OK</span>
                  <span className="ds-badge ds-badge-warn">Warn</span>
                  <span className="ds-badge ds-badge-danger">Danger</span>
                  <span className="ds-badge ds-badge-info">Info</span>
                  <span className="ds-badge ds-badge-ghost">Ghost</span>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Status pills</h3>
                <div className="ds-pill-group">
                  <span className="ds-pill ds-pill-online"><span className="ds-pill-dot" /> Online</span>
                  <span className="ds-pill ds-pill-away"><span className="ds-pill-dot" /> Ausente</span>
                  <span className="ds-pill ds-pill-offline"><span className="ds-pill-dot" /> Desconectado</span>
                  <span className="ds-pill ds-pill-working"><span className="ds-pill-dot" style={{ background: "var(--brand-leaf)" }} /> Working</span>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Avatars</h3>
                <div className="ds-avatar-group">
                  <div className="ds-avatar ds-avatar-sm" style={{ background: "var(--brand-sun)" }}>A</div>
                  <div className="ds-avatar" style={{ background: "var(--brand-candy)" }}>B</div>
                  <div className="ds-avatar ds-avatar-lg" style={{ background: "var(--brand-ember)" }}>C</div>
                  <div className="ds-avatar ds-avatar-xl" style={{ background: "var(--brand-leaf)" }}>D</div>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Progress</h3>
                <div className="ds-progress-row">
                  <span className="ds-progress-label">Carga</span>
                  <div className="ds-progress">
                    <div className="ds-progress-bar" style={{ width: "65%" }} />
                  </div>
                  <span className="ds-progress-value">65%</span>
                </div>
                <div className="ds-progress-row">
                  <span className="ds-progress-label">Sincronizando</span>
                  <div className="ds-progress ds-progress-indeterminate">
                    <div className="ds-progress-bar" style={{ width: "100%" }} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="ds-section">
          <div className="ds-section-head">
            <h2 className="ds-section-title">Tokens y variables</h2>
            <p className="ds-section-desc">Todos los tokens semánticos disponibles en globals.css.</p>
          </div>
          <div className="ds-card">
            <div className="ds-card-body">
              <div className="ds-token-table">
                <div className="ds-token-row">
                  <span className="ds-token-name">--brand-sun</span>
                  <span className="ds-token-swatch" style={{ background: "#fece00" }} />
                  <span className="ds-token-value">#FECE00</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--brand-candy</span>
                  <span className="ds-token-swatch" style={{ background: "#fea1cd" }} />
                  <span className="ds-token-value">#FEA1CD</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--brand-ember</span>
                  <span className="ds-token-swatch" style={{ background: "#ff7300" }} />
                  <span className="ds-token-value">#FF7300</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--brand-leaf</span>
                  <span className="ds-token-swatch" style={{ background: "#31cc66" }} />
                  <span className="ds-token-value">#31CC66</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--brand-sky</span>
                  <span className="ds-token-swatch" style={{ background: "#00a3fe" }} />
                  <span className="ds-token-value">#00A3FE</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--brand-honey</span>
                  <span className="ds-token-swatch" style={{ background: "#fea501" }} />
                  <span className="ds-token-value">#FEA501</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--accent</span>
                  <span className="ds-token-swatch" style={{ background: "var(--accent)" }} />
                  <span className="ds-token-value">Semántico</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--danger</span>
                  <span className="ds-token-swatch" style={{ background: "var(--danger)" }} />
                  <span className="ds-token-value">Semántico</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--ok</span>
                  <span className="ds-token-swatch" style={{ background: "var(--ok)" }} />
                  <span className="ds-token-value">Semántico</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--border</span>
                  <span className="ds-token-swatch" style={{ background: "var(--border)" }} />
                  <span className="ds-token-value">Semántico</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--surface</span>
                  <span className="ds-token-swatch" style={{ background: "var(--surface)" }} />
                  <span className="ds-token-value">Semántico</span>
                </div>
                <div className="ds-token-row">
                  <span className="ds-token-name">--surface-2</span>
                  <span className="ds-token-swatch" style={{ background: "var(--surface-2)" }} />
                  <span className="ds-token-value">Semántico</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="ds-section">
          <div className="ds-section-header">
            <h2 className="ds-section-title">Chat &amp; Agent Steps</h2>
            <p className="ds-section-desc">
              Patrón oficial de mensajes de usuario (pill a la derecha), tarjeta de checklist de pasos del agente y línea de ejecución en vivo.
            </p>
          </div>
          <div
            style={{
              background: "var(--bg)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-lg)",
              padding: "20px",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <span
                style={{
                  background: "var(--surface-2)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                  borderRadius: "999px",
                  padding: "8px 16px",
                  fontSize: "14px",
                  fontWeight: 500,
                }}
              >
                Dale
              </span>
            </div>
            <div
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-md)",
                padding: "14px 16px",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "14px", color: "var(--text)" }}>
                <IconGridDots size={15} stroke={1.8} style={{ color: "var(--muted)", flexShrink: 0 }} />
                <span>Revisar tokens actuales y página /design-system</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "14px", color: "var(--text-2)" }}>
                <IconCircle size={15} stroke={1.6} style={{ color: "var(--faint)", flexShrink: 0 }} />
                <span>Ajustar tokens carbón profundo y radios 14-16px en globals.css</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "14px", color: "var(--text-2)" }}>
                <IconCircle size={15} stroke={1.6} style={{ color: "var(--faint)", flexShrink: 0 }} />
                <span>Blindar contrato de agentes en ui/BRANDING.md y verificar build</span>
              </div>
            </div>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "13px",
                color: "var(--muted)",
                paddingLeft: "4px",
              }}
            >
              <span>Running inspect dark/light surface and radius tokens in globals.css</span>
              <span style={{ color: "var(--faint)", fontVariantNumeric: "tabular-nums" }}>14s</span>
              <IconChevronRight size={14} stroke={1.8} style={{ color: "var(--faint)" }} />
            </div>
          </div>
        </section>

        <section className="ds-section">
          <div className="ds-section-header">
            <h2 className="ds-section-title">Contrato para Agentes (Estándar Polaris / Atlassian)</h2>
            <p className="ds-section-desc">
              Reglas inequívocas que todo humano o agente IA debe cumplir al crear o modificar vistas en Gamagitos.
            </p>
          </div>
          <div className="gb-settings-card">
            <div className="gb-settings-row">
              <div className="gb-settings-row-meta">
                <span className="gb-settings-row-label">1. Anatomía y Propósito (The Why)</span>
                <span className="gb-settings-row-desc">
                  Define cuándo usar y cuándo NO usar cada componente (ej. Banner para avisos globales; InlineError para validación de campo). Especifica partes obligatorias (todo modal requiere título + botón de cierre explícito).
                </span>
              </div>
            </div>
            <div className="gb-settings-row">
              <div className="gb-settings-row-meta">
                <span className="gb-settings-row-label">2. Reglas Do / Don&apos;t binarias</span>
                <span className="gb-settings-row-desc">
                  Do: verbos en infinitivo/imperativo en botones primarios (&quot;Guardar cambios&quot;). Don&apos;t: nunca más de un botón primario por vista o modal; nunca hardcodear hex fuera de tokens.
                </span>
              </div>
            </div>
            <div className="gb-settings-row">
              <div className="gb-settings-row-meta">
                <span className="gb-settings-row-label">3. Manejo de Estados (Edge Cases)</span>
                <span className="gb-settings-row-desc">
                  Documenta siempre Loading (skeleton vs spinner y bloqueo de clics), Empty (texto claro + CTA), Error (tono accionable sin perder lo escrito) y Overflow (truncado con ellipsis + tooltip o wrap).
                </span>
              </div>
            </div>
            <div className="gb-settings-row">
              <div className="gb-settings-row-meta">
                <span className="gb-settings-row-label">4. Accesibilidad (A11y técnico)</span>
                <span className="gb-settings-row-desc">
                  Teclado completo (Tab, Enter, Escape, flechas), roles/aria-label por defecto y gestión de foco (al cerrar modal/drawer, devolver foco al trigger).
                </span>
              </div>
            </div>
            <div className="gb-settings-row">
              <div className="gb-settings-row-meta">
                <span className="gb-settings-row-label">5. Guías de Contenido (Microcopy)</span>
                <span className="gb-settings-row-desc">
                  Sentence case consistente, límites cortos en labels/badges, títulos de alertas sin punto final y terminología unificada en ES/EN.
                </span>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}


