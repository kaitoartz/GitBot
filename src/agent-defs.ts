import { existsSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "fs";
import { basename, join } from "path";
import { homedir } from "os";

// Agent definitions, as the other half of a bot. A bot made here is plain
// instructions; the agents these bots come from also carry a description, a
// temperature and tool rules, and importing is what stops those from being lost
// in translation.
//
// Two families live on this machine, and they are read the same way:
//  - OpenCode agents: `~/.config/opencode/agent/*.md`, frontmatter with
//    `description`, `model`, `temperature` and `tools` as a switch map.
//  - Project agents (OpenAgentic and friends): a workspace's
//    `.agents/modules/openagentic/agents/<team>/*.md`, frontmatter with
//    `name`, `description`, `tools` as a comma list (Claude's shape), `model`
//    as a bare alias. Those are not global, so a workspace has to be asked for.

export interface AgentDefinition {
  /** File stem: `oa-qa` for `oa-qa.md`. */
  name: string;
  description: string;
  /** A `provider/model` ref only. A bare alias like `sonnet` belongs to the
   *  harness that wrote it, not to this bot's routing, so it is dropped. */
  model?: string;
  temperature?: number;
  /** OpenCode's tool switches, e.g. `{ write: false, edit: false }`. */
  tools?: Record<string, boolean>;
  /** Claude's comma list turned into an allow-list: "Read, Grep" → ["Read", "Grep"]. */
  allowedTools?: string[];
  /** Everything after the frontmatter: the agent's standing instructions. */
  instructions: string;
  path: string;
  /** Which folder it came from: openagentic, repo, opencode, agents. */
  source: string;
}

interface AgentRoot {
  path: string;
  source: string;
  /** OpenAgentic groups agents in team folders, one level below the root. */
  nested: boolean;
}

/** Where GitBot keeps the agent files it generates for a bot's temperature. */
export function agentDir(): string {
  return join(homedir(), ".config", "opencode", "agent");
}

/** Agent names are file stems; anything with a separator is not one. */
export function isAgentName(name: string): boolean {
  return /^[A-Za-z0-9._-]+$/.test(name) && !name.startsWith(".");
}

/**
 * `gitbot-<botId>.md` files are this server's own output — a bot's temperature
 * parked as an agent. They are not definitions anyone imports.
 */
function isGenerated(name: string): boolean {
  return name.startsWith("gitbot-");
}

/**
 * Every folder that can hold a definition, workspace first: an agent installed
 * in the project you opened should win over a machine-wide one of the same name.
 * Folders that are not there are dropped, so callers never stat them again.
 */
function agentRoots(repoPath?: string): AgentRoot[] {
  const roots: AgentRoot[] = [];
  const repo = repoPath?.trim();
  if (repo) {
    roots.push(
      { path: join(repo, ".agents", "modules", "openagentic", "agents"), source: "openagentic", nested: true },
      { path: join(repo, ".agents", "agents"), source: "repo", nested: false },
      { path: join(repo, ".claude", "agents"), source: "repo-claude", nested: false },
    );
  }
  roots.push(
    { path: agentDir(), source: "opencode", nested: false },
    { path: join(homedir(), ".agents", "agents"), source: "agents", nested: false },
  );
  return roots.filter((root) => {
    try {
      return existsSync(root.path) && statSync(root.path).isDirectory();
    } catch {
      return false;
    }
  });
}

/**
 * Splits a definition file into frontmatter and body. The banner line some of
 * these files put above the opening `---` is why the opening fence is searched
 * for instead of assumed to be the first line.
 */
function splitFrontmatter(text: string): { head: string[]; body: string; fenced: boolean } {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line, i) => i < 8 && line.trim() === "---");
  if (start === -1) return { head: [], body: text.trim(), fenced: false };
  let end = -1;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") { end = i; break; }
  }
  if (end === -1) return { head: [], body: text.trim(), fenced: false };
  return {
    head: lines.slice(start + 1, end),
    body: lines.slice(end + 1).join("\n").trim(),
    fenced: true,
  };
}

interface Frontmatter {
  description?: string;
  model?: string;
  temperature?: number;
  tools?: Record<string, boolean>;
  allowedTools?: string[];
}

/**
 * Reads the handful of keys a bot cares about out of a frontmatter block.
 * Deliberately not a YAML parser: these files use flat scalars, one folded
 * description, and either a one-level `tools:` map or a comma list.
 */
function readFrontmatter(head: string[]): Frontmatter {
  const out: Frontmatter = {};
  for (let i = 0; i < head.length; i++) {
    const line = head[i];
    const match = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (!match) continue;
    const key = match[1].toLowerCase();
    let value = match[2].trim();

    // A block scalar continues on the indented lines below it.
    if (value === ">" || value === "|" || value === ">-" || value === "|-") {
      const block: string[] = [];
      for (let j = i + 1; j < head.length; j++) {
        const next = head[j];
        if (next.trim() && !/^\s+/.test(next)) break;
        block.push(next.trim());
        i = j;
      }
      value = block.filter(Boolean).join(value.startsWith("|") ? "\n" : " ");
    }

    if (key === "description" && value) {
      out.description = value.replace(/^["']|["']$/g, "").trim();
    } else if (key === "model" && value) {
      const model = value.replace(/^["']|["']$/g, "").trim();
      // "sonnet", "opus", "gpt-5" are harness aliases; only provider/model
      // means anything to a bot, which routes by provider.
      if (model.includes("/")) out.model = model;
    } else if (key === "temperature" && value) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) out.temperature = parsed;
    } else if (key === "tools") {
      if (value) {
        // Claude's shape: "Read, Glob, Grep" — an allow-list, not switches.
        const list = value
          .replace(/^\[|\]$/g, "")
          .split(",")
          .map((t) => t.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
        if (list.length) out.allowedTools = list;
      } else {
        const tools: Record<string, boolean> = {};
        for (let j = i + 1; j < head.length; j++) {
          const next = head[j];
          if (next.trim() && !/^\s+/.test(next)) break;
          const entry = next.match(/^\s+([A-Za-z_][\w-]*)\s*:\s*(.+)$/);
          if (!entry) continue;
          const raw = entry[2].trim().replace(/^["']|["']$/g, "").toLowerCase();
          if (raw === "true" || raw === "false") tools[entry[1]] = raw === "true";
          i = j;
        }
        if (Object.keys(tools).length) {
          // Fail-closed policy (GIT-BOTS-SKILLS-4): a read-only agent
          // (`write: false` and `edit: false`) disables `bash` by default
          // unless the definition explicitly opts in with `bash: true`
          // (e.g. a QA agent that must run builds/tests).
          if (tools.write === false && tools.edit === false && !("bash" in tools)) {
            tools.bash = false;
          }
          out.tools = tools;
        }
      }
    }
  }
  return out;
}

/** One definition file, or undefined when it is not a definition at all. */
function readDefinitionFile(path: string, source: string): AgentDefinition | undefined {
  let text: string;
  try {
    text = readFileSync(path, "utf-8");
  } catch {
    return undefined;
  }
  const { head, body, fenced } = splitFrontmatter(text);
  // README/TEAMS_OVERVIEW and other notes live beside the agents; without a
  // frontmatter block they are prose, not definitions.
  if (!fenced || !head.length) return undefined;
  const meta = readFrontmatter(head);
  const name = basename(path).replace(/\.md$/i, "");
  if (!meta.description && !body) return undefined;
  return {
    name,
    description: meta.description ?? "",
    ...(meta.model ? { model: meta.model } : {}),
    ...(meta.temperature !== undefined ? { temperature: meta.temperature } : {}),
    ...(meta.tools ? { tools: meta.tools } : {}),
    ...(meta.allowedTools ? { allowedTools: meta.allowedTools } : {}),
    instructions: body,
    path,
    source,
  };
}

/** The .md files of one root, one level of team folders deep when it has them. */
function filesIn(root: AgentRoot): Array<{ file: string; dir: string }> {
  const out: Array<{ file: string; dir: string }> = [];
  let entries: string[];
  try {
    entries = readdirSync(root.path).sort();
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(root.path, entry);
    let isDir = false;
    try {
      isDir = statSync(full).isDirectory();
    } catch {
      continue;
    }
    if (isDir) {
      if (!root.nested) continue;
      let inner: string[];
      try {
        inner = readdirSync(full).sort();
      } catch {
        continue;
      }
      for (const child of inner) {
        if (!child.endsWith(".md")) continue;
        out.push({ file: join(full, child), dir: full });
      }
      continue;
    }
    if (entry.endsWith(".md")) out.push({ file: full, dir: root.path });
  }
  return out;
}

/**
 * Every definition reachable from here: the workspace's project agents first,
 * then the machine's. Deduped by name, first root wins.
 */
export function listAgentDefinitions(repoPath?: string): AgentDefinition[] {
  const byName = new Map<string, AgentDefinition>();
  for (const root of agentRoots(repoPath)) {
    for (const { file } of filesIn(root)) {
      const name = basename(file).replace(/\.md$/i, "");
      if (!isAgentName(name) || isGenerated(name) || byName.has(name)) continue;
      const def = readDefinitionFile(file, root.source);
      if (def) byName.set(name, def);
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** One definition by name, workspace first, or undefined when there is none. */
export function readAgentDefinition(name: string, repoPath?: string): AgentDefinition | undefined {
  if (!isAgentName(name) || isGenerated(name)) return undefined;
  for (const root of agentRoots(repoPath)) {
    for (const { file } of filesIn(root)) {
      if (basename(file).replace(/\.md$/i, "") !== name) continue;
      const def = readDefinitionFile(file, root.source);
      if (def) return def;
    }
  }
  return undefined;
}

// --- Bots as agents -------------------------------------------------------
//
// A temperature only means something to OpenCode when it belongs to an agent,
// and the running server does not accept one added through its API: it answers
// 200 and then rejects the name as unknown. Agents are read from this folder at
// start-up, so the bot's definition is written here and takes effect on the
// next OpenCode start. Until then the turn runs at the model default, and the
// caller is told so rather than being left to wonder.

/** The agent name a bot's temperature lives under. Stable per bot id. */
export function gitbotAgentName(botId: string): string {
  return `gitbot-${botId}`.replace(/[^A-Za-z0-9_-]/g, "-");
}

export interface GitbotAgentSpec {
  /** The bot's own name, for the description line. */
  label: string;
  temperature: number;
  tools?: Record<string, boolean>;
}

/**
 * Writes (or refreshes) the agent definition for one bot, and returns its name.
 * The file is only rewritten when it would change, so a turn does not churn the
 * user's config folder. The body is deliberately empty: a bot's instructions
 * ride on the per-message system prompt, and a second copy here would compete
 * with it.
 */
export function writeGitbotAgent(botId: string, spec: GitbotAgentSpec): string {
  const name = gitbotAgentName(botId);
  const path = join(agentDir(), `${name}.md`);
  const tools = spec.tools ?? {};
  const lines = [
    "---",
    `description: "GitBot preset for ${spec.label.replace(/"/g, "'")}"`,
    "mode: primary",
    `temperature: ${spec.temperature}`,
  ];
  const switches = Object.entries(tools);
  if (switches.length) {
    lines.push("tools:");
    for (const [tool, on] of switches) lines.push(`  ${tool}: ${on}`);
  }
  lines.push("---", "");
  const content = lines.join("\n");

  try {
    if (existsSync(path) && readFileSync(path, "utf-8") === content) return name;
    writeFileSync(path, content, "utf-8");
  } catch (err: any) {
    console.warn(`[agent-defs] could not write ${path}: ${err?.message ?? err}`);
  }
  return name;
}

/** Drops a bot's agent file: its temperature is gone, or the bot is. */
export function removeGitbotAgent(botId: string): void {
  const path = join(agentDir(), `${gitbotAgentName(botId)}.md`);
  try {
    if (existsSync(path)) unlinkSync(path);
  } catch (err: any) {
    console.warn(`[agent-defs] could not remove ${path}: ${err?.message ?? err}`);
  }
}
