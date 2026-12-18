import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Guards live in the compiled build. Run `npm run build:cli` first.
// dataDir() is resolved at module load, so GITBOT_DATA_DIR goes first.
const require = createRequire(import.meta.url);
const dataDir = mkdtempSync(join(tmpdir(), "gitbot-usrv-"));
process.env.GITBOT_DATA_DIR = dataDir;
process.env.MASTER_KEY = "test-master-" + "z".repeat(30);
// A local machine may already have its own opencode on 4096; move the shared
// server out of the way so the test owns every port it talks to.
const SHARED_PORT = 4095;
process.env.GITBOT_OPENCODE_URL = `http://127.0.0.1:${SHARED_PORT}`;

const keys = require("../dist/user-keys.js");
const { getOpencodeClientForDir } = require("../dist/start-opencode.js");
// initAgent() loads the SDK (createOpencodeClient) without spawning anything,
// because the user ports the mock below seeds already answer.
const { initAgent } = require("../dist/start-opencode.js");

// Same derivation as src/start-opencode.ts: two distinct gh ids, two ports.
const portOf = (id) => 4100 + (createHash("sha256").update(String(id)).digest().readUInt32BE(0) % 1000);
const A = "101";
const B = "202";
const SECRET_A = "{{API_KEY_a1b2c3d4}}";
const SECRET_B = "{{API_KEY_e5f6g7h8}}";

// One fake opencode serve per user, each recording every request it receives.
function startFake(port, hits) {
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      hits.push({ method: req.method, url: req.url, body: raw });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/config") return res.end("{}");
      if (req.url === "/config/providers") return res.end(JSON.stringify({ providers: [] }));
      if (req.url === "/global/health") return res.end(JSON.stringify({ version: "1.19.3" }));
      res.end("{}");
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

test("two users get two distinct opencode servers; A's key never reaches B's", async () => {
  // Distinct ports for distinct gh ids (no collision in this test).
  assert.notEqual(portOf(A), portOf(B), "test expects two different stable ports");
  keys.writeUserKeys(dataDir, A, { openai: SECRET_A }, process.env);
  keys.writeUserKeys(dataDir, B, { openai: SECRET_B }, process.env);

  const hitsA = [];
  const hitsB = [];
  const srvA = await startFake(portOf(A), hitsA);
  const srvB = await startFake(portOf(B), hitsB);
  // The shared server port also answers so initAgent() does not spawn or wait.
  const srvShared = await startFake(SHARED_PORT, []);
  try {
    await initAgent();
    const clientA = await getOpencodeClientForDir("", A);
    const clientB = await getOpencodeClientForDir("", B);
    assert.notEqual(clientA, clientB, "each user gets their own client");

    // Each server received ONLY its own user's auth PUT.
    const putA = hitsA.filter((h) => h.method === "PUT");
    const putB = hitsB.filter((h) => h.method === "PUT");
    assert.deepEqual(putA.map((h) => h.url), ["/auth/openai"]);
    assert.deepEqual(putB.map((h) => h.url), ["/auth/openai"]);
    assert.ok(putA[0].body.includes(SECRET_A), "A's key goes to A's server");
    assert.ok(putB[0].body.includes(SECRET_B), "B's key goes to B's server");
    assert.equal(JSON.stringify(hitsB).includes(SECRET_A), false, "A's key must NEVER reach B's server");
    assert.equal(JSON.stringify(hitsA).includes(SECRET_B), false, "B's key must NEVER reach A's server");
  } finally {
    for (const s of [srvA, srvB, srvShared]) s.close();
  }
});



test("calling getUserClient twice re-applies the key (server restart case)", async () => {
  keys.writeUserKeys(dataDir, A, { openai: SECRET_A }, process.env);
  const hitsA = [];
  const srvA = await startFake(portOf(A), hitsA);
  const srvShared = await startFake(SHARED_PORT, []);
  try {
    await initAgent();
    const first = await getOpencodeClientForDir("", A);
    const second = await getOpencodeClientForDir("", A);
    assert.equal(first, second, "the cached client is reused");
    const puts = hitsA.filter((h) => h.method === "PUT" && h.url === "/auth/openai");
    assert.equal(puts.length, 2, "the key is re-applied on the second call too");
    assert.ok(puts.every((h) => h.body.includes(SECRET_A)), "both PUTs carry A's key");
  } finally {
    for (const s of [srvA, srvShared]) s.close();
  }
});

test.after(() => { rmSync(dataDir, { recursive: true, force: true }); setTimeout(() => process.exit(0), 50); });
