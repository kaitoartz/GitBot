/**
 * BYOK: per-user provider API keys encrypted at rest (GIT-217).
 *
 * Storage: `<root>/users/<gh_id>/keys.enc`, one JSON object { provider: key }
 * sealed as a single AES-256-GCM buffer: 12-byte IV || 16-byte tag || ciphertext.
 * The AES key is derived from `MASTER_KEY` (sha256, so any length works).
 *
 * Write-only by construction: nothing here returns a plaintext key to a route
 * caller except `readUserKeys`, which only the opencode launcher uses. No log
 * line in this file ever receives a key or the master key.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "fs";
import { join, resolve, relative } from "path";

/** Provider id -> API key. The only shape stored in keys.enc. */
export type UserKeys = Record<string, string>;

const PROVIDER_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

function masterKey(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const raw = (env.MASTER_KEY ?? "").trim();
  if (!raw) return null;
  return createHash("sha256").update(raw).digest();
}

function keyPath(root: string, ghId: string): string {
  const base = resolve(root, "users");
  const dir = resolve(base, String(ghId));
  const rel = relative(base, dir);
  if (!rel || rel.startsWith("..") || rel.includes("..") || rel.includes("/") || rel.includes("\\")) {
    throw new Error("Invalid user id");
  }
  return join(dir, "keys.enc");
}

export function sealKeys(keys: UserKeys, master: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", master, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(keys), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

export function openKeys(blob: Buffer, master: Buffer): UserKeys {
  if (blob.length < 28) throw new Error("keys.enc is truncated");
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(12, 28);
  const ct = blob.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", master, iv);
  decipher.setAuthTag(tag);
  const text = Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  const parsed = JSON.parse(text);
  const out: UserKeys = {};
  for (const [provider, key] of Object.entries(parsed ?? {})) {
    if (PROVIDER_RE.test(provider) && typeof key === "string" && key) out[provider] = key;
  }
  return out;
}

/** Validates and normalizes a request's keys map. Returns an error string, or the clean map. */
export function cleanKeys(input: unknown): { keys?: UserKeys; error?: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "keys must be an object of provider to API key" };
  }
  const keys: UserKeys = {};
  for (const [provider, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!PROVIDER_RE.test(provider)) return { error: `Invalid provider id: ${provider}` };
    if (typeof raw !== "string" || !raw.trim()) return { error: `Key for ${provider} must be a non-empty string` };
    keys[provider] = raw.trim();
  }
  if (!Object.keys(keys).length) return { error: "At least one provider key is required" };
  return { keys };
}

/**
 * Stores the keys for one user. Returns the provider ids saved (never the keys).
 * Throws when MASTER_KEY is missing: fail-closed, never write plaintext.
 */
export function writeUserKeys(root: string, ghId: string, keys: UserKeys, env: NodeJS.ProcessEnv = process.env): string[] {
  const master = masterKey(env);
  if (!master) throw new Error("MASTER_KEY is not configured");
  const file = keyPath(root, ghId);
  mkdirSync(join(resolve(root, "users"), String(ghId)), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, sealKeys(keys, master));
  renameSync(tmp, file);
  return Object.keys(keys).sort();
}

/**
 * Merges new keys over the stored ones (rotating one provider must not delete
 * the others) and rewrites the file. Returns the provider ids now on disk.
 */
export function mergeUserKeys(root: string, ghId: string, keys: UserKeys, env: NodeJS.ProcessEnv = process.env): string[] {
  const existing = readUserKeys(root, ghId, env) ?? {};
  return writeUserKeys(root, ghId, { ...existing, ...keys }, env);
}

/** Plaintext keys for the launcher only. null when absent, unreadable or no MASTER_KEY. */
export function readUserKeys(root: string, ghId: string, env: NodeJS.ProcessEnv = process.env): UserKeys | null {
  const master = masterKey(env);
  if (!master) return null;
  let file: string;
  try {
    file = keyPath(root, ghId);
  } catch {
    return null;
  }
  if (!existsSync(file)) return null;
  try {
    return openKeys(readFileSync(file), master);
  } catch {
    return null;
  }
}

/** Which providers have a key stored for this user; never the key itself. */
export function listUserKeyProviders(root: string, ghId: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const keys = readUserKeys(root, ghId, env);
  return keys ? Object.keys(keys).sort() : [];
}

export function deleteUserKeys(root: string, ghId: string): void {
  let file: string;
  try {
    file = keyPath(root, ghId);
  } catch {
    return;
  }
  try {
    if (existsSync(file)) {
      // Overwrite before unlink: the old ciphertext must not linger in a freed block.
      writeFileSync(file, Buffer.alloc(64));
      unlinkSync(file);
    }
  } catch {
    /* best effort */
  }
}
