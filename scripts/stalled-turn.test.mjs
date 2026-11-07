import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";

// shouldAbortStalledTurn lives in the compiled build (src/ is CommonJS).
const require = createRequire(import.meta.url);
if (!existsSync(new URL("../dist/start-opencode.js", import.meta.url))) {
  throw new Error("dist/start-opencode.js is missing — run npm run build:cli first");
}
const { shouldAbortStalledTurn, BUSY_STALL_MS } = require("../dist/start-opencode.js");

const HOUR = 60 * 60_000;
const store = (over = {}) => ({
  gitbotId: "bot-1",
  sdkSessionId: "ses_x",
  agent: "opencode",
  status: "running",
  turnStartedAt: 0,
  ...over,
});
const now = HOUR; // fixed clock: lastActivity (turnStartedAt=0) is exactly 1h old

test("an OpenCode busy session that went silent past the stall window is aborted", () => {
  assert.equal(BUSY_STALL_MS, 20 * 60_000);
  // QA BUG-10 case: OpenCode reported busy for hours; no event since turn start.
  assert.equal(shouldAbortStalledTurn(store(), { type: "busy" }, now), true);
});

test("a busy session inside the stall window is left alone", () => {
  const young = store({ turnStartedAt: now - 5 * 60_000 });
  assert.equal(shouldAbortStalledTurn(young, { type: "busy" }, now), false);
});

test("a busy session with recent events is real work, not a hang", () => {
  const active = store({ turnStartedAt: now - 4 * HOUR, lastEventAt: now - 2 * 60_000 });
  assert.equal(shouldAbortStalledTurn(active, { type: "busy" }, now), false);
});

test("idle and retry statuses are handled by their own paths, never the stall guard", () => {
  assert.equal(shouldAbortStalledTurn(store(), { type: "idle" }, now), false);
  assert.equal(shouldAbortStalledTurn(store(), { type: "retry", attempt: 3 }, now), false);
  assert.equal(shouldAbortStalledTurn(store(), undefined, now), false);
});

test("a session mid-recovery (retry being broken) is never stall-aborted", () => {
  const recovering = store({ recoverUntil: now + 5 * 60_000, turnStartedAt: now - 4 * HOUR });
  assert.equal(shouldAbortStalledTurn(recovering, { type: "busy" }, now), false);
});

test("non-opencode stores and finished turns are out of scope", () => {
  assert.equal(shouldAbortStalledTurn(store({ agent: "claude-code" }), { type: "busy" }, now), false);
  assert.equal(shouldAbortStalledTurn(store({ status: "done" }), { type: "busy" }, now), false);
});
