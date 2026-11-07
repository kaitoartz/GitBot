import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";

// shouldAbortStalledTurn lives in the compiled build (src/ is CommonJS).
const require = createRequire(import.meta.url);
if (!existsSync(new URL("../dist/start-opencode.js", import.meta.url))) {
  throw new Error("dist/start-opencode.js is missing — run npm run build:cli first");
}
const { shouldAbortStalledTurn, isDegenerateOutput, BUSY_STALL_MS } = require("../dist/start-opencode.js");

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

// --- degenerate output (Frontend BUG-10 case: DeepSeek echoing the scaffold) ---

const junk = Array(120).fill("<result> </result>").join("  ");
const scaffoldRe = /<result>\s*<\/result>/g;

test("a pile of empty result scaffolds with nothing else is degenerate", () => {
  assert.equal(isDegenerateOutput(junk), true);
  // The Frontend BUG-10 turn: 300 junk tags plus a one-line closing note.
  // Junk dominates, so the note does not rescue it — this IS the degenerate case.
  assert.equal(isDegenerateOutput(junk + "\n\nDone. BUG-10 complete."), true);
});

test("real prose that merely mentions the tag is not degenerate", () => {
  const prose = "The tool result is wrapped in <result></result>; " +
    "it repeats below.\n\n" + "Real analysis here. ".repeat(40) + Array(20).fill("[see result]").join(" ");
  // few enough scaffolds that it stays under the threshold
  assert.match(prose, /real analysis/i);
  assert.equal(isDegenerateOutput(prose), false);
});

test("under 15 scaffolds it is never degenerate, even if empty", () => {
  const few = Array(14).fill("<result></result>").join(" ");
  assert.equal(isDegenerateOutput(few), false);
});

test("empty text is not degenerate", () => {
  assert.equal(isDegenerateOutput(""), false);
});
