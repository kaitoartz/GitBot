// Ad-hoc check for the skills registry and the agent-definition reader.
// Run: node_modules/.bin/tsx scripts/smoke-skills.mjs
import { listSkills, resolveSkills } from "../src/skills";
import { listAgentDefinitions, readAgentDefinition } from "../src/agent-defs";

const repo = process.argv[2] ?? process.cwd();

const skills = listSkills(repo);
console.log(`skills in ${repo}:`, skills.length);
for (const s of skills.slice(0, 3)) console.log("  ", s.id, "|", s.description.slice(0, 60));

const home = listSkills();
console.log("skills from home roots:", home.length, "first:", home[0]?.id);

const ids = [skills[0]?.id, home[0]?.id, "nope:missing-skill"].filter(Boolean);
console.log("resolved:", resolveSkills(ids, repo).map((r) => ({ name: r.name, missing: r.missing })));

const defs = listAgentDefinitions();
console.log("agent definitions:", defs.length);
for (const d of defs) console.log("  ", d.name, "| temp:", d.temperature, "| tools:", JSON.stringify(d.tools), "| model:", d.model);

const qa = readAgentDefinition("oa-qa");
console.log("oa-qa:", { temperature: qa?.temperature, tools: qa?.tools, model: qa?.model });
console.log("oa-qa description:", qa?.description);
console.log("oa-qa body head:", qa?.instructions.split("\n").slice(0, 2).join(" / "));
