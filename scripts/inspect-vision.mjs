// Diagnóstico de vision: qué modelos de Magpie declaran input de imagen
// en opencode.jsonc y qué dice el /v1/models vivo del gateway.
import fs from "fs";
import os from "os";
import path from "path";

const cfgPath = path.join(os.homedir(), ".config", "opencode", "opencode.jsonc");
const raw = fs.readFileSync(cfgPath, "utf8");
// quitar comentarios // y /* */ de forma segura para inspección
const noComments = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
let cfg;
try {
  cfg = JSON.parse(noComments);
} catch (e) {
  console.log("config no parsea como JSON tras quitar comentarios:", e.message);
  // fallback: buscar a mano
  const visionIds = [...raw.matchAll(/"([^"]*@[a-z0-9-]+\/[^"]+)"\s*:\s*\{[^{}]*?"image"\s*:\s*true/g)].map(m => m[1]);
  console.log("hallazgos manuales (patrón image:true):", visionIds.length);
  process.exit(0);
}

const providers = cfg.provider ?? cfg.providers ?? {};
console.log("providers en config:", Object.keys(providers).join(", "));

for (const [pid, prov] of Object.entries(providers)) {
  const models = prov.models ?? {};
  const ids = Array.isArray(models) ? models.map(m => m.id) : Object.keys(models);
  console.log(`\nprovider ${pid}: ${ids.length} modelos`);
  // cuántos declaran image input
  const withImage = [];
  const entries = Array.isArray(models) ? models.map(m => [m.id, m]) : Object.entries(models);
  for (const [id, m] of entries) {
    const img = m?.capabilities?.input?.image === true || m?.modalities?.input?.image === true;
    const imgAlt = JSON.stringify(m).includes('"image":true') || JSON.stringify(m).includes('"image": true');
    if (img || imgAlt) withImage.push(id);
  }
  console.log(`  con image input detectado: ${withImage.length}`);
  console.log(withImage.slice(0, 40).join("\n"));
}
