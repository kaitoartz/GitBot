import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Guards live in the compiled build (src/ is CommonJS). Run `npm run build:cli` first.
const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const file of ["dist/model-catalog.js", "dist/bot-prompt.js"]) {
  if (!existsSync(join(root, file))) {
    throw new Error(`${file} is missing — run npm run build:cli first`);
  }
}
const { isFreeModelID } = require("../dist/model-catalog.js");
const { botSystemPrompt } = require("../dist/bot-prompt.js");

test("isFreeModelID recognizes :free, -free and /free markers", () => {
  assert.equal(isFreeModelID("auto/nemotron-3.5-super-vl:free"), true);
  assert.equal(isFreeModelID("opencode-zen/mimo-v2.6-flash-free"), true);
  assert.equal(isFreeModelID("opencode-zen/deepseek-v4.1-flash-free"), true);
  assert.equal(isFreeModelID("openrouter/free"), true);
  assert.equal(isFreeModelID("free/model"), true);
});

test("isFreeModelID rejects non-free models and similar words", () => {
  assert.equal(isFreeModelID("claude-sonnet-4-6"), false);
  assert.equal(isFreeModelID("big-pickle"), false);
  assert.equal(isFreeModelID("freedom/chat"), false);
  assert.equal(isFreeModelID("opencode-zen/mimo-v2.6-flash"), false);
});

test("bootstrap default preset and team-webapp.json agree on Gamaflow + team-bootstrap", () => {
  const bootstrap = readFileSync(join(root, "src", "bootstrap.ts"), "utf8");
  const preset = JSON.parse(
    readFileSync(join(root, "scripts", "presets", "team-webapp.json"), "utf8"),
  );

  for (const text of [bootstrap, preset.context]) {
    assert.match(text, /Gamaflow MCP/);
    assert.match(text, /PROJECT_SYNC\.md/);
  }

  const orchestrator = preset.bots.find((b) => b.name === "Orquestador");
  assert.ok(orchestrator, "Orquestador bot exists in preset");
  assert.match(orchestrator.instructions, /team-bootstrap\.md/);
  assert.match(orchestrator.instructions, /Gamaflow MCP/);
  assert.match(orchestrator.instructions, /PROJECT_SYNC\.md/);

  const planner = preset.bots.find((b) => b.name === "Planeador");
  assert.ok(planner, "Planeador bot exists in preset");
  assert.match(planner.instructions, /Gamaflow MCP/);

  for (const bot of [orchestrator, planner]) {
    assert.match(bot.instructions, /PROHIBIDO|Prohibido|prohibido/);
    assert.match(bot.instructions, /PROJECT_SYNC\.md/);
  }
});

test("botSystemPrompt keeps custom instructions and the unavailable-skill rule", () => {
  const custom = "Custom job marker: 9f3a-keep-me.";
  const prompt = botSystemPrompt({
    id: "b-test",
    name: "Orquestador",
    instructions: custom,
    skills: [
      { id: "x:ghost", name: "ghost", description: "", path: "", missing: true },
      {
        id: "magpie:ponytail",
        name: "ponytail",
        description: "lazy senior",
        path: "C:/skills/ponytail/SKILL.md",
        missing: false,
      },
    ],
  });
  assert.match(prompt, /Custom job marker: 9f3a-keep-me\./);
  assert.match(prompt, /never claim you consulted or followed it/i);
  assert.match(prompt, /ghost/);
  assert.match(prompt, /unavailable/i);
});
