import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";

// Guards live in the compiled build (src/ is CommonJS). Run `npm run build:cli` first.
const require = createRequire(import.meta.url);
if (!existsSync(new URL("../dist/provider-presets.js", import.meta.url))) {
  throw new Error("dist/provider-presets.js is missing — run npm run build:cli first");
}
const { PRESET_IDS, FALLBACK_PRESETS, shapePresets, getProviderPresets } = require("../dist/provider-presets.js");

test("shapePresets returns curated ids in preset order, without apiKey, deduped", () => {
  // models.dev-shaped source for a few ids, a duplicate via casing, and a
  // provider with apiKey/options that must never leak.
  const source = {
    openai: {
      id: "openai",
      name: "OpenAI",
      env: ["OPENAI_API_KEY"],
      apiKey: "sk-should-never-leak",
      options: { apiKey: "sk-should-never-leak" },
    },
    anthropic: { name: "Anthropic", env: ["ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY"] },
    openrouter: { name: "OpenRouter", api: "https://openrouter.ai/api/v1", env: ["OPENROUTER_API_KEY"] },
    "not-a-preset": { name: "Should be dropped" },
  };
  const list = shapePresets(source);
  const ids = list.map((p) => p.id);
  // Curated ids only, in PRESET_IDS order, and no duplicates.
  assert.deepEqual(ids, PRESET_IDS.filter((id) => ["openai", "anthropic", "openrouter"].includes(id)));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.includes("not-a-preset"), false);
  const text = JSON.stringify(list);
  assert.equal(text.includes("sk-should-never-leak"), false, "no apiKey in the output");
  assert.equal(/apiKey/i.test(text), false, "no apiKey field at all");
  // Dedup of env entries too.
  const anthropic = list.find((p) => p.id === "anthropic");
  assert.deepEqual(anthropic.env, ["ANTHROPIC_API_KEY"]);
  // baseURL comes from `api`, label from `name`.
  assert.deepEqual(list.find((p) => p.id === "openrouter"), {
    id: "openrouter",
    label: "OpenRouter",
    baseURL: "https://openrouter.ai/api/v1",
    env: ["OPENROUTER_API_KEY"],
  });
});

test("offline fallback exists and covers the curated top providers", () => {
  const ids = FALLBACK_PRESETS.map((p) => p.id);
  assert.ok(FALLBACK_PRESETS.length >= 15, `expected ~15-20 presets, got ${FALLBACK_PRESETS.length}`);
  for (const want of ["anthropic", "openai", "google", "openrouter", "deepseek", "groq", "xai", "mistral", "ollama-cloud"]) {
    assert.ok(ids.includes(want), `fallback missing ${want}`);
  }
  assert.equal(new Set(ids).size, ids.length, "no duplicate ids in the fallback");
  assert.equal(JSON.stringify(FALLBACK_PRESETS).includes("apiKey"), false);
});

test("getProviderPresets never throws and returns a non-empty list (live or fallback)", async () => {
  // Runs against the real network when present; offline it must still resolve
  // with the embedded fallback within the 2s timeout.
  const list = await getProviderPresets();
  assert.ok(Array.isArray(list) && list.length >= 15);
  assert.equal(JSON.stringify(list).includes("apiKey"), false);
  const ids = list.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, "deduped ids");
});
