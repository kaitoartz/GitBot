// Prints the system prompt a bot with skills actually gets, plus the shape of
// one without them, so the "only the index is injected" contract is visible.
// Run: node_modules/.bin/tsx scripts/smoke-bot-prompt.mjs [repoPath]
import { botSystemPrompt } from "../src/bot-prompt";
import { resolveSkills, listSkills } from "../src/skills";

const repo = process.argv[2] ?? process.cwd();
const index = listSkills(repo);
const picked = index.slice(0, 3).map((s) => s.id);
const skills = resolveSkills([...picked, "ghost:not-there"], repo);

const withSkills = botSystemPrompt({
  id: "bot-1",
  name: "oa-qa",
  instructions: "Eres QA. Mides, no reescribes gameplay.",
  skills,
  temperature: 0.2,
});

const without = botSystemPrompt({
  id: "bot-2",
  name: "Plain",
  instructions: "Do the thing.",
});

console.log("=== bot with 3 skills + 1 missing ===");
console.log(withSkills);
console.log(`\n[prompt chars: ${withSkills.length}; skills index only, no SKILL.md body]`);
console.log("\n=== bot without skills (unchanged framing) ===");
console.log(without);
