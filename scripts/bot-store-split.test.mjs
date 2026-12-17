import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "gitbot-split-"));
process.env.GITBOT_DATA_DIR = dir;

// Fresh clean .gitbot/bots.json: only portable fields (like a cloned repo).
writeFileSync(
  join(dir, "bots.json"),
  JSON.stringify([
    { id: "b1", name: "Zip", description: "", emoji: "🤖", instructions: "do", permissionMode: "ask-permissions", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    // Legacy bot that still carries the local fields inline (pre-split).
    { id: "b2", name: "Zap", description: "", emoji: "🤖", instructions: "do", model: "legacy/model", repoPath: "/legacy/path", permissionMode: "ask-permissions", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
  ], null, 2),
);

const store = require("../dist/bot-store.js");

test.after(() => rmSync(dir, { recursive: true, force: true }));

test(".gitbot/.gitignore is auto-generated with the machine-local list", () => {
  const p = join(dir, ".gitignore");
  assert.ok(existsSync(p));
  const text = readFileSync(p, "utf8");
  for (const entry of ["threads.json", "routing-groups.json", "routing-ledger.json", "server.lock", "opencode-v1-data/", "models.local.json", "keys.enc", "magpie-probe.json", "magpie-models.json", "MAGPIE-MODELS.md"]) {
    assert.ok(text.split(/\r?\n/).includes(entry), `missing ${entry}`);
  }
});

test("legacy inline local fields still read (fallback)", () => {
  const zap = store.getBot("b2");
  assert.equal(zap.model, "legacy/model");
  assert.equal(zap.repoPath, "/legacy/path");
});

test("assigning a model per bot keeps bots.json portable and writes models.local.json", () => {
  store.updateBot("b1", { model: "my/pro-model" });
  // bots.json stays clean
  const onDisk = JSON.parse(readFileSync(join(dir, "bots.json"), "utf8"));
  for (const bot of onDisk) {
    for (const k of ["model", "repoPath", "setupStatus", "setupThreadId"]) {
      assert.equal(k in bot, false, `bots.json must not contain ${k}`);
    }
  }
  const local = JSON.parse(readFileSync(join(dir, "models.local.json"), "utf8"));
  assert.equal(local.bots.b1.model, "my/pro-model");
  assert.equal(store.getBot("b1").model, "my/pro-model");
  // legacy inline values migrated to the local file survive the rewrite
  assert.equal(store.getBot("b2").model, "legacy/model");
  // portable projection has no model anywhere
  for (const bot of store.listPortableBots()) assert.equal("model" in bot, false);
});

test("clearing a model drops the override", () => {
  store.updateBot("b1", { model: undefined });
  assert.equal(store.getBot("b1").model, undefined);
  assert.equal("b1" in JSON.parse(readFileSync(join(dir, "models.local.json"), "utf8")).bots, false);
});
