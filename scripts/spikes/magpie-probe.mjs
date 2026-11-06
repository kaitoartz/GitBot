// Probe antseed vs auto lanes on the local magpie gateway to see the real
// "out of credit" behaviour. Run: node scripts/spikes/magpie-probe.mjs
import { readFileSync } from "fs";

const cfgPath = `${process.env.USERPROFILE}/.config/opencode/opencode.json`;
const text = readFileSync(cfgPath, "utf-8").replace(/^\s*\/\/.*$/gm, "");
const cfg = JSON.parse(text);
const opts = cfg.provider?.magpie?.options ?? {};
const baseURL = (opts.baseURL ?? "").replace(/\/+$/, "");
const headers = {
  "content-type": "application/json",
  ...(opts.apiKey ? { authorization: `Bearer ${opts.apiKey}` } : {}),
};

async function listModels() {
  const res = await fetch(`${baseURL}/models`, { headers });
  const body = await res.json();
  const raw = Array.isArray(body) ? body : body.data ?? body.models ?? [];
  return raw.map((m) => (typeof m === "string" ? { id: m } : m)).map((m) => m.id).filter(Boolean);
}

async function probe(model) {
  const started = Date.now();
  try {
    const res = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 1,
        stream: false,
      }),
    });
    const ms = Date.now() - started;
    let body;
    try {
      body = await res.json();
    } catch {
      body = {};
    }
    const msg = (body.error && body.error.message) || body.message || JSON.stringify(body).slice(0, 160);
    return { ok: res.ok, status: res.status, ms, msg };
  } catch (err) {
    return { ok: false, status: 0, ms: Date.now() - started, msg: err?.message ?? String(err) };
  }
}

const models = await listModels();
const lanes = {};
for (const id of models) {
  const lane = id.split("/")[0];
  (lanes[lane] = lanes[lane] ?? []).push(id);
}

for (const lane of ["antseed", "auto", "openai", "openrouter", "alibabacloud"]) {
  const list = lanes[lane];
  if (!list) {
    console.log(`\n== ${lane}: (no such lane) ==`);
    continue;
  }
  console.log(`\n== ${lane}: ${list.length} models, probing up to 3 ==`);
  for (const m of list.slice(0, 3)) {
    const r = await probe(m);
    console.log(`  ${m.slice(0, 46).padEnd(46)} -> ok=${r.ok} ${r.status} ${r.ms}ms  ${r.msg.slice(0, 80)}`);
  }
}
