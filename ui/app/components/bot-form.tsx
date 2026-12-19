"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { IconQuestionMark, IconPlus, IconSettings, IconStack2, IconDownload, IconRefresh, IconSearch, IconX, IconCheck, IconFolder } from "@tabler/icons-react";
import { PanelBack, CloseButton } from "./panel-controls";
import {
  createBot,
  deleteBot,
  getAgents,
  getAgentDefinitions,
  getRoutingGroups,
  getSkills,
  importAgent,
  patchBot,
  type AgentDefinition,
  type BotInput,
  type RoutingGroup,
  type SkillEntry,
  type SkillRoot,
} from "../lib/api";
import ModelCombobox from "./model-combobox";
import type { Bot } from "../lib/gitbot";
import { getAvatarPref, resolveAvatar, defaultMascotFor, type AvatarMascot, type AvatarPref } from "../lib/avatar-prefs";
import { bodies } from "./bot-maker/registry";
import { botTile, BRAND_TILES } from "./bot-avatar";
import BotFace from "./bot-face";
import BotName from "./bot-name";
import { useMascotPointerFollow } from "../lib/use-mascot-pointer-follow";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { t, useLocale, type MessageKey } from "../lib/locale";

const RoutingGroupEditor = dynamic(() => import("./routing-group-editor"), { ssr: false });
const RoutingProfilesDialog = dynamic(() => import("./routing-profiles-dialog"), { ssr: false });

function Field({
  label,
  tip,
  children,
}: {
  label: string;
  tip?: string | null;
  children: React.ReactNode;
}) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  return (
    <div className="field">
      <label id={`field-label-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
        {label}
        {tip ? (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger render={<button type="button" className="tip" aria-label={`${label} help`} />}>
                <IconQuestionMark size={10} stroke={2.5} aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>{tip}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ) : null}
      </label>
      {children}
    </div>
  );
}

const MASCOT_OPTIONS = bodies.map((b) => b.id);
const BODY_LABELS: Record<string, string> = Object.fromEntries(
  bodies.map((b) => [b.id, b.label]),
);

const AGENT_OPTIONS = [
  { id: "claude-code", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "opencode", label: "OpenCode" },
];

/** What each skill root is called on screen. */
const SOURCE_LABELS: Record<string, string> = {
  magpie: "Magpie library",
  repo: "This folder",
  openagentic: "OpenAgentic",
  "repo-claude": "Folder .claude",
  agents: "~/.agents",
  claude: "~/.claude",
  opencode: "OpenCode",
};

function fallbackPref(id: string): AvatarPref {
  return {
    mascot: defaultMascotFor(id),
    color: botTile(id),
  };
}

// New bot / Edit bot as a two-panel studio: live preview with mascot +
// color pickers on the left, a progressive form on the right (essentials
// first, power settings behind Advanced). Labels, hints, and
// placeholders are the original's words verbatim.
//
// Bot switching: app-shell sets `switchTo` when the user picks another bot
// mid-edit. If the form is clean the switch applies straight through;
// if dirty a guard dialog offers Save / Discard / Cancel.
export default function BotForm({
  bot,
  onClose,
  onSaved,
  onDeleted,
  onShare,
  switchTo,
  onSwitched,
  onSwitchDiscard,
  onSwitchCancel,
  active = true,
}: {
  bot: Bot | null;
  active?: boolean;
  onClose: () => void;
  onSaved: (bot: Bot, pref: AvatarPref) => void;
  onDeleted: (id: string) => void;
  onShare: (bot: Bot) => void;
  /** Pending bot-switch target from the sidebar; null when none.
   *  Optional — only the main shell drives switches. */
  switchTo?: Bot | null;
  /** A guarded save completed — list is fresh, apply the switch. */
  onSwitched?: (bot: Bot, pref: AvatarPref) => void;
  /** Apply the pending switch without saving (clean form or Discard). */
  onSwitchDiscard?: () => void;
  /** User cancelled the switch — stay on this bot. */
  onSwitchCancel?: () => void;
}) {
  const editing = !!bot;
  const [emoji, setEmoji] = useState(bot ? bot.emoji : "🤖");
  const [name, setName] = useState(bot ? bot.name : "");
  const [description, setDescription] = useState(bot ? bot.description : "");
  const [agent, setAgent] = useState(bot ? bot.agent || "claude-code" : "claude-code");
  const [installed, setInstalled] = useState<string[] | null>(null);
  const agentTouched = useRef(false);
  const [instructions, setInstructions] = useState(bot ? bot.instructions : "");
  const [setupInstructions, setSetupInstructions] = useState(bot ? bot.setupInstructions || "" : "");
  const [repoPath, setRepoPath] = useState(bot ? bot.repoPath || "" : "");
  const [model, setModel] = useState(bot ? bot.model || "" : "");
  const [sourceMode, setSourceMode] = useState<"default" | "group" | "custom">(() => {
    const initial = bot?.model || "";
    return initial.startsWith("group:") ? "group" : initial ? "custom" : "default";
  });
  const [tab, setTab] = useState<"general" | "model" | "skills" | "advanced">("general");
  const [skills, setSkills] = useState<string[]>(bot?.skills ?? []);
  const [skillQuery, setSkillQuery] = useState("");
  const [skillIndex, setSkillIndex] = useState<SkillEntry[] | null>(null);
  const [skillRoots, setSkillRoots] = useState<SkillRoot[]>([]);
  const [skillFolder, setSkillFolder] = useState<{ path: string; fromWorkspace: boolean }>({ path: "", fromWorkspace: false });
  const [skillSource, setSkillSource] = useState<string>("all");
  const [skillReload, setSkillReload] = useState(0);
  // A blank field means "agent default", so temperature is held as text.
  const [temperature, setTemperature] = useState(
    bot && typeof bot.temperature === "number" ? String(bot.temperature) : "",
  );
  const [toolSwitches, setToolSwitches] = useState<Record<string, boolean>>(bot?.tools ?? {});
  const [importOpen, setImportOpen] = useState(false);
  const [defs, setDefs] = useState<AgentDefinition[] | null>(null);
  const [defRepo, setDefRepo] = useState("");
  const [importing, setImporting] = useState<string | null>(null);
  const [groups, setGroups] = useState<RoutingGroup[]>([]);
  const [groupEditor, setGroupEditor] = useState<{ group: RoutingGroup | null } | null>(null);
  const [profilesOpen, setProfilesOpen] = useState(false);
  // New bots ask first: auto-approve is opt-in, never the default a
  // freshly imported or created bot runs tools with.
  const [permissionMode, setPermissionMode] = useState(
    bot ? bot.permissionMode : "ask-permissions",
  );
  const [allowedTools, setAllowedTools] = useState(
    bot && bot.allowedTools ? bot.allowedTools.join(", ") : "",
  );
  const [mascot, setMascot] = useState<AvatarMascot>(
    () => (bot ? resolveAvatar(getAvatarPref(bot.id), fallbackPref(bot.id)).mascot : "ghost"),
  );
  const [color, setColor] = useState<string>(
    () => (bot ? resolveAvatar(getAvatarPref(bot.id), fallbackPref(bot.id)).color : "var(--brand-sun)"),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [guard, setGuard] = useState(false);
  const studioRef = useRef<HTMLDivElement | null>(null);
  useMascotPointerFollow({ root: studioRef });

  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);

  // Snapshot of the opened bot (or blank defaults for "new") — the guard
  // compares live field state against this.
  const initial = useRef({
    emoji, name, description, agent, instructions, setupInstructions,
    repoPath, model, permissionMode, allowedTools, mascot, color,
    skills, temperature, toolSwitches,
  });

  useEffect(() => {
    let alive = true;
    getAgents().then(
      ({ agents }) => {
        if (!alive) return;
        setInstalled(agents);
        if (!bot && !agentTouched.current && agents.length > 0) {
          setAgent(agents[0]);
          initial.current.agent = agents[0];
        }
      },
      () => { if (alive) setInstalled([]); },
    );
    return () => { alive = false; };
  }, [bot?.id]);

  const agentMissing = installed !== null && !installed.includes(agent);

  useEffect(() => {
    let alive = true;
    getRoutingGroups().then(
      ({ groups: list }) => { if (alive) setGroups(list); },
      () => { if (alive) setGroups([]); },
    );
    return () => { alive = false; };
  }, []);

  const selectedGroupId = model.startsWith("group:") ? model.slice("group:".length) : null;
  const selectedGroup = selectedGroupId ? groups.find((g) => g.id === selectedGroupId) : undefined;
  // The catalog follows the provider named in the model ref ("openai/gpt-…").
  // A bare id or an empty field keeps the historical Magpie default.
  const modelProvider = (() => {
    const ref = model.trim();
    if (!ref || ref.startsWith("group:")) return "magpie";
    const slash = ref.indexOf("/");
    if (slash <= 0) return "magpie";
    return ref.slice(0, slash).trim() || "magpie";
  })();

  // The skills index for the folder this bot works in. With no folder set, the
  // server answers for its own workspace — so a project's skills (an
  // OpenAgentic module, a repo's `.agents`) show up without typing a path.
  // Nothing is cached between calls: a skill Magpie installs is listed next time.
  useEffect(() => {
    let alive = true;
    setSkillIndex(null);
    getSkills(repoPath.trim() || undefined).then(
      ({ skills: list, repoPath: used, fromWorkspace, roots }) => {
        if (!alive) return;
        setSkillIndex(list);
        setSkillFolder({ path: used, fromWorkspace });
        setSkillRoots(roots);
      },
      () => { if (alive) setSkillIndex([]); },
    );
    return () => { alive = false; };
  }, [repoPath, skillReload]);

  // The definitions reachable from this bot's folder — a workspace's project
  // agents (OpenAgentic) plus the machine's OpenCode agents.
  useEffect(() => {
    if (!importOpen || defs) return;
    let alive = true;
    getAgentDefinitions(repoPath.trim() || undefined).then(
      ({ agents, repoPath: used }) => {
        if (!alive) return;
        setDefs(agents);
        setDefRepo(used);
      },
      () => { if (alive) setDefs([]); },
    );
    return () => { alive = false; };
  }, [importOpen, defs, repoPath]);

  const skillById = useMemo(
    () => new Map((skillIndex ?? []).map((s) => [s.id, s])),
    [skillIndex],
  );
  const skillView = useMemo(() => {
    const inSource = (skillIndex ?? []).filter(
      (s) => skillSource === "all" || s.source === skillSource,
    );
    const q = skillQuery.trim().toLowerCase();
    const matches = inSource.filter(
      (s) => !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q),
    );
    // Keep every matching skill visible in search/filter results (with its
    // checkbox state), so searching for an already-selected skill never makes
    // it look missing.
    const visible = matches.slice(0, 100);
    return { visible, total: matches.length, inSource };
  }, [skillIndex, skillQuery, skillSource]);

  const sourceCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const skill of skillIndex ?? []) counts.set(skill.source, (counts.get(skill.source) ?? 0) + 1);
    return counts;
  }, [skillIndex]);

  function toggleSkill(id: string) {
    setSkills((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }

  /** Takes every skill of the source on screen — all of OpenAgentic in one click. */
  function addSourceSkills() {
    setSkills((prev) => [...new Set([...prev, ...skillView.inSource.map((s) => s.id)])]);
  }

  function temperatureError(): string | null {
    if (temperature.trim() === "") return null;
    const value = Number(temperature);
    if (!Number.isFinite(value)) return tr("botForm.temperatureNumber");
    if (value < 0 || value > 2) return tr("botForm.temperatureRange");
    return null;
  }

  function isDirty(): boolean {
    const s = initial.current;
    return (
      emoji !== s.emoji ||
      name !== s.name ||
      description !== s.description ||
      agent !== s.agent ||
      instructions !== s.instructions ||
      setupInstructions !== s.setupInstructions ||
      repoPath !== s.repoPath ||
      model !== s.model ||
      permissionMode !== s.permissionMode ||
      allowedTools !== s.allowedTools ||
      mascot !== s.mascot ||
      color !== s.color ||
      skills.join("\u0000") !== s.skills.join("\u0000") ||
      temperature !== s.temperature ||
      JSON.stringify(toolSwitches) !== JSON.stringify(s.toolSwitches)
    );
  }

  // A sidebar switch request lands here: clean forms pass through, dirty
  // ones raise the guard dialog. No-ops when the host doesn't drive
  // switches (legacy/demo surfaces).
  useEffect(() => {
    if (!switchTo) return;
    if (isDirty()) setGuard(true);
    else onSwitchDiscard?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [switchTo]);

  useEffect(() => {
    function esc(ev: KeyboardEvent) {
      if (ev.key === "Escape" && !guard && active) onClose();
    }
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [guard, active, onClose]);

  function body(): BotInput {
    const tools = allowedTools
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    // A typed id without a provider segment ("glm-5.3" instead of
    // "magpie/glm-5.3") is the common slip; the default provider fixes it.
    // A group reference ("group:<id>") is not a model id — never prefix it.
    const rawModel = model.trim();
    const modelRef =
      rawModel && !rawModel.includes("/") && !rawModel.startsWith("group:")
        ? `magpie/${rawModel}`
        : rawModel;
    return {
      name: name.trim(),
      emoji: emoji.trim() || "🤖",
      description: description.trim(),
      agent,
      instructions,
      setupInstructions: setupInstructions.trim() || undefined,
      repoPath: repoPath.trim() || undefined,
      model: modelRef || null,
      permissionMode,
      allowedTools: tools.length ? tools : undefined,
      skills,
      temperature: temperature.trim() === "" ? null : Number(temperature),
      tools: Object.keys(toolSwitches).length ? toolSwitches : null,
    };
  }

  function save() {
    if (!name.trim()) return;
    const tempError = temperatureError();
    if (tempError) {
      setError(tempError);
      setTab("advanced");
      return;
    }
    setBusy(true);
    setError(null);
    const pref = { mascot, color };
    const req = editing && bot ? patchBot(bot.id, body()) : createBot(body());
    req.then(
      (d) => onSaved(d.bot, pref),
      (e) => {
        setBusy(false);
        setError(e instanceof Error ? e.message : tr("botForm.saveFailed"));
      },
    );
  }

  function remove() {
    if (!bot) return;
    if (!confirm(`${tr("botForm.deleteConfirm")} ${bot.name} ${tr("botForm.andThreads")}`)) return;
    setBusy(true);
    deleteBot(bot.id).then(
      () => onDeleted(bot.id),
      (e) => {
        setBusy(false);
        setError(e instanceof Error ? e.message : tr("botForm.deleteFailed"));
      },
    );
  }

  /** Builds (or refreshes) this bot from an OpenCode agent definition. The
   *  server keeps the mapping, so importing oa-qa twice updates one bot. */
  function runImport(name: string) {
    setImporting(name);
    setError(null);
    importAgent(name, repoPath.trim() || undefined).then(
      (d) => {
        setImporting(null);
        setImportOpen(false);
        onSaved(d.bot, { mascot, color });
      },
      (e) => {
        setImporting(null);
        setError(e instanceof Error ? e.message : tr("botForm.importFailed"));
      },
    );
  }

  /** One skill in the picker: name, where it lives, and when to use it. */
  function skillRow(skill: SkillEntry) {
    const on = skills.includes(skill.id);
    return (
      <button
        key={skill.id}
        type="button"
        role="option"
        aria-selected={on}
        className={on ? "skill-row selected" : "skill-row"}
        onClick={() => toggleSkill(skill.id)}
      >
        <span className={on ? "skill-check on" : "skill-check"} aria-hidden="true">
          {on ? <IconCheck size={12} stroke={2.6} /> : null}
        </span>
        <span className="skill-body">
          <span className="skill-head">
            <span className="skill-name">{skill.name}</span>
            <span className="skill-source">{skill.origin ?? skill.source}</span>
          </span>
          {skill.description && <span className="skill-desc">{skill.description}</span>}
        </span>
      </button>
    );
  }

  /** Guard "Save": persist this bot, then hand the fresh record to the
   *  pending sidebar switch. */  function guardSave() {
    if (!name.trim()) {
      setError(tr("botForm.nameBeforeSave"));
      return;
    }
    const tempError = temperatureError();
    if (tempError) {
      setError(tempError);
      return;
    }
    if (!editing && (installed === null || agentMissing)) {
      setError(tr("botForm.chooseInstalledAgent"));
      return;
    }
    setBusy(true);
    setError(null);
    const pref = { mascot, color };
    const req = editing && bot ? patchBot(bot.id, body()) : createBot(body());
    req.then(
      (d) => {
        setBusy(false);
        setGuard(false);
        onSwitched?.(d.bot, pref);
      },
      (e) => {
        setBusy(false);
        setError(e instanceof Error ? e.message : tr("botForm.saveFailed"));
      },
    );
  }

  function cancelGuard() {
    setGuard(false);
    onSwitchCancel?.();
  }

  function discardGuard() {
    setGuard(false);
    onSwitchDiscard?.();
  }

  // Guard Escape closes the dialog (stays in the editor); the form-level
  // Escape above already stands down while the guard is open.
  useEffect(() => {
    if (!guard || !active) return;
    function esc(ev: KeyboardEvent) {
      if (ev.key === "Escape") cancelGuard();
    }
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guard, active]);

  return (
    <>
    <PanelBack onClick={onClose} disabled={busy} />
    <div className="modal inline" aria-label={editing ? tr("botForm.editBot") : tr("botForm.createBot")}>
      {guard && switchTo && (
        <div className="backdrop" onClick={(event) => { if (event.target === event.currentTarget && !busy) cancelGuard(); }}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={tr("botForm.unsavedChanges")}
          >
            <div className="modal-head">
              <h2>{tr("botForm.unsavedChanges")}</h2>
              <CloseButton disabled={busy} onClick={cancelGuard} />
            </div>
            <p className="guard-text">
              {editing && bot ? <BotName color={color}>{bot.name}</BotName> : tr("botForm.yourNewBot")} {tr("botForm.hasUnsaved")}
              {tr("botForm.saveBeforeSwitching")}{" "}
              <BotName color={resolveAvatar(getAvatarPref(switchTo.id), fallbackPref(switchTo.id)).color}>
                {switchTo.name}
              </BotName>?
            </p>
            {error && <p className="chat-error">{error}</p>}
            <div className="acts">
              <button
                type="button"
                className="btn-danger"
                disabled={busy}
                onClick={discardGuard}
              >
                {tr("botForm.discard")}
              </button>
              <div className="spacer" />
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={cancelGuard}
              >
                {tr("delete.cancel")}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={busy || (!editing && (installed === null || agentMissing))}
                onClick={guardSave}
              >
                {tr("botForm.saveChanges")}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="modal-head">
        <h2>{editing ? tr("botForm.editBot") : tr("botForm.createBot")}</h2>
      </div>
      <div className="studio" ref={studioRef}>
        <div className="studio-side">
          <div className="studio-preview">
            <BotFace mascot={mascot} size={112} color={color} ambient={false} follow />
            <b>{name.trim() || tr("botForm.nameYourBot")}</b>
            <small>{description.trim() || tr("botForm.oneLineDescription")}</small>
          </div>
          <p className="pick-label">{tr("botForm.mascot")}</p>
          <div className="pick-grid" role="radiogroup" aria-label={tr("botForm.mascot")}>
            {MASCOT_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={m === mascot}
                aria-label={`${tr("botForm.mascot")} ${BODY_LABELS[m] ?? m}`}
                className={m === mascot ? "pick-tile selected" : "pick-tile"}
                onClick={() => setMascot(m)}
              >
                <BotFace mascot={m} size={44} color={color} ambient={false} follow still />
              </button>
            ))}
          </div>
          <p className="pick-label">{tr("botForm.color")}</p>
          <div className="swatches" role="radiogroup" aria-label={tr("botForm.color")}>
            {BRAND_TILES.map((tile) => (
              <button
                key={tile}
                type="button"
                role="radio"
                aria-checked={tile === color}
                aria-label={tile}
                className={tile === color ? "swatch selected" : "swatch"}
                style={{ background: tile }}
                onClick={() => setColor(tile)}
              />
            ))}
          </div>
        </div>
        <div className="studio-main">
        <Tabs value={tab} onValueChange={(value) => setTab(value as typeof tab)} className="form-tabs-root">
          <TabsList className="form-tabs" aria-label={tr("botForm.botSettings")}>
            <TabsTrigger value="general" className="form-tab">{t(locale, "nav.general")}</TabsTrigger>
            <TabsTrigger value="model" className="form-tab">{t(locale, "chat.model")}</TabsTrigger>
            <TabsTrigger value="skills" className="form-tab">{skills.length ? `${tr("botForm.skills")} · ${skills.length}` : tr("botForm.skills")}</TabsTrigger>
            <TabsTrigger value="advanced" className="form-tab">{tr("botForm.advanced")}</TabsTrigger>
          </TabsList>
        </Tabs>
        {tab === "general" && (
          <>
        <Field label={tr("botForm.name")}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Doc Spot"
            aria-label={tr("botForm.name")}
          />
        </Field>
          <Field label={tr("botForm.description")} tip={tr("botForm.descriptionTip")}>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={tr("botForm.descriptionPlaceholder")}
            />
          </Field>
          <Field label={tr("marketplace.agent")} tip={tr("botForm.agentTip")}>
            <div className="seg-row" role="radiogroup" aria-label={tr("marketplace.agent")}>
              {AGENT_OPTIONS.map((a) => {
                const missing = installed !== null && !installed.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    role="radio"
                    aria-checked={a.id === agent}
                    className={a.id === agent ? "seg-btn selected" : "seg-btn"}
                    disabled={missing && a.id !== agent}
                    onClick={() => {
                      agentTouched.current = true;
                      setAgent(a.id);
                    }}
                  >
                    {a.label}{missing ? ` · ${tr("botForm.notInstalled")}` : ""}
                  </button>
                );
              })}
            </div>
            {agentMissing && <small className="field-warn">{tr("botForm.notInstalledMachine")}</small>}
            <div className="model-picker-actions">
              <button type="button" className="btn-ghost" onClick={() => setImportOpen(true)}>
                <IconDownload size={15} /> {tr("botForm.importAgent")}
              </button>
              {bot?.agentSource && (
                <small className="field-warn">{tr("botForm.importedFrom")} {bot.agentSource}.md</small>
              )}
            </div>
          </Field>
          <Field label={tr("marketplace.instructions")} tip={tr("botForm.instructionsTip")}>
            <textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={tr("botForm.instructionsPlaceholder")}
            />
          </Field>
          </>
        )}
        {tab === "model" && (
          <div className="model-pane">
            <section className="model-card">
              <header className="model-card-head">
                <div>
                  <h3>{tr("botForm.modelSource")}</h3>
                  <p>{tr("botForm.modelSourceDesc")}</p>
                </div>
              </header>
              <div className="model-card-body">
                <div className="model-mode-tabs" role="radiogroup" aria-label={tr("botForm.modelSource")}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={sourceMode === "default"}
                    className={sourceMode === "default" ? "model-mode-tab is-active" : "model-mode-tab"}
                    onClick={() => {
                      setSourceMode("default");
                      setModel("");
                    }}
                  >
                    {tr("botForm.agentDefault")}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={sourceMode === "group"}
                    className={sourceMode === "group" ? "model-mode-tab is-active" : "model-mode-tab"}
                    disabled={groups.length === 0}
                    onClick={() => {
                      setSourceMode("group");
                      if (!model.startsWith("group:")) {
                        setModel(groups[0] ? `group:${groups[0].id}` : "");
                      }
                    }}
                  >
                    {tr("routing.group")}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={sourceMode === "custom"}
                    className={sourceMode === "custom" ? "model-mode-tab is-active" : "model-mode-tab"}
                    onClick={() => {
                      setSourceMode("custom");
                      if (model.startsWith("group:")) setModel("");
                    }}
                  >
                    {tr("botForm.singleModel")}
                  </button>
                </div>

                {sourceMode === "default" && (
                  <p className="model-hint">
                    {tr("botForm.agentDefaultHint")}
                  </p>
                )}

                {sourceMode === "group" && (
                  <div className="model-group-area">
                    {groups.length === 0 ? (
                      <p className="model-empty">{tr("botForm.noGroups")}</p>
                    ) : (
                      <div className="model-group-list" role="radiogroup" aria-label={tr("routing.group")}>
                        {groups.map((group) => {
                          const active = model === `group:${group.id}`;
                          return (
                            <button
                              key={group.id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              className={`model-group-option${active ? " is-active" : ""}`}
                              onClick={() => setModel(`group:${group.id}`)}
                            >
                              <span className="model-group-name">{group.name}</span>
                              <span className="model-group-meta">
                                {group.models.length} {group.models.length === 1 ? tr("routing.modelSingular") : tr("routing.models")}
                                {group.models[0] ? ` · ${group.models[0]}` : ` · ${tr("botForm.empty")}`}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="model-picker-actions">
                      {selectedGroup && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => setGroupEditor({ group: selectedGroup })}
                        >
                          <IconSettings size={15} /> {tr("routing.editGroup")}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => setGroupEditor({ group: null })}
                      >
                        <IconPlus size={15} /> {tr("routing.newGroup")}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => setProfilesOpen(true)}
                      >
                        <IconStack2 size={15} /> {tr("routing.profilesTitle")}
                      </button>
                    </div>
                    {selectedGroup && (
                      <div className="routing-summary model-routing-summary">
                        <ol>
                          {selectedGroup.models.map((ref, index) => (
                            <li key={ref}>
                              <span>{index + 1}</span>
                              <code>{ref}</code>
                              {selectedGroup.dailyTokenBudgets?.[ref] ? (
                                <small>{selectedGroup.dailyTokenBudgets[ref].toLocaleString(locale)} {tr("botForm.tokensPerDay")}</small>
                              ) : null}
                            </li>
                          ))}
                        </ol>
                        <small>
                          {tr("botForm.firstEntryActive")}
                        </small>
                      </div>
                    )}
                  </div>
                )}

                {sourceMode === "custom" && (
                  <div className="model-custom-area">
                    <ModelCombobox
                      value={model}
                      onChange={setModel}
                      provider={modelProvider}
                      placeholder={tr("botForm.searchModelPlaceholder")}
                      ariaLabel={tr("botForm.singleModel")}
                    />
                    <p className="model-hint">
                      {tr("botForm.providerPrefixHint")} (<code>openai/</code>, <code>anthropic/</code>) {tr("botForm.providerPrefixTail")}
                    </p>
                    <div className="model-picker-actions">
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => setGroupEditor({ group: null })}
                      >
                        <IconPlus size={15} /> {tr("routing.newGroup")}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => setProfilesOpen(true)}
                      >
                        <IconStack2 size={15} /> {tr("routing.profilesTitle")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
        {tab === "skills" && (
          <div className="skill-pane">
            <div className="skill-selected-card">
              <div className="skill-selected-head">
                <span className="skill-section-label">
                  {tr("botForm.selectedSkills")} <span className="skill-count-pill">{skills.length}</span>
                </span>
                {skills.length > 0 && (
                  <button
                    type="button"
                    className="skill-clear-btn"
                    onClick={() => setSkills([])}
                  >
                    {tr("botForm.clearAll")}
                  </button>
                )}
              </div>
              {skills.length > 0 ? (
                <div className="skill-selected-chips" aria-label={tr("botForm.selectedSkills")}>
                  {skills.map((id) => {
                    const entry = skillById.get(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        className="skill-selected-chip"
                        title={entry?.description || id}
                        onClick={() => toggleSkill(id)}
                      >
                        <span>{entry?.name ?? id}</span>
                        <IconX size={12} stroke={2.2} aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="skill-selected-empty">
                  {tr("botForm.noSkillsSelected")}
                </p>
              )}
            </div>

            <div className="skill-catalog-card">
              <div className="skill-toolbar">
                <div className="skill-search-wrap">
                  <IconSearch size={15} className="skill-search-ico" aria-hidden="true" />
                  <input
                    value={skillQuery}
                    onChange={(e) => setSkillQuery(e.target.value)}
                    placeholder={skillIndex === null ? tr("botForm.readingSkillFolders") : `${tr("botForm.searchSkills")} ${skillIndex.length}…`}
                    aria-label={tr("botForm.searchSkills")}
                  />
                  {skillQuery && (
                    <button
                      type="button"
                      className="skill-search-clear"
                      aria-label={t(locale, "chat.clearSearch")}
                      onClick={() => setSkillQuery("")}
                    >
                      <IconX size={13} />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="skill-refresh-btn"
                  disabled={skillIndex === null}
                  title={tr("botForm.refreshSkillsTitle")}
                  onClick={() => setSkillReload((n) => n + 1)}
                >
                  <IconRefresh size={14} /> {tr("marketplace.tryAgain")}
                </button>
              </div>

              <div className="skill-sources" role="tablist" aria-label={tr("botForm.skillSources")}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={skillSource === "all"}
                  className={skillSource === "all" ? "skill-chip selected" : "skill-chip"}
                  onClick={() => setSkillSource("all")}
                >
                  {tr("marketplace.all")} <span className="skill-chip-count">{skillIndex?.length ?? 0}</span>
                </button>
                {skillRoots.map((root) => (
                  <button
                    key={root.source}
                    type="button"
                    role="tab"
                    aria-selected={skillSource === root.source}
                    className={skillSource === root.source ? "skill-chip selected" : "skill-chip"}
                    title={root.path}
                    onClick={() => setSkillSource(root.source)}
                  >
                    {SOURCE_LABELS[root.source] ?? root.source}{" "}
                    <span className="skill-chip-count">{sourceCounts.get(root.source) ?? 0}</span>
                  </button>
                ))}
              </div>

              <div className="skill-meta-bar">
                <span className="skill-folder">
                  <IconFolder size={13} aria-hidden="true" />
                  <code>{skillFolder.path}</code>
                </span>
                <span className="skill-group-count">
                  {skillQuery.trim() ? tr("botForm.matches") : tr("botForm.available")}
                  {skillIndex !== null ? ` · ${skillView.total}` : ""}
                </span>
              </div>

              <div className="skill-list" role="listbox" aria-multiselectable="true" aria-label={tr("botForm.skills")}>
                {skillIndex === null && <p className="skill-empty">{tr("botForm.readingSkillFolders")}</p>}
                {skillIndex !== null && skillView.total === 0 && (
                  <p className="skill-empty">
                    {skillQuery.trim() ? `${tr("botForm.noSkillMatches")} “${skillQuery}”.` : tr("botForm.noSkillsHere")}
                  </p>
                )}
                {skillView.visible.map(skillRow)}
                {skillIndex !== null && skillView.total > skillView.visible.length && (
                  <p className="skill-empty">
                    {tr("botForm.showingFirst")} {skillView.visible.length} {tr("routing.of")} {skillView.total} — {tr("botForm.refineSearch")}
                  </p>
                )}
              </div>
            </div>

            <div className="skill-footer">
              <small className="field-warn">
                {skills.length} {tr("botForm.selected")} · {skillIndex?.length ?? 0} {tr("botForm.available")} {tr("botForm.skillIsDocs")}
              </small>
              {skillSource !== "all" && skillView.inSource.length > 0 && (
                <button type="button" className="btn-ghost" onClick={addSourceSkills}>
                  <IconPlus size={15} /> {tr("botForm.addAll")} {skillView.inSource.length} {tr("botForm.from")} {" "}
                  {SOURCE_LABELS[skillSource] ?? skillSource}
                </button>
              )}
            </div>
          </div>
        )}
        {tab === "advanced" && (
          <>
          <Field label={t(locale, "marketplace.permissions")}>
            <Select value={permissionMode} onValueChange={(value) => value && setPermissionMode(value)}>
              <SelectTrigger aria-label={t(locale, "marketplace.permissions")}><SelectValue /></SelectTrigger>
              <SelectContent>
                {agent === "codex" ? <>
                  <SelectItem value="ask-permissions">{t(locale, "botProfile.codexEdit")}</SelectItem>
                  <SelectItem value="auto-approve">{t(locale, "chat.codexFull")} ({tr("botForm.editAnywhereNetwork")})</SelectItem>
                  <SelectItem value="plan">{t(locale, "chat.permPlanLabel")} ({tr("botForm.noEdits")})</SelectItem>
                </> : <>
                  <SelectItem value="ask-permissions">{t(locale, "chat.permAskLabel")}</SelectItem>
                  <SelectItem value="auto-approve">{t(locale, "chat.permAllLabel")}</SelectItem>
                  <SelectItem value="plan">{t(locale, "chat.permPlanLabel")} ({tr("botForm.noEdits")})</SelectItem>
                </>}
              </SelectContent>
            </Select>
            {agent === "codex" && (
              <small className="field-warn">
                {tr("botForm.codexPermissionHint")}
              </small>
            )}
          </Field>
          <Field label={tr("botForm.setupInstructions")} tip={tr("botForm.setupInstructionsTip")}>
            <textarea
              value={setupInstructions}
              onChange={(e) => setSetupInstructions(e.target.value)}
              placeholder={tr("botForm.setupInstructionsPlaceholder")}
            />
          </Field>
          <Field label={tr("botForm.workingDirectory")} tip={tr("botForm.workingDirectoryTip")}>
            <input
              value={repoPath}
              onChange={(e) => setRepoPath(e.target.value)}
              placeholder={tr("botForm.workingDirectoryPlaceholder")}
            />
          </Field>
          <Field label={tr("botForm.allowedTools")} tip={tr("botForm.allowedToolsTip")}>
            <input
              value={allowedTools}
              onChange={(e) => setAllowedTools(e.target.value)}
              placeholder="Read, Grep, Edit, Bash"
            />
            {agent === "codex" && allowedTools.trim() !== "" && (
              <small className="field-warn">
                {tr("botForm.codexIgnoresTools")}
              </small>
            )}
          </Field>
          <Field
            label={tr("botForm.temperature")}
            tip={tr("botForm.temperatureTip")}
          >
            <input
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
              inputMode="decimal"
              placeholder="0.2"
              aria-label={tr("botForm.temperature")}
            />
            {agent !== "opencode" && temperature.trim() !== "" && (
              <small className="field-warn">
                {tr("botForm.onlyOpenCodeTemperature")} {agent}, {tr("botForm.usesOwnDefault")}
              </small>
            )}
          </Field>
          {Object.keys(toolSwitches).length > 0 && (
            <Field
              label={tr("botForm.toolSwitches")}
              tip={tr("botForm.toolSwitchesTip")}
            >
              <div className="tool-switches">
                {Object.entries(toolSwitches).map(([name, on]) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={on}
                    className={on ? "tool-chip on" : "tool-chip off"}
                    onClick={() => setToolSwitches((prev) => ({ ...prev, [name]: !on }))}
                  >
                    {name}: {on ? "on" : "off"}
                  </button>
                ))}
                <button type="button" className="btn-ghost" onClick={() => setToolSwitches({})}>
                  {tr("botForm.clear")}
                </button>
              </div>
              {toolSwitches.write === false && toolSwitches.bash !== false && (
                <small className="field-warn">
                  {tr("botForm.shellStillOpen")}
                </small>
              )}
            </Field>
          )}
          </>
        )}
          {error && <p className="chat-error">{error}</p>}
          <div className="acts">
            {editing && bot && (
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => onShare(bot)}>
                {t(locale, "share.bot")}
              </button>
            )}
            {editing && (
              <button type="button" className="btn-danger" disabled={busy} onClick={remove}>
                {tr("delete.delete")}
              </button>
            )}
            <div className="spacer" />
            <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
              {tr("delete.cancel")}
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy || !name.trim() || (!editing && (installed === null || agentMissing))}
              onClick={save}
            >
              {editing ? t(locale, "providers.save") : tr("botForm.createBot")}
            </button>
          </div>
        </div>
      </div>
    </div>
    {importOpen && (
      <div
        className="backdrop"
        onClick={(event) => {
          if (event.target === event.currentTarget && !importing) setImportOpen(false);
        }}
      >
        <div className="modal" role="dialog" aria-modal="true" aria-label={tr("botForm.importAgentTitle")}>
          <div className="modal-head">
            <h2>{tr("botForm.importAgentTitle")}</h2>
            <CloseButton disabled={!!importing} onClick={() => setImportOpen(false)} />
          </div>
          <p className="field-warn">
            {tr("botForm.agentDefinitionsFound")} <code>{defRepo || tr("botForm.theWorkspace")}</code> {tr("botForm.andAgentPath")} ~/.config/opencode/agent. {tr("botForm.agentDefinitionsDetails")}
          </p>
          <div className="skill-list" role="listbox" aria-label={tr("botForm.agentDefinitions")}>
            {defs === null && <p className="skill-empty">{tr("botForm.readingAgentDefinitions")}</p>}
            {defs?.length === 0 && <p className="skill-empty">{tr("botForm.noAgentDefinitions")}</p>}
            {defs?.map((d) => (
              <button
                key={d.name}
                type="button"
                role="option"
                aria-selected={false}
                className="skill-row"
                disabled={!!importing}
                onClick={() => runImport(d.name)}
              >
                <span className="skill-name">
                  {d.name}
                  {importing === d.name ? ` · ${tr("botForm.importing")}` : ""}
                </span>
                <span className="skill-source">{SOURCE_LABELS[d.source] ?? d.source}</span>
                {typeof d.temperature === "number" && (
                  <span className="skill-source">temp {d.temperature}</span>
                )}
                {d.tools && (
                  <span className="skill-source">
                    {Object.entries(d.tools).map(([tool, on]) => `${tool}:${on ? "on" : "off"}`).join(" · ")}
                  </span>
                )}
                {d.allowedTools && (
                    <span className="skill-source">{d.allowedTools.length} {tr("botForm.toolsAllowed")}</span>
                )}
                {d.description && <span className="skill-desc">{d.description}</span>}
              </button>
            ))}
          </div>
          {error && <p className="chat-error">{error}</p>}
        </div>
      </div>
    )}
    {groupEditor && (
      <RoutingGroupEditor
        group={groupEditor.group}
        onClose={() => setGroupEditor(null)}
        onSaved={(group) => {
          setGroups((prev) => {
            const next = prev.some((g) => g.id === group.id)
              ? prev.map((g) => (g.id === group.id ? group : g))
              : [...prev, group];
            return next.sort((a, b) => a.name.localeCompare(b.name));
          });
          setSourceMode("group");
          setModel(`group:${group.id}`);
          setGroupEditor(null);
        }}
        onDeleted={(id) => {
          setGroups((prev) => prev.filter((g) => g.id !== id));
          if (selectedGroupId === id) {
            setSourceMode("default");
            setModel("");
          }
          setGroupEditor(null);
        }}
      />
    )}
    {profilesOpen && (
      <RoutingProfilesDialog
        onClose={() => setProfilesOpen(false)}
        onCreated={(created) => {
          setGroups((prev) => {
            const byId = new Map(prev.map((g) => [g.id, g]));
            for (const group of created) byId.set(group.id, group);
            return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
          });
        }}
      />
    )}
    </>
  );
}
