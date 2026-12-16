// Inspecciona dónde vive el modelo cloudflare dentro de opencode.jsonc
import fs from "fs";
import os from "os";
import path from "path";
const txt = fs.readFileSync(path.join(os.homedir(), ".config", "opencode", "opencode.jsonc"), "utf8");
const needle = "cloudflare-workers-ai/@cf/qwen/qwen2.5-coder-32b-instruct";
const idx = txt.indexOf(needle);
console.log("modelo en offset:", idx, "de", txt.length);
const before = txt.slice(0, idx);
// clave de provider más cercana hacia atrás
const provRe = /"(magpie|cloudflare-workers-ai|auto|models\.dev|opencode)"\s*:\s*\{/g;
let last = null, all = [];
for (const m of before.matchAll(provRe)) { last = m; all.push(m[1] + "@" + m.index); }
console.log("providers antes del modelo (últimos 6):", all.slice(-6).join(", "));
// contexto inmediato previo: ¿qué clave abre el objeto que contiene el modelo?
const prev200 = txt.slice(Math.max(0, idx - 2000), idx);
const keys = [...prev200.matchAll(/"([^"]{1,80})"\s*:\s*\{/g)].map(m => m[1]);
console.log("últimas 8 claves-objeto antes del modelo:", keys.slice(-8).join(" | "));
