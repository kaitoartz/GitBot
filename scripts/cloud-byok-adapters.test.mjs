import test from "node:test";
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const api = await import(pathToFileURL(resolve(root, "ui/app/lib/api.ts")).href);

const secretKey = "test-byok-secret-key-not-real";

function mockFetch(payload) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return {
      ok: true,
      status: 200,
      json: async () => payload,
    };
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

test("saveCloudKey posts { keys: { provider: key } } and never returns the key", async () => {
  const response = { ok: true, providers: ["anthropic"] };
  const mock = mockFetch(response);
  try {
    const result = await api.saveCloudKey("anthropic", secretKey);

    assert.equal(mock.calls.length, 1);
    const [{ url, init }] = mock.calls;
    assert.equal(url, "/cloud/keys");
    assert.equal(init.method, "POST");
    assert.equal(init.headers["Content-Type"], "application/json");

    const body = JSON.parse(init.body);
    assert.deepEqual(body, { keys: { anthropic: secretKey } });

    // The endpoint contract reads body.keys as a provider -> key map and
    // answers with provider ids only (never the key).
    assert.deepEqual(Object.keys(body), ["keys"]);
    assert.equal(typeof body.keys.anthropic, "string");
    assert.equal(body.keys.anthropic, secretKey);

    // The endpoint's write-only response carries provider ids only.
    assert.deepEqual(result, response);
    assert.equal(JSON.stringify(result).includes(secretKey), false);
    assert.equal("apiKey" in result, false);
    assert.equal("key" in result, false);
  } finally {
    mock.restore();
  }
});

test("getCloudKeys lists provider ids without any secret", async () => {
  const response = { providers: ["anthropic"] };
  const mock = mockFetch(response);
  try {
    const result = await api.getCloudKeys();

    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].url, "/cloud/keys");
    assert.equal(mock.calls[0].init.method, undefined);
    assert.deepEqual(result, response);
    assert.equal(JSON.stringify(result).includes(secretKey), false);
  } finally {
    mock.restore();
  }
});

test("deleteCloudKeys sends DELETE /cloud/keys", async () => {
  const response = { ok: true, providers: [] };
  const mock = mockFetch(response);
  try {
    const result = await api.deleteCloudKeys();

    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].url, "/cloud/keys");
    assert.equal(mock.calls[0].init.method, "DELETE");
    assert.deepEqual(result, response);
  } finally {
    mock.restore();
  }
});

test("getProviders reads GET /providers", async () => {
  const response = { providers: [{ id: "anthropic", label: "Anthropic" }] };
  const mock = mockFetch(response);
  try {
    const result = await api.getProviders();

    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].url, "/providers");
    assert.equal(mock.calls[0].init.method, undefined);
    assert.deepEqual(result, response);
  } finally {
    mock.restore();
  }
});

test("getProviderCatalog reads GET /providers/catalog presets", async () => {
  const response = {
    providers: [
      { id: "anthropic", label: "Anthropic", env: "ANTHROPIC_API_KEY" },
      { id: "ollama", label: "Ollama", baseURL: "http://localhost:11434/v1" },
    ],
  };
  const mock = mockFetch(response);
  try {
    const result = await api.getProviderCatalog();

    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].url, "/providers/catalog");
    assert.equal(mock.calls[0].init.method, undefined);
    assert.deepEqual(result, response);
  } finally {
    mock.restore();
  }
});
