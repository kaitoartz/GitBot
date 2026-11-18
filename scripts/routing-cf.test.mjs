// Test rápido de parseModelRef contra los casos reales del gateway de Magpie.
function parseModelRef(ref) {
  let cleanRef = ref;
  if (cleanRef.startsWith("commandcode-plan/")) {
    cleanRef = `auto/${cleanRef.slice("commandcode-plan/".length)}`;
  }
  const slash = cleanRef.indexOf("/");
  if (slash <= 0 || slash === cleanRef.length - 1) {
    throw new Error(`Invalid model "${ref}": expected "provider/model"`);
  }
  return { providerID: cleanRef.slice(0, slash), modelID: cleanRef.slice(slash + 1) };
}

const cases = [];

let failed = 0;
const expect = [
  ["magpie/cloudflare-workers-ai/@cf/qwen/qwen2.5-coder-32b-instruct", "magpie", "cloudflare-workers-ai/@cf/qwen/qwen2.5-coder-32b-instruct"],
  ["magpie/cloudflare-workers-ai/@cf/qwen/qwq-32b", "magpie", "cloudflare-workers-ai/@cf/qwen/qwq-32b"],
  ["magpie/deepseek-v4-pro", "magpie", "deepseek-v4-pro"],
  ["commandcode-plan/glm-5.3-flash", "auto", "glm-5.3-flash"],
];
for (const [ref, p, m] of expect) {
  const r = parseModelRef(ref);
  const ok = r.providerID === p && r.modelID === m;
  if (!ok) failed++;
  console.log(`${ok ? "OK " : "FAIL"} ${ref} => ${r.providerID}/${r.modelID}${ok ? "" : ` (esperado ${p}/${m})`}`);
}
console.log(failed === 0 ? "\nOK: todas las refs resuelven al formato que el gateway acepta." : `\nFALLOS: ${failed}`);

// --- humanizeContextError: el caso real de Cloudflare Workers AI ---
const cfError = "Cloudflare Workers AI: AiError: Ai: The estimated number of input and maximum output tokens (51500) exceeded this model context window limit (32768). (b6906374-0327-4db0-a75a-968ce1d91727) — This is a request-body byte limit, not the model's context: compact the conversation (/compact in Codex or Claude Code), or start a new one with a short summary; fewer images or smaller tool results also help.";
function humanizeContextError(message) {
  if (!/context window limit|context length|token limit exceeded|maximum context length|too many tokens|exceed(?:ed|s)? .{0,30}context/i.test(message)) {
    return message;
  }
  const numbers = message.match(/(\d[\d,._]*)\s*\)?\s*(?:exceeded|[><])[^(\d]*\(?\s*(\d[\d,._]*)/i);
  const used = numbers?.[1];
  const limit = numbers?.[2];
  const head = used && limit
    ? `El historial + la salida reservada (${used} tokens) no entran en la ventana del modelo (${limit}).`
    : "El historial + la salida reservada no entran en la ventana de contexto del modelo.";
  return `${head} Reintentar no lo arregla: compactá la conversación (o abrí una nueva con un resumen corto), bajá max_tokens, recortá tool results/imágenes — o rotá a un modelo con ventana mayor.`;
}
const h = humanizeContextError(cfError);
const hOk = h.includes("51500") && h.includes("32768") && !h.includes("byte limit");
console.log(hOk ? "OK  humanizeContextError: números extraídos y hint confuso reemplazado." : "FAIL humanizeContextError: " + h);
// No debe tocar mensajes que no son de contexto
const other = humanizeContextError("Model not found: foo/bar");
console.log(other === "Model not found: foo/bar" ? "OK  humanizeContextError: mensajes ajenos intactos." : "FAIL humanizeContextError modificó un mensaje ajeno");
if (!hOk || other !== "Model not found: foo/bar") failed++;
process.exit(failed === 0 ? 0 : 1);
