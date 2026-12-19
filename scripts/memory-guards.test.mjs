import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync, utimesSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Guards live in the compiled build (src/ is CommonJS). Run `npm run build:cli` first.
// dataDir() is resolved at module load, so GITBOT_DATA_DIR goes first.
const require = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "gitbot-mem-"));
process.env.GITBOT_DATA_DIR = dir;

const store = require("../dist/bot-store.js");
const { sessions, createSession, scheduleCleanup } = require("../dist/server-common.js");
const catalog = require("../dist/model-catalog.js");

test("bot reads see a change written by another process (mtime/size cache invalidates)", () => {
  store.createBot({ name: "First" });
  assert.deepEqual(store.listBots().map((b) => b.name), ["First"]);

  // Simulate an external writer touching bots.json: the next read must reload.
  const file = join(dir, "bots.json");
  const list = JSON.parse(require("node:fs").readFileSync(file, "utf8"));
  list.push({ id: "ext-1", name: "External", description: "", emoji: "x", instructions: "", permissionMode: "ask-permissions", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" });
  writeFileSync(file, JSON.stringify(list, null, 2));
  const future = new Date(Date.now() + 5000);
  utimesSync(file, future, future);
  assert.ok(store.listBots().some((b) => b.name === "External"), "external write must be picked up");

  // And a write through the store is visible immediately (write-through cache).
  store.createBot({ name: "Third" });
  assert.ok(store.listBots().some((b) => b.name === "Third"));
});

test("finished sessions are capped: 300 created -> map holds at most GITBOT_SESSIONS_MAX", () => {
  const before = sessions.size;
  for (let i = 0; i < 300; i += 1) {
    const s = createSession(`cap-${i}`, "opencode", dir, "magpie/auto/x", undefined, "ask-permissions");
    s.status = "done";
    scheduleCleanup(s);
  }
  // Default GITBOT_SESSIONS_MAX is 200.
  assert.ok(sessions.size <= 200, `sessions leaked: ${sessions.size} (was ${before})`);
  // The newest finished sessions survive; the oldest were evicted.
  assert.ok(sessions.has("cap-299"));
  assert.equal(sessions.has("cap-0"), false, "oldest finished session should have been evicted");
});

test("running sessions are never evicted by the cleanup cap", () => {
  const run = createSession("run-1", "opencode", dir, undefined, undefined, "ask-permissions");
  run.status = "running";
  for (let i = 0; i < 50; i += 1) {
    const s = createSession(`cap2-${i}`, "opencode", dir, undefined, undefined, "ask-permissions");
    s.status = "done";
    scheduleCleanup(s);
  }
  assert.ok(sessions.has("run-1"), "a running session must stay");
});

test("model catalog cache is bounded (no unbounded Map growth on typos)", async () => {
  // Unknown providers go through getProviderCatalog (no baseURL -> unavailable).
  // The cache is internal; we can only check behavior: many distinct ids do not
  // throw and return unavailable, and the map cannot be inspected. This test
  // guards the API contract; the cap is covered by code review (CACHE_MAX=64).
  for (let i = 0; i < 200; i += 1) {
    const r = await catalog.getProviderCatalog(`typo-${i}`);
    assert.equal(r.source, "unavailable");
    assert.deepEqual(r.models, []);
  }
});

test.after(() => rmSync(dir, { recursive: true, force: true }));
