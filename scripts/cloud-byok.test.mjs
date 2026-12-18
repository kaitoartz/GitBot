import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Guards live in the compiled build (src/ is CommonJS). Run `npm run build:cli` first.
const require = createRequire(import.meta.url);
// dataDir() is resolved at module load from GITBOT_DATA_DIR, so point it at a
// throwaway folder before any dist module is required.
const dataDir = mkdtempSync(join(tmpdir(), "gitbot-keysdata-"));
process.env.GITBOT_DATA_DIR = dataDir;
const { readCloudConfig, handleCloudRoutes, ghUserId } = require("../dist/cloud-auth.js");
const resolvedDataDir = require("../dist/bot-store.js").dataDir();
const keys = require("../dist/user-keys.js");

const MASTER = "test-master-key-" + "x".repeat(40);

function fakeReq({ method = "GET", url = "/", headers = {}, body } = {}) {
  return {
    method,
    url,
    headers,
    on(event, fn) {
      if (event === "data" && body !== undefined) fn(Buffer.from(JSON.stringify(body)));
      if (event === "end") fn();
      return this;
    },
  };
}
function fakeRes() {
  return {
    headersSent: false,
    writableEnded: false,
    status: 0,
    headers: {},
    chunks: [],
    writeHead(status, headers = {}) { this.status = status; this.headers = headers; this.headersSent = true; },
    write(chunk) { this.chunks.push(chunk); },
    end(chunk) { if (chunk !== undefined) this.chunks.push(chunk); this.writableEnded = true; },
    get body() { return this.chunks.join(""); },
    get json() { try { return JSON.parse(this.body); } catch { return null; } },
  };
}

const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));

function startMockGithub() {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://127.0.0.1");
      const ok = (payload) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(payload)); };
      if (req.method === "POST" && url.pathname === "/login/oauth/access_token") return ok({ access_token: "gho_test_token" });
      if (url.pathname === "/user") return ok({ login: "AllowedUser", id: 7, avatar_url: "" });
      ok({});
    });
  });
  return server;
}

async function login(cfg) {
  const start = fakeRes();
  await handleCloudRoutes(fakeReq({ url: "/auth/github", headers: { host: "gitbot.test" } }), start, process.cwd(), cfg);
  const state = new URL(start.headers.Location).searchParams.get("state");
  const cb = fakeRes();
  await handleCloudRoutes(
    fakeReq({ url: `/auth/github/callback?code=good&state=${encodeURIComponent(state)}`, headers: { cookie: `gitbot_oauth_state=${encodeURIComponent(state)}` } }),
    cb,
    process.cwd(),
    cfg,
  );
  const pair = cb.headers["Set-Cookie"].find((c) => c.startsWith("gitbot_session="));
  return pair.match(/gitbot_session=([^;]+)/)[1];
}

const SECRET_KEY = "sk-test-SUPER-SECRET-value-1234567890";

test("user-keys: seal/open roundtrip, ciphertext hides the key, wrong master fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "gitbot-keys-"));
  try {
    const env = { MASTER_KEY: MASTER };
    keys.writeUserKeys(dir, "7", { openai: SECRET_KEY, anthropic: "sk-ant-other" }, env);
    const file = join(dir, "users", "7", "keys.enc");
    const blob = readFileSync(file);
    assert.equal(blob.toString("utf8").includes(SECRET_KEY), false, "plaintext key must never be on disk");
    assert.deepEqual(keys.readUserKeys(dir, "7", env), { openai: SECRET_KEY, anthropic: "sk-ant-other" });
    assert.deepEqual(keys.listUserKeyProviders(dir, "7", env), ["anthropic", "openai"]);
    // Wrong master and tampering both fail closed (null), never throw keys out.
    assert.equal(keys.readUserKeys(dir, "7", { MASTER_KEY: "wrong-master" }), null);
    const bad = Buffer.from(blob);
    bad[bad.length - 1] ^= 0xff;
    require("node:fs").writeFileSync(file, bad);
    assert.equal(keys.readUserKeys(dir, "7", env), null);
    // Rotating one provider keeps the others.
    keys.writeUserKeys(dir, "7", { openai: "sk-new" }, env);
    keys.writeUserKeys(dir, "7", { anthropic: "sk-ant-other" }, env);
    assert.deepEqual(keys.mergeUserKeys(dir, "7", { openai: "sk-new" }, env), ["anthropic", "openai"]);
    assert.deepEqual(keys.readUserKeys(dir, "7", env), { openai: "sk-new", anthropic: "sk-ant-other" });
    // Path traversal is rejected, not normalized away.
    assert.throws(() => keys.writeUserKeys(dir, "../escape", { openai: "x" }, env));
    // No MASTER_KEY: fail closed, nothing written.
    assert.throws(() => keys.writeUserKeys(dir, "8", { openai: "x" }, {}), /MASTER_KEY/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("POST /cloud/keys is write-only: key never comes back, GET lists provider ids only", async () => {
  process.env.MASTER_KEY = MASTER;
  const mock = startMockGithub();
  const port = await listen(mock);
  const cfg = readCloudConfig({
    GITHUB_CLIENT_ID: "cid",
    GITHUB_CLIENT_SECRET: "csec",
    GITBOT_AUTH_SECRET: "test-secret",
    GITBOT_ALLOWED_USERS: "alloweduser",
    GITBOT_COOKIE_SECURE: "0",
    GITBOT_GITHUB_OAUTH_URL: `http://127.0.0.1:${port}`,
    GITBOT_GITHUB_API_URL: `http://127.0.0.1:${port}`,
  });
  try {
    const cookie = await login(cfg);
    const post = fakeRes();
    const handled = await handleCloudRoutes(
      fakeReq({ method: "POST", url: "/cloud/keys", headers: { cookie: `gitbot_session=${cookie}` }, body: { keys: { openai: SECRET_KEY } } }),
      post,
      process.cwd(),
      cfg,
    );
    assert.equal(handled, true);
    assert.equal(post.status, 200, post.body);
    assert.deepEqual(post.json, { ok: true, providers: ["openai"] });
    assert.equal(post.body.includes(SECRET_KEY), false, "POST response must not echo the key");
    // Stored encrypted under users/7/keys.enc (in the module's resolved dataDir).
    const file = join(resolvedDataDir, "users", "7", "keys.enc");
    assert.ok(statSync(file).isFile());
    assert.equal(readFileSync(file, "utf8").includes(SECRET_KEY), false);

    const get = fakeRes();
    await handleCloudRoutes(fakeReq({ method: "GET", url: "/cloud/keys", headers: { cookie: `gitbot_session=${cookie}` } }), get, process.cwd(), cfg);
    assert.deepEqual(get.json, { providers: ["openai"] });
    assert.equal(get.body.includes(SECRET_KEY), false, "GET response must not echo the key");

    // Not authenticated: no cookie, no key write.
    const anon = fakeRes();
    const anonHandled = await handleCloudRoutes(fakeReq({ method: "POST", url: "/cloud/keys", body: { keys: { openai: SECRET_KEY } } }), anon, process.cwd(), cfg);
    assert.equal(anonHandled, true);
    assert.equal(anon.status, 401);

    // Bad payload: 400, nothing stored.
    const bad = fakeRes();
    await handleCloudRoutes(fakeReq({ method: "POST", url: "/cloud/keys", headers: { cookie: `gitbot_session=${cookie}` }, body: { keys: { "bad provider!": "x" } } }), bad, process.cwd(), cfg);
    assert.equal(bad.status, 400);

    // DELETE removes the file.
    const del = fakeRes();
    await handleCloudRoutes(fakeReq({ method: "DELETE", url: "/cloud/keys", headers: { cookie: `gitbot_session=${cookie}` } }), del, process.cwd(), cfg);
    assert.deepEqual(del.json, { ok: true, providers: [] });

    // ghUserId: id wins over login, and is stable across renames.
    assert.equal(ghUserId({ id: 7, login: "AllowedUser" }), "7");
    assert.equal(ghUserId({ id: 0, login: "Some.User" }), "some.user");
  } finally {
    await new Promise((r) => mock.close(r));
    delete process.env.MASTER_KEY;
  }
});

test.after(() => rmSync(dataDir, { recursive: true, force: true }));
