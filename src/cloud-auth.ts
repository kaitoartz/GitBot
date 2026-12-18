/**
 * Optional GitBot Cloud auth + GitHub repo routes (GIT-213, Fase 1).
 *
 * Enabled when GITBOT_CLOUD_MODE=1 or GITHUB_CLIENT_ID is set. Off = local
 * mode: no behaviour change, every request bypasses auth as before.
 *
 * Node stdlib only: crypto (HMAC cookies/state), fetch (GitHub OAuth + API),
 * child_process.execFile (git, no shell).
 */
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { execFile } from "child_process";
import { existsSync } from "fs";
import { mkdir } from "fs/promises";
import { dirname, join, relative, resolve } from "path";
import { jsonError, jsonOk, parseQuery, readJsonBody, type IRequest, type IResponse } from "./server-common";
import { dataDir } from "./bot-store";
import { cleanKeys, mergeUserKeys, listUserKeyProviders, deleteUserKeys } from "./user-keys";

export interface CloudConfig {
  cloudMode: boolean;
  clientId: string;
  clientSecret: string;
  authSecret: string;
  allowedUsers: Set<string>;
  publicUrl: string;
  cookieSecure: "auto" | "always" | "never";
  githubOAuthUrl: string;
  githubApiUrl: string;
  reposRoot?: string;
}

export function readCloudConfig(env: NodeJS.ProcessEnv = process.env): CloudConfig {
  const clientId = (env.GITHUB_CLIENT_ID ?? "").trim();
  const cloudMode = env.GITBOT_CLOUD_MODE === "1" || clientId !== "";
  const allowedUsers = new Set(
    (env.GITBOT_ALLOWED_USERS ?? "").split(",").map((u) => u.trim().toLowerCase()).filter(Boolean),
  );
  const secureFlag = env.GITBOT_COOKIE_SECURE;
  return {
    cloudMode,
    clientId,
    clientSecret: env.GITHUB_CLIENT_SECRET ?? "",
    authSecret: env.GITBOT_AUTH_SECRET ?? "",
    allowedUsers,
    publicUrl: (env.GITBOT_PUBLIC_URL ?? "").replace(/\/+$/, ""),
    cookieSecure: secureFlag === "1" ? "always" : secureFlag === "0" ? "never" : "auto",
    githubOAuthUrl: (env.GITBOT_GITHUB_OAUTH_URL ?? "https://github.com").replace(/\/+$/, ""),
    githubApiUrl: (env.GITBOT_GITHUB_API_URL ?? "https://api.github.com").replace(/\/+$/, ""),
    reposRoot: env.GITBOT_REPOS_DIR ? resolve(env.GITBOT_REPOS_DIR) : undefined,
  };
}

export interface CloudSession {
  login: string;
  id: number;
  avatarUrl: string;
  /** Never leaves the server: no JSON response, no log line. */
  accessToken: string;
  exp: number;
}

export interface CloudUser {
  login: string;
  id: number;
  avatarUrl: string;
}

const SESSION_COOKIE = "gitbot_session";
const STATE_COOKIE = "gitbot_oauth_state";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;

// ponytail: in-memory session store, single process. Move to a shared store when
// the server runs more than one instance; the cookie is already stateless-ish.
const sessions = new Map<string, CloudSession>();

function log(msg: string, err?: unknown): void {
  // One place for cloud-auth logging; never pass tokens here.
  console.error(`[cloud-auth] ${msg}${err === undefined ? "" : `: ${(err as any)?.message ?? err}`}`);
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

function signaturesEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function parseCookieHeader(header: string | string[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = Array.isArray(header) ? header.join("; ") : header ?? "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) continue;
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

function headerValue(req: IRequest, name: string): string {
  const v = req.headers[name] ?? (req.headers as any)[name.toLowerCase()];
  return (Array.isArray(v) ? v[0] : v ?? "").toString();
}

function isSecureRequest(req: IRequest, cfg: CloudConfig): boolean {
  if (cfg.cookieSecure === "always") return true;
  if (cfg.cookieSecure === "never") return false;
  return headerValue(req, "x-forwarded-proto").split(",")[0].trim().toLowerCase() === "https";
}

function cookieAttrs(req: IRequest, cfg: CloudConfig, maxAgeSec: number): string {
  return `HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSec}${isSecureRequest(req, cfg) ? "; Secure" : ""}`;
}

/** Returns the live session for this request, or a reason the request is refused. */
export function resolveSession(
  req: IRequest,
  cfg: CloudConfig,
): { ok: true; sid: string; session: CloudSession } | { ok: false; status: 401 | 403; error: string } {
  const raw = parseCookieHeader(req.headers.cookie)[SESSION_COOKIE];
  if (!raw) return { ok: false, status: 401, error: "Authentication required" };
  const dot = raw.lastIndexOf(".");
  if (dot <= 0) return { ok: false, status: 401, error: "Invalid session" };
  const sid = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  // ponytail: fail-closed when the secret is missing, never a random per-boot key.
  if (!cfg.authSecret) return { ok: false, status: 401, error: "Authentication not configured" };
  if (!signaturesEqual(sig, sign(sid, cfg.authSecret))) {
    return { ok: false, status: 401, error: "Invalid session" };
  }
  const session = sessions.get(sid);
  if (!session) return { ok: false, status: 401, error: "Session not found" };
  if (session.exp <= Date.now()) {
    sessions.delete(sid);
    return { ok: false, status: 401, error: "Session expired" };
  }
  if (!cfg.allowedUsers.has(session.login.toLowerCase())) {
    return { ok: false, status: 403, error: "Forbidden" };
  }
  return { ok: true, sid, session };
}

export function requireSession(
  req: IRequest,
  res: IResponse,
  cfg: CloudConfig,
): { sid: string; session: CloudSession } | null {
  const result = resolveSession(req, cfg);
  if (!result.ok) {
    jsonError(res, result.status, result.error);
    return null;
  }
  return { sid: result.sid, session: result.session };
}

function redirect(res: IResponse, location: string, setCookies: string[] = []): void {
  const headers: Record<string, string | string[]> = { Location: location, "Cache-Control": "no-store" };
  // One Set-Cookie header per cookie: joining with ", " lets a later Max-Age=0
  // (state-clear) override the session cookie's Max-Age.
  if (setCookies.length) headers["Set-Cookie"] = setCookies;
  res.writeHead(302, headers);
  res.end();
}

function jsonWithCookies(res: IResponse, status: number, body: unknown, setCookies: string[] = []): void {
  const headers: Record<string, string | string[]> = { "Content-Type": "application/json" };
  if (setCookies.length) headers["Set-Cookie"] = setCookies;
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

/**
 * Request line is `/?auth_error=...` on failures so the SPA can show a message.
 * The redirect_uri is always absolute: GitHub requires an exact match with the
 * OAuth App callback URL (GITBOT_PUBLIC_URL, else Host header).
 */
export function githubRedirectUri(req: IRequest, cfg: CloudConfig): string {
  const base = cfg.publicUrl || `http://${headerValue(req, "host") || "localhost"}`;
  return `${base.replace(/\/+$/, "")}/auth/github/callback`;
}

function issueState(cfg: CloudConfig): string {
  const nonce = randomBytes(16).toString("hex");
  return `${nonce}.${sign(nonce, cfg.authSecret)}`;
}

function verifyState(raw: string, cfg: CloudConfig): boolean {
  const dot = raw.lastIndexOf(".");
  if (dot <= 0 || !cfg.authSecret) return false;
  return signaturesEqual(raw.slice(dot + 1), sign(raw.slice(0, dot), cfg.authSecret));
}

export const FULL_NAME_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function parseFullName(fullName: unknown): { owner: string; repo: string } | null {
  if (typeof fullName !== "string" || fullName.length > 200) return null;
  if (!FULL_NAME_RE.test(fullName)) return null;
  const [owner, repo] = fullName.split("/");
  // Regex already forbids `/`, `\` and spaces; `..` and bare `.` are the only
  // names that still escape or confuse a path join.
  for (const part of [owner, repo]) {
    if (!part || part === "." || part.includes("..")) return null;
  }
  return { owner: owner as string, repo: repo as string };
}

/**
 * Directory name under `<dataDir>/users/` for one GitHub account. The numeric
 * id is stable across renames; the login is the fallback for sessions (or
 * mocks) without one. Same rule as `ghUserId` in server.ts.
 */
export function ghUserId(session: Pick<CloudSession, "id" | "login">): string {
  return session.id ? String(session.id) : session.login.toLowerCase().replace(/[^a-z0-9_.-]/g, "_");
}

function reposRoot(cfg: CloudConfig, fallback: string): string {
  return cfg.reposRoot ?? resolve(fallback);
}

/** Resolve `<root>/<owner>/<repo>` and prove it stays inside root. */
function repoPathFor(root: string, owner: string, repo: string): string {
  const base = resolve(root);
  const target = resolve(base, owner, repo);
  const rel = relative(base, target);
  if (!rel || rel.startsWith("..") || rel.includes("..")) throw new Error("Invalid repository path");
  return target;
}

function runGit(args: string[], opts: { cwd: string; token?: string }): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const env: NodeJS.ProcessEnv = { ...process.env };
    // Pass the credential through env-only git config (GIT_CONFIG_COUNT/KEY/VALUE):
    // never lands in .git/config, argv, or logs. Works on git >= 2.31.
    if (opts.token) {
      // GIT_CONFIG_COUNT is the number of pairs, indices are 0-based.
      const n = Number(env.GIT_CONFIG_COUNT ?? 0);
      const basic = Buffer.from(`x-access-token:${opts.token}`).toString("base64");
      env.GIT_CONFIG_COUNT = String(n + 1);
      env[`GIT_CONFIG_KEY_${n}`] = "http.https://github.com/.extraheader";
      env[`GIT_CONFIG_VALUE_${n}`] = `AUTHORIZATION: basic ${basic}`;
    }
    execFile("git", args, { cwd: opts.cwd, env, maxBuffer: 10 * 1024 * 1024 }, (err) => {
      if (err) reject(err);
      else resolvePromise();
    });
  });
}

function mapRepo(r: any, root: string): Record<string, unknown> {
  const owner = String(r?.owner?.login ?? "");
  const name = String(r?.name ?? "");
  const fullName = String(r?.full_name ?? (owner && name ? `${owner}/${name}` : ""));
  const localPath = owner && name ? join(root, owner, name) : undefined;
  return {
    fullName,
    name,
    owner,
    private: Boolean(r?.private),
    defaultBranch: r?.default_branch ?? null,
    updatedAt: r?.updated_at ?? null,
    cloned: localPath ? existsSync(localPath) : false,
    ...(localPath ? { localPath } : {}),
  };
}

async function githubFetch(url: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: "application/json", "User-Agent": "gitbot-cloud", ...(init.headers ?? {}) },
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

/**
 * Handles `/auth/*` and `/github/repos*`. Returns true when the route was answered.
 * Everything else is left to server.ts and its cloud-mode gate.
 */
export async function handleCloudRoutes(
  req: IRequest,
  res: IResponse,
  workspaceCwd: string,
  cfg: CloudConfig = readCloudConfig(),
): Promise<boolean> {
  const url = req.url ?? "/";
  const method = req.method ?? "GET";
  const path = url.split("?")[0];
  const query = parseQuery(url);

  // Local mode keeps the old surface: /auth/me reports local, everything else 404s.
  if (method === "GET" && path === "/auth/me") {
    if (!cfg.cloudMode) {
      jsonOk(res, { cloudMode: false, authenticated: true });
      return true;
    }
    const result = resolveSession(req, cfg);
    if (!result.ok) {
      jsonOk(res, {
        cloudMode: true,
        authenticated: false,
        ...(result.status === 403 ? { forbidden: true } : {}),
      });
      return true;
    }
    const { login, id, avatarUrl } = result.session;
    jsonOk(res, { cloudMode: true, authenticated: true, user: { login, id, avatarUrl } });
    return true;
  }

  if (!cfg.cloudMode) return false;
  if (!path.startsWith("/auth/") && !path.startsWith("/github/repos") && !path.startsWith("/cloud/keys")) return false;

  // BYOK keys (GIT-217). Write-only: the key goes in and never comes back out —
  // responses carry provider ids only, and nothing here is logged.
  if (path === "/cloud/keys") {
    const auth = requireSession(req, res, cfg);
    if (!auth) return true;
    const ghId = ghUserId(auth.session);
    if (method === "GET") {
      jsonOk(res, { providers: listUserKeyProviders(dataDir(), ghId) });
      return true;
    }
    if (method === "DELETE") {
      deleteUserKeys(dataDir(), ghId);
      jsonOk(res, { ok: true, providers: [] });
      return true;
    }
    if (method === "POST") {
      const body = await readJsonBody(req, res);
      if (body === null) return true;
      const clean = cleanKeys(body.keys ?? body);
      if (clean.error || !clean.keys) { jsonError(res, 400, clean.error ?? "Invalid keys"); return true; }
      try {
        const providers = mergeUserKeys(dataDir(), ghId, clean.keys);
        jsonOk(res, { ok: true, providers });
      } catch (err: any) {
        // Never echo an arbitrary error message: only the known missing-secret
        // case gets a specific status; everything else is a generic 500.
        const noMaster = /MASTER_KEY/.test(String(err?.message));
        log("key store failed", noMaster ? undefined : err);
        jsonError(res, noMaster ? 503 : 500, noMaster ? "MASTER_KEY is not configured" : "Could not store keys");
      }
      return true;
    }
  }

  if (method === "GET" && path === "/auth/github") {
    if (!cfg.cloudMode) { jsonError(res, 400, "Cloud mode is not enabled"); return true; }
    if (!cfg.authSecret || !cfg.clientId || !cfg.clientSecret) {
      jsonError(res, 503, "GitHub OAuth is not configured");
      return true;
    }
    const state = issueState(cfg);
    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: githubRedirectUri(req, cfg),
      scope: "read:user repo",
      state,
    });
    redirect(res, `${cfg.githubOAuthUrl}/login/oauth/authorize?${params.toString()}`, [
      `${STATE_COOKIE}=${encodeURIComponent(state)}; ${cookieAttrs(req, cfg, Math.floor(STATE_TTL_MS / 1000))}`,
    ]);
    return true;
  }

  if (method === "GET" && path === "/auth/github/callback") {
    if (!cfg.cloudMode) { jsonError(res, 400, "Cloud mode is not enabled"); return true; }
    const clearState = `${STATE_COOKIE}=; ${cookieAttrs(req, cfg, 0)}`;
    const code = query.code ?? "";
    const state = query.state ?? "";
    const stateCookie = parseCookieHeader(req.headers.cookie)[STATE_COOKIE] ?? "";
    if (!code || !state || !stateCookie || state !== stateCookie || !verifyState(state, cfg)) {
      redirect(res, "/?auth_error=state", [clearState]);
      return true;
    }
    if (!cfg.authSecret || !cfg.clientId || !cfg.clientSecret) {
      redirect(res, "/?auth_error=config", [clearState]);
      return true;
    }
    try {
      const tokenRes = await githubFetch(`${cfg.githubOAuthUrl}/login/oauth/access_token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code,
          redirect_uri: githubRedirectUri(req, cfg),
        }),
      });
      const accessToken = typeof tokenRes.body?.access_token === "string" ? tokenRes.body.access_token : "";
      if (tokenRes.status !== 200 || !accessToken) {
        redirect(res, "/?auth_error=token", [clearState]);
        return true;
      }
      const userRes = await githubFetch(`${cfg.githubApiUrl}/user`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const login = typeof userRes.body?.login === "string" ? userRes.body.login : "";
      if (userRes.status !== 200 || !login) {
        redirect(res, "/?auth_error=user", [clearState]);
        return true;
      }
      if (!cfg.allowedUsers.has(login.toLowerCase())) {
        redirect(res, "/?auth_error=forbidden", [clearState]);
        return true;
      }
      const sid = randomBytes(24).toString("hex");
      const session: CloudSession = {
        login,
        id: Number(userRes.body.id ?? 0),
        avatarUrl: typeof userRes.body.avatar_url === "string" ? userRes.body.avatar_url : "",
        accessToken,
        exp: Date.now() + SESSION_TTL_MS,
      };
      sessions.set(sid, session);
      redirect(res, "/", [
        `${SESSION_COOKIE}=${encodeURIComponent(`${sid}.${sign(sid, cfg.authSecret)}`)}; ${cookieAttrs(req, cfg, Math.floor(SESSION_TTL_MS / 1000))}`,
        clearState,
      ]);
      return true;
    } catch (err) {
      log("callback failed", err);
      redirect(res, "/?auth_error=github", [clearState]);
      return true;
    }
  }

  if (method === "POST" && path === "/auth/logout") {
    const raw = parseCookieHeader(req.headers.cookie)[SESSION_COOKIE] ?? "";
    const dot = raw.lastIndexOf(".");
    if (dot > 0) sessions.delete(raw.slice(0, dot));
    jsonWithCookies(res, 200, { ok: true }, [`${SESSION_COOKIE}=; ${cookieAttrs(req, cfg, 0)}`]);
    return true;
  }

  if (method === "GET" && path === "/github/repos") {
    const auth = requireSession(req, res, cfg);
    if (!auth) return true;
    const root = reposRoot(cfg, workspaceCwd);
    const result = await githubFetch(`${cfg.githubApiUrl}/user/repos?per_page=100&sort=updated`, {
      headers: { Authorization: `Bearer ${auth.session.accessToken}` },
    });
    if (result.status !== 200 || !Array.isArray(result.body)) {
      jsonError(res, 502, "Failed to list GitHub repositories");
      return true;
    }
    const q = (query.q ?? "").trim().toLowerCase();
    const repos = (result.body as any[])
      .map((r) => mapRepo(r, root))
      .filter((r) => !q || String(r.fullName).toLowerCase().includes(q));
    jsonOk(res, { repos });
    return true;
  }

  if (method === "POST" && path === "/github/repos/open") {
    const auth = requireSession(req, res, cfg);
    if (!auth) return true;
    const body = await readJsonBody(req, res);
    if (body === null) return true;
    const parsed = parseFullName(body.fullName);
    if (!parsed) { jsonError(res, 400, "fullName must be owner/repo"); return true; }
    const root = reposRoot(cfg, workspaceCwd);
    let target: string;
    try {
      target = repoPathFor(root, parsed.owner, parsed.repo);
    } catch {
      jsonError(res, 400, "Invalid repository path");
      return true;
    }
    const check = await githubFetch(
      `${cfg.githubApiUrl}/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
      { headers: { Authorization: `Bearer ${auth.session.accessToken}` } },
    );
    if (check.status === 403 || check.status === 404) {
      jsonError(res, 404, "Repository not accessible");
      return true;
    }
    if (check.status !== 200) {
      jsonError(res, 502, "Failed to verify repository access");
      return true;
    }
    // GitHub's canonical owner/name wins over whatever casing the client sent.
    const canonical = parseFullName(check.body?.full_name) ?? parsed;
    try {
      target = repoPathFor(root, canonical.owner, canonical.repo);
    } catch {
      jsonError(res, 400, "Invalid repository path");
      return true;
    }
    const fullName = `${canonical.owner}/${canonical.repo}`;
    const action: "cloned" | "pulled" = existsSync(join(target, ".git")) ? "pulled" : "cloned";
    try {
      await mkdir(dirname(target), { recursive: true });
      if (action === "cloned") {
        await runGit(["clone", `https://github.com/${fullName}.git`, target], {
          cwd: root,
          token: auth.session.accessToken,
        });
      } else {
        await runGit(["pull", "--ff-only"], { cwd: target, token: auth.session.accessToken });
      }
    } catch (err) {
      log(`git ${action} failed for ${fullName}`, err);
      jsonError(res, 500, `Git ${action} failed`);
      return true;
    }
    jsonOk(res, { path: target, name: canonical.repo, fullName, action });
    return true;
  }

  return false;
}

/**
 * Cloud-mode gate for every non-public route. Local mode is a no-op.
 * `/health` and `/auth/*` stay open; everything else needs a valid cookie and
 * a login still present in the allowlist.
 */
export function enforceCloudAuth(req: IRequest, res: IResponse, cfg: CloudConfig = readCloudConfig()): boolean {
  if (!cfg.cloudMode) return true;
  const path = (req.url ?? "/").split("?")[0];
  if (path === "/health" || path.startsWith("/auth/")) return true;
  const result = resolveSession(req, cfg);
  if (result.ok) return true;
  jsonError(res, result.status, result.error);
  return false;
}
