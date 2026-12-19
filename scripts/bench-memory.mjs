// GIT-245 — memory/load profile for the server's hot paths (2c/4GB VM).
// Run after `npm run build:cli`:  node scripts/bench-memory.mjs
// Uses a throwaway data dir so it never touches the real .gitbot/.
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "gitbot-bench-"));
process.env.GITBOT_DATA_DIR = dir;
process.env.GITBOT_OPENCODE_URL = "http://127.0.0.1:9"; // nothing listens: catalog falls back fast

const { handleBotRoutes } = require("../dist/bot-routes.js");
const { sessions, createSession } = require("../dist/server-common.js");
const store = require("../dist/bot-store.js");

function mb(n) { return (n / 1024 / 1024).toFixed(2); }
function snap(label) {
  if (global.gc) global.gc();
  const m = process.memoryUsage();
  return { label, rss: m.rss, heapUsed: m.heapUsed, heapTotal: m.heapTotal, external: m.external };
}
function row(s) {
  return `${s.label.padEnd(34)} rss=${mb(s.rss)}MB  heapUsed=${mb(s.heapUsed)}MB  heapTotal=${mb(s.heapTotal)}MB  external=${mb(s.external)}MB`;
}

function fakeReq({ method = "GET", url = "/", body } = {}) {
  return {
    method, url, headers: {},
    on(event, fn) { if (event === "data" && body !== undefined) fn(Buffer.from(JSON.stringify(body))); if (event === "end") fn(); return this; },
  };
}
function fakeRes() {
  const r = { headersSent: false, writableEnded: false, chunks: [],
    writeHead() { r.headersSent = true; }, write(c) { r.chunks.push(c); }, end(c) { if (c !== undefined) r.chunks.push(c); r.writableEnded = true; } };
  return r;
}
async function call(method, url, body) {
  const res = fakeRes();
  await handleBotRoutes(fakeReq({ method, url, body }), res, dir);
  return res;
}

const N = Number(process.argv[2] ?? 2000);
const out = [];
out.push(row(snap("baseline (after load)")));

// Seed some data so reads are not trivial.
for (let i = 0; i < 50; i += 1) {
  store.createBot({ name: `Bot ${i}`, instructions: "x".repeat(200), description: "d".repeat(80), agent: "opencode", permissionMode: "ask-permissions" });
}
out.push(row(snap("after 50 bots")));

// Hot 1: list bots (reads + merges bots.json + models.local.json every call).
for (let i = 0; i < N; i += 1) await call("GET", "/bots");
out.push(row(snap(`after ${N}x GET /bots`)));

// Hot 2: list threads.
for (let i = 0; i < N; i += 1) await call("GET", "/threads");
out.push(row(snap(`after ${N}x GET /threads`)));

// Hot 3: providers catalog (offline fallback path).
for (let i = 0; i < 50; i += 1) await call("GET", "/providers/catalog");
out.push(row(snap("after 50x GET /providers/catalog")));

// Hot 4: models catalog for a provider (unknown -> fast unavailable).
for (let i = 0; i < 200; i += 1) await call("GET", "/models/catalog?provider=bench-nope");
out.push(row(snap("after 200x GET /models/catalog")));

// Hot 5: sessions created and finished. Before GIT-245 every finished session
// stayed in memory forever; now scheduleCleanup() drops them after the idle TTL
// and SESSIONS_MAX caps the map.
const { scheduleCleanup } = require("../dist/server-common.js");
const before = sessions.size;
for (let i = 0; i < 300; i += 1) {
  const s = createSession(`bench-${i}`, "opencode", dir, "magpie/auto/x", undefined, "ask-permissions");
  s.events.push({ seq: 1, type: "user_prompt", data: { prompt: "p".repeat(2000) } });
  s.events.push({ seq: 2, type: "assistant", data: { text: "a".repeat(4000) } });
  s.status = "done";
  scheduleCleanup(s); // caps at GITBOT_SESSIONS_MAX (default 200)
}
out.push(row(snap(`after 300 finished sessions (size ${before}->${sessions.size}, capped)`)));

console.log(out.join("\n"));
rmSync(dir, { recursive: true, force: true });
