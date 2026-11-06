// Proves the registry has no manual refresh step: a skill that appears, changes
// or disappears in the workspace is reflected by the very next call.
// Run: node_modules/.bin/tsx scripts/smoke-skills-live.mjs
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listSkills } from "../src/skills";

const repo = mkdtempSync(join(tmpdir(), "gitbot-skills-"));
const dir = join(repo, ".agents", "skills", "probe-skill");
const file = join(dir, "SKILL.md");

const ids = () => listSkills(repo).map((s) => s.id);
const say = (label, value) => console.log(`${label}: ${value}`);

say("empty workspace", ids().length);

mkdirSync(dir, { recursive: true });
writeFileSync(file, "---\nname: probe-skill\ndescription: first\n---\nbody\n", "utf-8");
say("after install", ids().join(", ") || "(none)");

writeFileSync(file, "---\nname: probe-skill\ndescription: second\n---\nbody\n", "utf-8");
say("after edit", listSkills(repo).map((s) => `${s.id} (${s.description})`).join(", ") || "(none)");

rmSync(dir, { recursive: true, force: true });
say("after uninstall", ids().join(", ") || "(none)");

rmSync(repo, { recursive: true, force: true });
