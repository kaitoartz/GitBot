// Contexto real de las apariciones de "image" en opencode.jsonc.
import fs from "fs";
import os from "os";
import path from "path";
const raw = fs.readFileSync(path.join(os.homedir(), ".config", "opencode", "opencode.jsonc"), "utf8");
let i = 0, n = 0;
while ((i = raw.indexOf('"image"', i)) !== -1 && n < 12) {
  console.log(`\n--- @${i} ---`);
  console.log(raw.slice(Math.max(0, i - 200), i + 120).replace(/\n/g, " | "));
  i += 7; n++;
}
console.log("\ntotal mostrados:", n);
// también buscar llaves "modalities"
const m = raw.indexOf('"modalities"');
console.log('\nprimer "modalities" @', m, m >= 0 ? raw.slice(m, m + 300) : "");
