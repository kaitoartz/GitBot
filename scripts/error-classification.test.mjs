// Clasificación de errores reales del gateway: cada caso decide si el turno
// rota a la siguiente entrada del grupo o no. Se ejerce el código de verdad
// (src/routing.ts), no una copia.
//
// Uso: npm run build:cli && node scripts/error-classification.test.mjs
// El repo es CommonJS y compila `src/` a `dist/`: el test ejerce el código
// compilado, que es exactamente lo que corre `gitbot start`.
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const distPath = fileURLToPath(new URL("../dist/routing.js", import.meta.url));
if (!existsSync(distPath)) {
  console.error("Falta dist/routing.js — corré `npm run build:cli` primero.");
  process.exit(1);
}
const { classifyError } = require(distPath);

let failed = 0;
function check(name, err, expected, providerID, group) {
  const got = classifyError(err, providerID, group);
  const ok = got === expected;
  if (!ok) failed++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}: ${got}${ok ? "" : ` (esperado ${expected})`}`);
}

// antseed, capa gratuita: no es 403 de credenciales, es "este request no
// entra". Debe rotar; `auth` congelaba el grupo en la primera entrada free.
check(
  "antseed tope de input tokens (403)",
  {
    status: 403,
    message:
      "This seller serves a new buyer's first 3 free requests up to 32000 input tokens; this one has about 57805. Start with a shorter conversation, or use a paid model.",
  },
  "model",
);

// "Provider is overloaded" llega por session.status.retry sin status HTTP.
// Debe rotar en vez de terminar en "is stuck retrying".
check("provider overloaded (sin status)", { message: "Provider is overloaded" }, "provider");
check("503 service unavailable", { status: 503, message: "Service Unavailable" }, "provider");
check(
  "upstream timeout",
  { status: 504, message: "upstream timeout while contacting provider" },
  "provider",
);

// Lo que NO debe cambiar: contexto desbordado rota, credenciales y 400 no.
check(
  "context window (Cloudflare)",
  {
    status: 400,
    message:
      "Ai: The estimated number of input and maximum output tokens (51500) exceeded this model context window limit (32768).",
  },
  "model",
);
check(
  "moderación del prompt (Copilot)",
  {
    status: 400,
    message:
      '{"message":"Invalid prompt: your prompt was flagged as potentially violating our usage policy.","type":"api_error","code":"invalid_prompt"}',
  },
  "model",
);
check("401 invalid key", { status: 401, message: "Unauthorized: invalid api key" }, "auth");
check("403 acceso denegado", { status: 403, message: "Access to model denied" }, "model");
check("400 body malformado", { status: 400, message: "invalid request body" }, "fatal");
check("rate limit sigue siendo quota", { status: 429, message: "Rate limit exceeded" }, "quota");
check(
  "daily limit gana sobre todo",
  { status: 429, message: "Daily token limit reached for this model" },
  "daily",
);

console.log(failed === 0 ? "\nOK: clasificación de errores estable." : `\nFALLOS: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
