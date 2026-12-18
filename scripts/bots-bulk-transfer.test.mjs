import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Guards live in the compiled build (src/ is CommonJS). Run `npm run build:cli` first.
// dataDir() is resolved at module load, so GITBOT_DATA_DIR goes first.
const require = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "gitbot-export-"));
process.env.GITBOT_DATA_DIR = dir;

const { handleBotRoutes } = require("../dist/bot-routes.js");
const store = require("../dist/bot-store.js");

function fakeReq({ method = "GET", url = "/", body } = {}) {
  return {
    method,
    url,
    headers: {},
    on(event, fn) {
      if (event === "data" && body !== undefined) fn(Buffer.from(JSON.stringify(body)));
      if (event === "end") fn();
      return this;
    },
  };
}
function fakeRes() {
  const r = {
    headersSent: false,
    writableEnded: false,
    status: 0,
    headers: {},
    chunks: [],
    writeHead(status, headers = {}) { r.status = status; r.headers = headers; r.headersSent = true; },
    write(chunk) { r.chunks.push(chunk); },
    end(chunk) { if (chunk !== undefined) r.chunks.push(chunk); r.writableEnded = true; },
    get body() { return r.chunks.join(""); },
    get json() { try { return JSON.parse(r.body); } catch { return null; } },
  };
  return r;
}

async function call(method, url, body) {
  const res = fakeRes();
  const handled = await handleBotRoutes(fakeReq({ method, url, body }), res, dir);
  return { handled, res };
}

test("export returns portable payloads only (no machine-local state)", async () => {
  store.createBot({
    name: "Alpha",
    description: "first",
    instructions: "do a",
    agent: "opencode",
    permissionMode: "ask-permissions",
    allowedTools: ["Bash"],
    model: "magpie/auto/x",
    repoPath: "C:/some/where",
    setupInstructions: "install ffmpeg",
  });
  store.createBot({ name: "Beta", instructions: "do b", temperature: 0.2, tools: { write: false } });

  const all = await call("GET", "/bots/export");
  assert.equal(all.handled, true);
  assert.equal(all.res.status, 200);
  assert.equal(all.res.json.version, 1);
  const names = all.res.json.bots.map((b) => b.name).sort();
  assert.deepEqual(names, ["Alpha", "Beta"]);
  for (const b of all.res.json.bots) {
    for (const forbidden of ["id", "repoPath", "setupStatus", "setupThreadId", "model", "createdAt", "updatedAt"]) {
      assert.equal(forbidden in b, false, `export must not contain ${forbidden}`);
    }
  }
  const alpha = all.res.json.bots.find((b) => b.name === "Alpha");
  assert.deepEqual(alpha.allowedTools, ["Bash"]);
  assert.equal(alpha.setupInstructions, "install ffmpeg");
  const beta = all.res.json.bots.find((b) => b.name === "Beta");
  assert.equal(beta.temperature, 0.2);
  assert.deepEqual(beta.tools, { write: false });

  // ?ids narrows the export.
  const one = await call("GET", `/bots/export?ids=${store.listBots().find((b) => b.name === "Beta").id}`);
  assert.deepEqual(one.res.json.bots.map((b) => b.name), ["Beta"]);
});

test("import creates, skips or overwrites idempotently by name", async () => {
  const bundle = {
    version: 1,
    bots: [
      { name: "Alpha", description: "from bundle", instructions: "new a", agent: "opencode" },
      { name: "Gamma", description: "fresh", instructions: "do g" },
    ],
  };

  // skip (default): Alpha exists -> skipped; Gamma -> created.
  const skip = await call("POST", "/bots/import", { ...bundle, mode: "skip" });
  assert.equal(skip.res.status, 200);
  assert.deepEqual(skip.res.json, { created: 1, updated: 0, skipped: 1 });
  assert.equal(store.listBots().find((b) => b.name === "Alpha").description, "first", "skip leaves Alpha untouched");
  assert.ok(store.listBots().some((b) => b.name === "Gamma"));

  // Re-run skip: nothing changes (idempotent).
  const again = await call("POST", "/bots/import", { ...bundle, mode: "skip" });
  assert.deepEqual(again.res.json, { created: 0, updated: 0, skipped: 2 });

  // overwrite: Alpha updated in place, Gamma updated too.
  const over = await call("POST", "/bots/import", { ...bundle, mode: "overwrite" });
  assert.deepEqual(over.res.json, { created: 0, updated: 2, skipped: 0 });
  assert.equal(store.listBots().find((b) => b.name === "Alpha").description, "from bundle");
  // Case-insensitive name match: "ALPHA" is the same bot, not a new twin.
  const ci = await call("POST", "/bots/import", { version: 1, mode: "overwrite", bots: [{ name: "ALPHA", description: "ci" }] });
  assert.deepEqual(ci.res.json, { created: 0, updated: 1, skipped: 0 });
  assert.equal(store.listBots().filter((b) => b.name.toLowerCase() === "alpha").length, 1);
});

test("fail-closed: one invalid payload rejects the bundle and writes nothing", async () => {
  const before = store.listBots().length;
  const bad = await call("POST", "/bots/import", {
    version: 1,
    bots: [{ name: "ValidOne", instructions: "ok" }, { name: "" }],
  });
  assert.equal(bad.res.status, 400);
  assert.match(bad.res.json?.error ?? bad.res.body, /bots\[1\]/);
  assert.equal(store.listBots().length, before, "no bot written on a failed bundle");
  assert.equal(store.listBots().some((b) => b.name === "ValidOne"), false);

  // Wrong shape / version.
  const v = await call("POST", "/bots/import", { version: 2, bots: [{ name: "X" }] });
  assert.equal(v.res.status, 400);
  const empty = await call("POST", "/bots/import", { version: 1, bots: [] });
  assert.equal(empty.res.status, 400);
  const notArr = await call("POST", "/bots/import", { version: 1, bots: "nope" });
  assert.equal(notArr.res.status, 400);
  // Bad agent / permissionMode / tools.
  for (const payload of [
    { name: "A", agent: "nope" },
    { name: "A", permissionMode: "wild" },
    { name: "A", tools: { write: "yes" } },
    { name: "A", temperature: 9 },
  ]) {
    const r = await call("POST", "/bots/import", { version: 1, bots: [payload] });
    assert.equal(r.res.status, 400, JSON.stringify(payload));
  }
});

test.after(() => rmSync(dir, { recursive: true, force: true }));
