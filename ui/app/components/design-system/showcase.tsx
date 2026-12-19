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

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Separator } from "@/components/ui/separator";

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
  const [isDialogOpen, setIsDialogOpen] = useState(false);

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
                <h3 className="ds-card-label">Button (default / primary)</h3>
                <div className="ds-btn-group">
                  <Button>Guardar cambios</Button>
                  <Button size="sm">Guardar</Button>
                  <Button disabled>Deshabilitado</Button>
                  <Button className="ds-btn-loading" disabled>
                    Cargando<span className="ds-loading-dots" />
                  </Button>
                </div>
                <p className="ds-pillar">
                  <strong>Anatomía:</strong> label + ícono opcional (data-[slot=icon]). <strong>No usar:</strong> más de un primario por vista/modal.
                </p>
                <p className="ds-pillar">
                  <strong>Do:</strong> verbo en infinitivo ("Guardar cambios"). <strong>Don't:</strong> hardcodear hex; usar variantes default/outline/ghost/destructive.
                </p>
                <p className="ds-pillar">
                  <strong>Edge:</strong> loading = disabled + spinner; disabled = opacity 0.5, no pointer-events. <strong>A11y:</strong> focus-visible ring, Enter/Space activan.
                </p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Button (outline / secondary)</h3>
                <div className="ds-btn-group">
                  <Button variant="outline">Cancelar</Button>
                  <Button variant="secondary" size="sm">Secundario</Button>
                  <Button variant="outline" disabled>Deshabilitado</Button>
                </div>
                <p className="ds-pillar">
                  <strong>Microcopy:</strong> sentence case, sin punto final.
                </p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Button (ghost)</h3>
                <div className="ds-btn-group">
                  <Button variant="ghost">Más acciones</Button>
                  <Button variant="ghost" disabled>Deshabilitado</Button>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Button (destructive)</h3>
                <div className="ds-btn-group">
                  <Button variant="destructive">Eliminar</Button>
                  <Button variant="destructive" disabled>Deshabilitado</Button>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Button (icon)</h3>
                <div className="ds-btn-group">
                  <Button variant="ghost" size="icon"><IconPlus size={14} stroke={1.8} /></Button>
                  <Button variant="ghost" size="icon-sm" disabled>
                    <IconDeviceDesktop size={14} stroke={1.8} />
                  </Button>
                </div>
                <p className="ds-pillar">
                  <strong>A11y:</strong> siempre darle aria-label si no hay texto visible.
                </p>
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
                <h3 className="ds-card-label">Input (text)</h3>
                <Input placeholder="Escribir algo..." />
                <Input placeholder="Deshabilitado" disabled />
                <p className="ds-pillar">
                  <strong>Anatomía:</strong> campo de texto con label asociado. <strong>No usar:</strong> sin label visible o aria-label.
                </p>
                <p className="ds-pillar">
                  <strong>Edge:</strong> disabled = no editable, opacity 0.5; error = borde destructivo (aria-invalid). <strong>A11y:</strong> focus-visible ring, teclado nativo.
                </p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Input (search)</h3>
                <div className="ds-search-wrapper">
                  <IconSearch size={14} stroke={1.8} className="ds-search-icon" />
                  <Input placeholder="Buscar..." className="ds-search-input" />
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Select</h3>
                <Select defaultValue="lucide">
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccionar" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lucide">Lucide React</SelectItem>
                    <SelectItem value="tabler">Tabler Icons</SelectItem>
                    <SelectItem value="disabled" disabled>Opción deshabilitada</SelectItem>
                  </SelectContent>
                </Select>
                <p className="ds-pillar">
                  <strong>No usar:</strong> <code>&lt;select&gt;</code> nativo; usar Select con SelectTrigger/SelectContent/SelectItem.
                </p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Switch (toggle)</h3>
                <div className="ds-switch-row">
                  <Switch defaultChecked />
                  <Switch defaultChecked={false} />
                  <Switch disabled />
                </div>
                <p className="ds-pillar">
                  <strong>Anatomía:</strong> raíz + pulgar (SwitchPrimitive.Root / Thumb). <strong>No usar:</strong> para acciones inmediatas; solo para estados encendido/apagado.
                </p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Badge</h3>
                <div className="ds-badge-group">
                  <Badge>Predeterminado</Badge>
                  <Badge variant="secondary">Secundario</Badge>
                  <Badge variant="destructive">Destructivo</Badge>
                  <Badge variant="outline">Outline</Badge>
                  <Badge variant="ghost">Ghost</Badge>
                </div>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Tabs</h3>
                <Tabs defaultValue="account">
                  <TabsList>
                    <TabsTrigger value="account">Cuenta</TabsTrigger>
                    <TabsTrigger value="password">Contraseña</TabsTrigger>
                    <TabsTrigger value="notifications" disabled>Notificaciones</TabsTrigger>
                  </TabsList>
                  <TabsContent value="account">Ajustes de cuenta.</TabsContent>
                  <TabsContent value="password">Ajustes de contraseña.</TabsContent>
                </Tabs>
                <p className="ds-pillar">
                  <strong>A11y:</strong> flechas左右 para navegar, Enter para activar, rol tablist por defecto.
                </p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Separator</h3>
                <Separator />
                <p className="ds-text-muted">Separador visual entre secciones.</p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Nota: Checkbox / Radio / Textarea</h3>
                <p className="ds-text-muted">
                  No existen como primitives en <code>ui/components/ui/</code> (solo los 10 listados en P6). Usar <code>Input</code> en lugar de textarea nativo y <code>Switch</code> en lugar de checkbox de binario cuando calce.
                </p>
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
                <h3 className="ds-card-label">Dialog (modal)</h3>
                <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                  <DialogTrigger>
                    <Button>Abrir modal</Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Confirmar acción</DialogTitle>
                      <DialogDescription>¿Estás seguro de continuar?</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                      <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                        Cancelar
                      </Button>
                      <Button onClick={() => setIsDialogOpen(false)}>Aceptar</Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
                <p className="ds-pillar">
                  <strong>Anatomía:</strong> Root + Trigger + Content + Title + Description + Close. <strong>No usar:</strong> más de un modal abierto a la vez.
                </p>
                <p className="ds-pillar">
                  <strong>Edge:</strong> Escape cierra; foco vuelve al trigger al cerrar. <strong>A11y:</strong> rol dialog, restore de foco, teclado (Tab/Enter/Esc).
                </p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Tooltip</h3>
                <TooltipProvider delay={200}>
                  <Tooltip>
                  <TooltipTrigger>
                    <Button variant="ghost" size="icon-sm">
                      <IconSettings size={14} stroke={1.8} />
                    </Button>
                  </TooltipTrigger>
                    <TooltipContent>Abrir configuración</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
                <p className="ds-pillar">
                  <strong>Anatomía:</strong> Provider + Trigger + Content (+ Arrow). <strong>No usar:</strong> tooltip con información crítica (usar label visible).
                </p>
                <p className="ds-pillar">
                  <strong>Edge:</strong> delay 200ms para evitar activación accidental; reposiciona en borders. <strong>A11y:</strong> aria-describedby en el trigger.
                </p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Nota: Alert / Toast</h3>
                <p className="ds-text-muted">
                  Alert y Toast no son primitives de <code>ui/components/ui/</code> (solo los 10 de P6). Reutilizar <code>Badge</code> para estados tipo alerta y <code>Dialog</code> para confirmaciones hasta que existan primitives dedicados.
                </p>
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
                <Card>
                  <CardHeader>
                    <CardTitle>Título de la card</CardTitle>
                    <CardDescription>Descripción breve de la tarjeta con contenido de ejemplo.</CardDescription>
                  </CardHeader>
                  <CardContent>Contenido principal de la card.</CardContent>
                  <CardFooter>
                    <Badge variant="outline">Nuevo</Badge>
                  </CardFooter>
                </Card>
                <p className="ds-pillar">
                  <strong>Anatomía:</strong> Card + Header + Title + Description + Content + Footer. <strong>No usar:</strong> cards dentro de cards con doble borde.
                </p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Badge (estados)</h3>
                <div className="ds-badge-group">
                  <Badge>Predeterminado</Badge>
                  <Badge variant="secondary">Secundario</Badge>
                  <Badge variant="destructive">Destructivo</Badge>
                  <Badge variant="outline">Outline</Badge>
                  <Badge variant="ghost">Ghost</Badge>
                </div>
                <p className="ds-pillar">
                  <strong>Anatomía:</strong> pill con texto corto, variant opcional. <strong>No usar:</strong> badges largos (truncan).
                </p>
              </div>
            </div>
            <div className="ds-card">
              <div className="ds-card-body">
                <h3 className="ds-card-label">Nota: Status pills / Avatars / Progress</h3>
                <p className="ds-text-muted">
                  No existen como primitives en <code>ui/components/ui/</code> (solo los 10 de P6). Reutilizar <code>Badge</code> para pills de estado y <code>Card</code> como contenedor de avatar hasta que existan primitives dedicados.
                </p>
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

        <style jsx>{`
          .ds-loading-dots {
            display: inline-flex;
            gap: 2px;
          }
          .ds-loading-dots::after {
            content: "...";
            animation: dsLoading 1.4s infinite;
          }
          @keyframes dsLoading {
            0%, 60%, 100% { transform: translateY(0); }
            30% { transform: translateY(-4px); }
          }
          .ds-pillar {
            margin: 6px 0 0;
            font-size: 11.5px;
            color: var(--muted);
            line-height: 1.45;
          }
          .ds-text-muted {
            color: var(--muted);
            font-size: 12.5px;
          }
          .ds-search-wrapper {
            display: flex;
            align-items: center;
            gap: 8px;
            border: 1px solid var(--border);
            border-radius: 999px;
            background: var(--surface);
            padding: 2px 10px;
            width: 220px;
          }
          .ds-search-icon {
            color: var(--muted);
            flex-shrink: 0;
          }
          .ds-search-input {
            border: none;
            background: transparent;
            outline: none;
            width: 100%;
            font: inherit;
            font-size: 12.5px;
            color: var(--text);
          }
          .ds-search-input::placeholder {
            color: var(--faint);
          }
          .ds-switch-row {
            display: flex;
            gap: 10px;
            align-items: center;
          }
          .ds-badge-group {
            display: flex;
            gap: 6px;
            flex-wrap: wrap;
          }
        `}</style>
      </main>
    </div>
  );
}


