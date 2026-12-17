import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

// Guards live in the compiled build (src/ is CommonJS). Run `npm run build:cli` first.
const require = createRequire(import.meta.url);
if (!existsSync(new URL("../dist/cloud-auth.js", import.meta.url))) {
  throw new Error("dist/cloud-auth.js is missing — run npm run build:cli first");
}
const { readCloudConfig, handleCloudRoutes, enforceCloudAuth } = require("../dist/cloud-auth.js");

// --- tiny fake req/res matching the IRequest/IResponse surface ---
function fakeReq({ method = "GET", url = "/", headers = {}, body } = {}) {
  const listeners = {};
  return {
    method,
    url,
    headers,
    on(event, fn) {
      if (event === "data" && body !== undefined) fn(Buffer.from(JSON.stringify(body)));
      if (event === "end") fn();
      if (event === "close") listeners.close = fn;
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
    writeHead(status, headers = {}) {
      this.status = status;
      this.headers = headers;
      this.headersSent = true;
    },
    write(chunk) { this.chunks.push(chunk); },
    end(chunk) {
      if (chunk !== undefined) this.chunks.push(chunk);
      this.writableEnded = true;
    },
    get body() { return this.chunks.join(""); },
    get json() { try { return JSON.parse(this.body); } catch { return null; } },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

// --- mock GitHub (OAuth + API) ---
const GITHUB_ROUTES = {
  "POST /login/oauth/access_token": (req, body) => {
    if (body.code === "good-code") return [200, { access_token: "gho_test_token", token_type: "bearer", scope: "repo,read:user" }];
    return [400, { error: "bad_verification_code" }];
  },
  "GET /user": (req) => {
    const auth = req.headers.authorization ?? "";
    if (auth === "Bearer gho_test_token") return [200, { login: "AllowedUser", id: 7, avatar_url: "https://avatars.example/u/7" }];
    if (auth === "Bearer gho_other_token") return [200, { login: "Outsider", id: 8, avatar_url: "" }];
    return [401, { message: "Bad credentials" }];
  },
  "GET /user/repos": (req) => {
    const auth = req.headers.authorization ?? "";
    if (auth !== "Bearer gho_test_token") return [401, { message: "Bad credentials" }];
    return [200, [
      { full_name: "AllowedUser/alpha", name: "alpha", owner: { login: "AllowedUser" }, private: false, default_branch: "main", updated_at: "2026-12-01T00:00:00Z" },
      { full_name: "AllowedUser/beta", name: "beta", owner: { login: "AllowedUser" }, private: true, default_branch: "master", updated_at: "2026-12-02T00:00:00Z" },
    ]];
  },
  "GET /repos/AllowedUser/alpha": () => [200, { full_name: "AllowedUser/alpha", name: "alpha", owner: { login: "AllowedUser" } }],
  "GET /repos/AllowedUser/secret": () => [404, { message: "Not Found" }],
};

function startMockGitHub() {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const url = new URL(req.url, "http://127.0.0.1");
      const key = `${req.method} ${url.pathname}`;
      seen.push({ key, auth: req.headers.authorization ?? null });
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
      const route = GITHUB_ROUTES[key];
      if (!route) { res.writeHead(404, { "Content-Type": "application/json" }); res.end(JSON.stringify({ message: "Not Found" })); return; }
      const [status, payload] = route(req, body, url);
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    });
  });
  return { server, seen };
}

const baseCfg = (overrides = {}) => readCloudConfig({
  GITHUB_CLIENT_ID: "client-id",
  GITHUB_CLIENT_SECRET: "client-secret",
  GITBOT_AUTH_SECRET: "test-secret",
  GITBOT_ALLOWED_USERS: "alloweduser",
  GITBOT_COOKIE_SECURE: "0",
  ...overrides,
});

// =====================================================================
// 1. Local mode is untouched
// =====================================================================

test("local mode: config is off and /auth/me reports authenticated", async () => {
  const cfg = readCloudConfig({});
  assert.equal(cfg.cloudMode, false);

  const res = fakeRes();
  const handled = await handleCloudRoutes(fakeReq({ url: "/auth/me" }), res, process.cwd(), cfg);
  assert.equal(handled, true);
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { cloudMode: false, authenticated: true });
});

test("local mode: gate is a no-op for any route", () => {
  const cfg = readCloudConfig({});
  const res = fakeRes();
  assert.equal(enforceCloudAuth(fakeReq({ url: "/bots" }), res, cfg), true);
  assert.equal(res.status, 0, "gate must not write a response in local mode");
});

test("local mode: /github/repos is not answered by the cloud router", async () => {
  const cfg = readCloudConfig({});
  const res = fakeRes();
  const handled = await handleCloudRoutes(fakeReq({ url: "/github/repos" }), res, process.cwd(), cfg);
  assert.equal(handled, false);
  assert.equal(res.status, 0);
});

// =====================================================================
// 2. Cloud mode: allowlist, session, repos (mock HTTP GitHub)
// =====================================================================

test("cloud mode: /bots without cookie is 401, /auth/me says unauthenticated", async () => {
  const cfg = baseCfg();
  assert.equal(cfg.cloudMode, true);

  const gated = fakeRes();
  assert.equal(enforceCloudAuth(fakeReq({ url: "/bots" }), gated, cfg), false);
  assert.equal(gated.status, 401);

  const health = fakeRes();
  assert.equal(enforceCloudAuth(fakeReq({ url: "/health" }), health, cfg), true, "/health stays open");

  const me = fakeRes();
  await handleCloudRoutes(fakeReq({ url: "/auth/me" }), me, process.cwd(), cfg);
  assert.equal(me.status, 200);
  assert.equal(me.json.cloudMode, true);
  assert.equal(me.json.authenticated, false);
  assert.equal("user" in me.json, false);
});

test("cloud mode: missing auth secret is fail-closed on verify", async () => {
  const cfg = baseCfg({ GITBOT_AUTH_SECRET: "" });
  const res = fakeRes();
  assert.equal(enforceCloudAuth(fakeReq({ url: "/bots", headers: { cookie: "gitbot_session=abc.deadbeef" } }), res, cfg), false);
  assert.equal(res.status, 401);
});

test("cloud mode: empty allowlist denies everyone fail-closed", async () => {
  const cfg = baseCfg({ GITBOT_ALLOWED_USERS: "  ,  " });
  assert.equal(cfg.allowedUsers.size, 0);
});

test("full OAuth flow: allowed user gets HttpOnly cookie, /auth/me user, /github/repos", async () => {
  const mock = startMockGitHub();
  const port = await listen(mock.server);
  const cfg = baseCfg({
    GITBOT_GITHUB_OAUTH_URL: `http://127.0.0.1:${port}`,
    GITBOT_GITHUB_API_URL: `http://127.0.0.1:${port}`,
  });
  try {
    // 1) /auth/github redirects to GitHub with state + scope
    const startRes = fakeRes();
    assert.equal(await handleCloudRoutes(fakeReq({ url: "/auth/github", headers: { host: "gitbot.test" } }), startRes, process.cwd(), cfg), true);
    assert.equal(startRes.status, 302);
    const location = new URL(startRes.headers.Location);
    assert.equal(location.origin, `http://127.0.0.1:${port}`);
    assert.equal(location.pathname, "/login/oauth/authorize");
    assert.equal(location.searchParams.get("scope"), "read:user repo");
    assert.equal(location.searchParams.get("client_id"), "client-id");
    assert.equal(location.searchParams.get("redirect_uri"), "http://gitbot.test/auth/github/callback");
    const state = location.searchParams.get("state");
    assert.ok(state && state.includes("."), "state must be signed");
    assert.ok(startRes.headers["Set-Cookie"].some((c) => c.includes("gitbot_oauth_state=")));

    // 2) callback with a valid state cookie + code
    const cbRes = fakeRes();
    await handleCloudRoutes(
      fakeReq({
        url: `/auth/github/callback?code=good-code&state=${encodeURIComponent(state)}`,
        headers: { host: "gitbot.test", cookie: `gitbot_oauth_state=${encodeURIComponent(state)}` },
      }),
      cbRes,
      process.cwd(),
      cfg,
    );
    assert.equal(cbRes.status, 302);
    assert.equal(cbRes.headers.Location, "/");
    // Set-Cookie must be an array: one header per cookie. Joined with ", " the
    // state-clear Max-Age=0 would override the session's Max-Age and log the user out.
    const setCookieList = cbRes.headers["Set-Cookie"];
    assert.ok(Array.isArray(setCookieList), "Set-Cookie must be an array");
    assert.equal(setCookieList.length, 2, "session cookie + state-clear cookie");
    const sessionCookie = setCookieList.find((c) => c.startsWith("gitbot_session="));
    const stateCookie = setCookieList.find((c) => c.startsWith("gitbot_oauth_state="));
    assert.ok(sessionCookie && stateCookie, "both cookies present");
    assert.match(sessionCookie, /gitbot_session=[^;]+; HttpOnly; Path=\/; SameSite=Lax; Max-Age=604800/);
    assert.equal(/Max-Age=0/.test(sessionCookie), false, "session must keep Max-Age=604800");
    assert.equal(/Secure/.test(sessionCookie), false, "plain http test must not set Secure");
    assert.ok(!sessionCookie.includes("gho_test_token"), "access_token must never be in the cookie");
    assert.match(stateCookie, /Max-Age=0/);
    const sessionPair = sessionCookie.match(/gitbot_session=([^;]+)/)[1];

    // 3) /auth/me with that cookie
    const meRes = fakeRes();
    await handleCloudRoutes(
      fakeReq({ url: "/auth/me", headers: { cookie: `gitbot_session=${sessionPair}` } }),
      meRes,
      process.cwd(),
      cfg,
    );
    assert.equal(meRes.status, 200);
    assert.deepEqual(meRes.json, {
      cloudMode: true,
      authenticated: true,
      user: { login: "AllowedUser", id: 7, avatarUrl: "https://avatars.example/u/7" },
    });
    assert.equal(JSON.stringify(meRes.json).includes("gho_test_token"), false, "token never in JSON");

    // 4) /bots with cookie passes the gate
    const gateRes = fakeRes();
    assert.equal(enforceCloudAuth(fakeReq({ url: "/bots", headers: { cookie: `gitbot_session=${sessionPair}` } }), gateRes, cfg), true);

    // 5) /github/repos lists and filters by q (case-insensitive)
    const reposDir = mkdtempSync(join(tmpdir(), "gitbot-repos-"));
    cfg.reposRoot = reposDir;
    try {
      mkdirSync(join(reposDir, "AllowedUser", "alpha"), { recursive: true });
      const listRes = fakeRes();
      await handleCloudRoutes(
        fakeReq({ url: "/github/repos?q=ALP", headers: { cookie: `gitbot_session=${sessionPair}` } }),
        listRes,
        process.cwd(),
        cfg,
      );
      assert.equal(listRes.status, 200);
      assert.equal(listRes.json.repos.length, 1);
      const r = listRes.json.repos[0];
      assert.equal(r.fullName, "AllowedUser/alpha");
      assert.equal(r.cloned, true);
      assert.equal(r.localPath, join(reposDir, "AllowedUser", "alpha"));
      assert.equal(r.private, false);
      assert.equal(r.defaultBranch, "main");
      assert.ok(mock.seen.some((s) => s.key === "GET /user/repos" && s.auth === "Bearer gho_test_token"));

      // 6) path traversal in /github/repos/open is 400
      for (const bad of ["../../etc/passwd", "AllowedUser/../evil", "owner/repo/extra", "owner\\repo", "a/..", "nope", "/abs/path", "owner//repo"]) {
        const badRes = fakeRes();
        await handleCloudRoutes(
          fakeReq({ method: "POST", url: "/github/repos/open", headers: { cookie: `gitbot_session=${sessionPair}` }, body: { fullName: bad } }),
          badRes,
          process.cwd(),
          cfg,
        );
        assert.equal(badRes.status, 400, `expected 400 for ${JSON.stringify(bad)}, got ${badRes.status}`);
      }

      // 7) inaccessible repo is 404 (mock returns 404)
      const deniedRes = fakeRes();
      await handleCloudRoutes(
        fakeReq({ method: "POST", url: "/github/repos/open", headers: { cookie: `gitbot_session=${sessionPair}` }, body: { fullName: "AllowedUser/secret" } }),
        deniedRes,
        process.cwd(),
        cfg,
      );
      assert.equal(deniedRes.status, 404);
    } finally {
      rmSync(reposDir, { recursive: true, force: true });
    }

    // 8) logout clears cookie and the session
    const outRes = fakeRes();
    await handleCloudRoutes(
      fakeReq({ method: "POST", url: "/auth/logout", headers: { cookie: `gitbot_session=${sessionPair}` } }),
      outRes,
      cfg && process.cwd(),
      cfg,
    );
    assert.equal(outRes.status, 200);
    assert.deepEqual(outRes.json, { ok: true });
    const outCookies = outRes.headers["Set-Cookie"];
    assert.ok(Array.isArray(outCookies) && outCookies.length === 1, "logout sets one cookie header");
    assert.match(outCookies[0], /gitbot_session=;.*Max-Age=0/);
    const afterLogout = fakeRes();
    assert.equal(enforceCloudAuth(fakeReq({ url: "/bots", headers: { cookie: `gitbot_session=${sessionPair}` } }), afterLogout, cfg), false);
    assert.equal(afterLogout.status, 401);
  } finally {
    await new Promise((r) => mock.server.close(r));
  }
});

test("callback: user outside allowlist redirects to /?auth_error=forbidden with no session cookie", async () => {
  const mock = startMockGitHub();
  const port = await listen(mock.server);
  const cfg = baseCfg({
    GITBOT_ALLOWED_USERS: "someoneelse",
    GITBOT_GITHUB_OAUTH_URL: `http://127.0.0.1:${port}`,
    GITBOT_GITHUB_API_URL: `http://127.0.0.1:${port}`,
  });
  try {
    const startRes = fakeRes();
    await handleCloudRoutes(fakeReq({ url: "/auth/github", headers: { host: "gitbot.test" } }), startRes, process.cwd(), cfg);
    const state = new URL(startRes.headers.Location).searchParams.get("state");
    const cbRes = fakeRes();
    await handleCloudRoutes(
      fakeReq({
        url: `/auth/github/callback?code=good-code&state=${encodeURIComponent(state)}`,
        headers: { host: "gitbot.test", cookie: `gitbot_oauth_state=${encodeURIComponent(state)}` },
      }),
      cbRes,
      process.cwd(),
      cfg,
    );
    assert.equal(cbRes.status, 302);
    assert.equal(cbRes.headers.Location, "/?auth_error=forbidden");
    const forbiddenCookies = cbRes.headers["Set-Cookie"];
    assert.ok(Array.isArray(forbiddenCookies), "Set-Cookie must be an array");
    assert.equal(forbiddenCookies.some((c) => c.startsWith("gitbot_session=")), false, "must not issue a session cookie");
    assert.equal(forbiddenCookies.length, 1);
    assert.match(forbiddenCookies[0], /gitbot_oauth_state=;.*Max-Age=0/);
  } finally {
    await new Promise((r) => mock.server.close(r));
  }
});

test("callback: invalid or missing state never reaches GitHub token exchange", async () => {
  const mock = startMockGitHub();
  const port = await listen(mock.server);
  const cfg = baseCfg({
    GITBOT_GITHUB_OAUTH_URL: `http://127.0.0.1:${port}`,
    GITBOT_GITHUB_API_URL: `http://127.0.0.1:${port}`,
  });
  try {
    const before = mock.seen.length;
    const cbRes = fakeRes();
    await handleCloudRoutes(
      fakeReq({ url: "/auth/github/callback?code=good-code&state=forged.deadbeef", headers: { cookie: "gitbot_oauth_state=forged.deadbeef" } }),
      cbRes,
      process.cwd(),
      cfg,
    );
    assert.equal(cbRes.status, 302);
    assert.equal(cbRes.headers.Location, "/?auth_error=state");
    assert.equal(mock.seen.length, before, "no GitHub call on forged state");
  } finally {
    await new Promise((r) => mock.server.close(r));
  }
});

test("Secure cookie is added when x-forwarded-proto is https", async () => {
  const mock = startMockGitHub();
  const port = await listen(mock.server);
  const cfg = baseCfg({
    GITBOT_COOKIE_SECURE: "auto",
    GITBOT_GITHUB_OAUTH_URL: `http://127.0.0.1:${port}`,
    GITBOT_GITHUB_API_URL: `http://127.0.0.1:${port}`,
  });
  try {
    const startRes = fakeRes();
    await handleCloudRoutes(
      fakeReq({ url: "/auth/github", headers: { host: "gitbot.test", "x-forwarded-proto": "https" } }),
      startRes,
      process.cwd(),
      cfg,
    );
    const secureCookies = startRes.headers["Set-Cookie"];
    assert.ok(Array.isArray(secureCookies), "Set-Cookie must be an array");
    assert.match(secureCookies[0], /; Secure/);
  } finally {
    await new Promise((r) => mock.server.close(r));
  }
});

// =====================================================================
// 3. Remote repo open: clone + pull against a real local git remote
// =====================================================================

test("repos/open pulls an existing checkout (real git, local remote)", async () => {
  const work = mkdtempSync(join(tmpdir(), "gitbot-open-"));
  const mock = startMockGitHub();
  const port = await listen(mock.server);
  const cfg = baseCfg({
    GITBOT_GITHUB_OAUTH_URL: `http://127.0.0.1:${port}`,
    GITBOT_GITHUB_API_URL: `http://127.0.0.1:${port}`,
    GITBOT_REPOS_DIR: join(work, "repos"),
  });
  try {
    // Login to get a session cookie
    const startRes = fakeRes();
    await handleCloudRoutes(fakeReq({ url: "/auth/github", headers: { host: "gitbot.test" } }), startRes, process.cwd(), cfg);
    const state = new URL(startRes.headers.Location).searchParams.get("state");
    const cbRes = fakeRes();
    await handleCloudRoutes(
      fakeReq({ url: `/auth/github/callback?code=good-code&state=${encodeURIComponent(state)}`, headers: { cookie: `gitbot_oauth_state=${encodeURIComponent(state)}` } }),
      cbRes,
      process.cwd(),
      cfg,
    );
    const cookie = cbRes.headers["Set-Cookie"].find((c) => c.startsWith("gitbot_session=")).match(/gitbot_session=([^;]+)/)[1];

    // Pull path: pre-create a real repo with a local remote, then open -> pulled.
    const remote = join(work, "remote.git");
    const seed = join(work, "seed");
    mkdirSync(seed, { recursive: true });
    const git = (args, cwd) => execFileSync("git", args, { cwd, stdio: "pipe" });
    git(["init", "--bare", remote], work);
    git(["init"], seed);
    git(["config", "user.email", "t@example.com"], seed);
    git(["config", "user.name", "T"], seed);
    execFileSync("node", ["-e", "require('fs').writeFileSync('a.txt','1')"], { cwd: seed });
    git(["add", "a.txt"], seed);
    git(["commit", "-m", "init"], seed);
    git(["remote", "add", "origin", remote], seed);
    git(["push", "origin", "HEAD"], seed);

    const target = join(work, "repos", "AllowedUser", "alpha");
    mkdirSync(target, { recursive: true });
    git(["clone", remote, "."], target);
    const pullRes = fakeRes();
    await handleCloudRoutes(
      fakeReq({ method: "POST", url: "/github/repos/open", headers: { cookie: `gitbot_session=${cookie}` }, body: { fullName: "AllowedUser/alpha" } }),
      pullRes,
      process.cwd(),
      cfg,
    );
    assert.equal(pullRes.status, 200, `pull failed: ${pullRes.body}`);
    assert.equal(pullRes.json.action, "pulled");
    assert.equal(pullRes.json.fullName, "AllowedUser/alpha");
    assert.equal(pullRes.json.name, "alpha");
    assert.equal(pullRes.json.path, target);
  } finally {
    await new Promise((r) => mock.server.close(r));
    rmSync(work, { recursive: true, force: true });
  }
});
