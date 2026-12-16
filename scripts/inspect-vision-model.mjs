// Muestra la forma cruda de un modelo vision y uno texto en opencode.jsonc.
import fs from "fs";
import os from "os";
import path from "path";
const raw = fs.readFileSync(path.join(os.homedir(), ".config", "opencode", "opencode.jsonc"), "utf8");
for (const needle of ['"qwen2.5-coder-32b-instruct":', '"llama-4-scout-17b-16e-instruct":', '"qwen3.8-omni-flash":']) {
  const i = raw.indexOf(needle);
  console.log(`\n===== ${needle} @ ${i} =====`);
  if (i >= 0) console.log(raw.slice(i, i + 700));
}
// ¿alguna vez aparece "image" en el config?
const hits = [...raw.matchAll(/"image"[^,\n]{0,40}/g)].slice(0, 10).map(m => m[0]);
console.log('\napariciones de "image":', hits.length, hits);
