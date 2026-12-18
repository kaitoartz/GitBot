import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { basename, isAbsolute, join, normalize, resolve } from "path";
import { homedir } from "os";
import { dataDir } from "./bot-store";

// Skills on disk, as an index a bot can point at. Nothing here copies a skill:
// the agent reads the SKILL.md itself, so a skill keeps its own relative paths
// (preambles that point at `.claude/skills/...` break when copied elsewhere).
//
// A skill is a folder with a SKILL.md whose frontmatter names it and says when
// to use it. Folders without one are not skills and are skipped in silence.

export interface SkillEntry {
  /** Stable handle: `<source>:<name>`. What a bot stores in `skills[]`. */
  id: string;
  name: string;
  description: string;
  /** Absolute path to the SKILL.md, for the agent to read. */
  path: string;
  /** Where it came from: magpie, repo, openagentic, agents, claude, opencode. */
  source: string;
  /** Magpie's record of where the skill was installed from, e.g. "owner/repo". */
  origin?: string;
}

/** A skill a bot asked for, resolved against what is on disk right now. */
export interface ResolvedSkill {
  id: string;
  name: string;
  description: string;
  path: string;
  /** True when the SKILL.md is gone: shown to the agent as unavailable, never fatal. */
  missing: boolean;
}

export interface SkillRoot {
  path: string;
  source: string;
  /** Skills found in this root, before dedup. 0 when the folder is missing. */
  count: number;
  exists: boolean;
}

/** Parsed frontmatter we care about. Everything else is the agent's business. */
interface Frontmatter {
  name?: string;
  description?: string;
}

const MAX_DESCRIPTION = 600;

/** Magpie keeps its installed skills here; that library is the machine's list. */
function magpieHome(): string {
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  return xdg ? join(xdg, "magpie") : join(homedir(), ".config", "magpie");
}

/**
 * The places a skill can live, nearest first: the repo's own skills beat the
 * machine's, and a name found twice is served from the first root that has it.
 *
 * The Magpie library comes before the per-agent copies on purpose. Magpie
 * installs a skill once and then writes or links it into every agent's folder
 * (`~/.agents/skills`, `.claude/skills`, …), so the copy is downstream and can
 * be stale or partial. Reading the library means a skill Magpie installs shows
 * up in GitBot with no extra step, and survives an agent being re-synced.
 */
export function skillRoots(repoPath?: string): SkillRoot[] {
  const roots: Array<{ path: string; source: string }> = [];
  const repo = repoPath?.trim();
  if (repo) {
    roots.push(
      // Project-owned skills that travel with the GitBot store. Without this
      // root, skills placed in <repo>/.gitbot/skills/ resolve as missing and
      // have to be copied into Magpie's global library by hand (GIT-SKILLS-8).
      { path: join(repo, ".gitbot", "skills"), source: "gitbot" },
      { path: join(repo, ".agents", "skills"), source: "repo" },
      { path: join(repo, ".agents", "modules", "openagentic", "skills"), source: "openagentic" },
      { path: join(repo, ".claude", "skills"), source: "repo-claude" },
    );
  }
  // The cloned mirror of the machine's skills (GIT-227), shared across repos.
  // Beats the machine's global roots below, loses to the repo's own.
  roots.push({
    path: process.env.GITBOT_SKILLS_DIR?.trim() || join(dataDir(), "skills"),
    source: "mirror",
  });
  const home = homedir();
  roots.push(
    { path: join(magpieHome(), "library", "skills"), source: "magpie" },
    { path: join(home, ".agents", "skills"), source: "agents" },
    { path: join(home, ".claude", "skills"), source: "claude" },
    { path: join(home, ".config", "opencode", "skill"), source: "opencode" },
  );
  return roots.map((root) => {
    let exists = false;
    try {
      exists = existsSync(root.path) && statSync(root.path).isDirectory();
    } catch {
      exists = false;
    }
    return { ...root, exists, count: 0 };
  });
}

// --- Frontmatter ---

/**
 * Reads `name` and `description` out of a SKILL.md. Tolerant on purpose: these
 * files are written by several generators, and some put a banner line before
 * the opening `---`, which a strict parser would read as "no frontmatter".
 */
export function parseFrontmatter(text: string): Frontmatter {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line, i) => i < 8 && line.trim() === "---");
  if (start === -1) return {};
  const out: Frontmatter = {};
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "---") break;
    const match = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (!match) continue;
    const key = match[1].toLowerCase();
    if (key !== "name" && key !== "description") continue;
    let value = match[2].trim();
    // A block scalar (`>` folded, `|` literal) continues on the indented lines below.
    if (value === ">" || value === "|" || value === ">-" || value === "|-") {
      const block: string[] = [];
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j];
        if (next.trim() === "---") break;
        if (next.trim() && !/^\s+/.test(next)) break;
        block.push(next.trim());
        i = j;
      }
      value = block.filter(Boolean).join(" ");
    }
    value = value.replace(/^["']|["']$/g, "").trim();
    if (value) out[key as "name" | "description"] = value;
  }
  return out;
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX_DESCRIPTION ? `${flat.slice(0, MAX_DESCRIPTION - 1)}…` : flat;
}

// --- Scan ---

/** Parse cache, keyed by absolute SKILL.md path. A skill re-parsed only when its mtime moves. */
const cache = new Map<string, { mtimeMs: number; entry: { name: string; description: string } }>();

function readSkill(path: string): { name: string; description: string } | null {
  let mtimeMs: number;
  try {
    mtimeMs = statSync(path).mtimeMs;
  } catch {
    return null;
  }
  const hit = cache.get(path);
  if (hit && hit.mtimeMs === mtimeMs) return hit.entry;
  let text: string;
  try {
    text = readFileSync(path, "utf-8");
  } catch {
    return null;
  }
  const fm = parseFrontmatter(text);
  const folder = basename(resolve(path, ".."));
  const entry = {
    name: (fm.name ?? folder).trim(),
    description: clip(fm.description ?? ""),
  };
  cache.set(path, { mtimeMs, entry });
  return entry;
}

function skillIn(dir: string): { name: string; description: string } | null {
  const file = join(dir, "SKILL.md");
  return existsSync(file) ? readSkill(file) : null;
}

/** Every skill under one root: its direct subfolders, plus anything the manifest lists. */
function scanRoot(root: SkillRoot): SkillEntry[] {
  const found: SkillEntry[] = [];
  if (!root.exists) return found;
  let names: string[];
  try {
    names = readdirSync(root.path);
  } catch {
    return found;
  }
  const seen = new Set<string>();
  for (const name of names.sort()) {
    const dir = join(root.path, name);
    try {
      if (!statSync(dir).isDirectory()) continue;
    } catch {
      continue;
    }
    const skill = skillIn(dir);
    if (!skill) continue;
    seen.add(skill.name);
    found.push({
      id: `${root.source}:${skill.name}`,
      name: skill.name,
      description: skill.description,
      path: join(dir, "SKILL.md"),
      source: root.source,
    });
  }
  found.push(...scanManifest(root, seen));
  return found;
}

/**
 * OpenAgentic keeps a manifest whose paths are sometimes deeper than one folder
 * (`refenrece/skills/<name>`), so the manifest is read as a supplement to the
 * folder scan, never as the only source.
 */
function scanManifest(root: SkillRoot, seen: Set<string>): SkillEntry[] {
  const file = join(root.path, "SKILLS_MANIFEST.json");
  if (!existsSync(file)) return [];
  let parsed: any;
  try {
    parsed = JSON.parse(readFileSync(file, "utf-8"));
  } catch {
    return [];
  }
  const list = Array.isArray(parsed?.skills) ? parsed.skills : [];
  const out: SkillEntry[] = [];
  for (const item of list) {
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    const rel = typeof item?.path === "string" ? item.path.trim() : "";
    if (!name || !rel || seen.has(name)) continue;
    if (item?.hasSkillMd === false) continue;
    const dir = isAbsolute(rel) ? rel : normalize(join(root.path, rel));
    const skill = skillIn(dir);
    if (!skill) continue;
    seen.add(skill.name);
    out.push({
      id: `${root.source}:${skill.name}`,
      name: skill.name,
      description: skill.description,
      path: join(dir, "SKILL.md"),
      source: root.source,
    });
  }
  return out;
}

/**
 * Magpie's own record of what it installed, keyed by skill name: where the
 * skill came from ("owner/repo") and which agents it was written into. Read as
 * provenance only — the library folder is what decides what exists.
 */
function magpieOrigins(): Map<string, string> {
  const out = new Map<string, string>();
  const file = join(magpieHome(), "library.json");
  if (!existsSync(file)) return out;
  let parsed: any;
  try {
    parsed = JSON.parse(readFileSync(file, "utf-8"));
  } catch {
    return out;
  }
  const list = Array.isArray(parsed?.skills) ? parsed.skills : [];
  for (const item of list) {
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    const from = typeof item?.from === "string" ? item.from.trim() : "";
    if (name && from) out.set(name, from);
  }
  return out;
}

/**
 * The whole index for a repo, deduped by name. Nearest root wins, so a repo
 * that vendors its own copy of a skill keeps it, and Magpie's library wins over
 * the copies it wrote into each agent.
 */
export function listSkills(repoPath?: string): SkillEntry[] {
  const byName = new Map<string, SkillEntry>();
  for (const root of skillRoots(repoPath)) {
    for (const entry of scanRoot(root)) {
      if (!byName.has(entry.name)) byName.set(entry.name, entry);
    }
  }
  const origins = magpieOrigins();
  const skills = [...byName.values()].map((entry) => {
    const origin = origins.get(entry.name);
    return origin ? { ...entry, origin } : entry;
  });
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The roots that were searched, with how many skills each actually holds. The
 * count is per root, before dedup, so a client can say "Magpie 112, agents 112,
 * OpenAgentic 72" and let the user see where a list came from.
 */
export function listSkillRoots(repoPath?: string): SkillRoot[] {
  return skillRoots(repoPath).map((root) => ({
    ...root,
    count: scanRoot(root).length,
  }));
}

/**
 * Turns the ids a bot stores into entries the prompt can print. An id whose
 * skill has moved is reported as `missing` rather than dropped, so the agent
 * knows it was promised something and can say so.
 */
export function resolveSkills(ids: string[] | undefined, repoPath?: string): ResolvedSkill[] {
  const wanted = (ids ?? []).map((id) => id.trim()).filter(Boolean);
  if (!wanted.length) return [];
  const index = new Map(listSkills(repoPath).map((entry) => [entry.id, entry]));
  // A name alone (an id typed by hand, or a bot shared from another machine)
  // still resolves when exactly one root has that name.
  const byName = new Map<string, SkillEntry>();
  for (const entry of index.values()) if (!byName.has(entry.name)) byName.set(entry.name, entry);

  const out: ResolvedSkill[] = [];
  const seen = new Set<string>();
  for (const id of wanted) {
    const entry = index.get(id) ?? byName.get(id.replace(/^[^:]+:/, ""));
    const key = entry?.id ?? id;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!entry) {
      out.push({ id, name: id.replace(/^[^:]+:/, ""), description: "", path: "", missing: true });
      continue;
    }
    const missing = !existsSync(entry.path);
    out.push({ id: entry.id, name: entry.name, description: entry.description, path: entry.path, missing });
  }
  return out;
}
