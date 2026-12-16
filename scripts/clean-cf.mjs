import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { homedir } from "os";

const file = join(homedir(), ".gitbot", "routing-groups.json");
if (existsSync(file)) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  const groups = Array.isArray(data) ? data : data.groups;
  let count = 0;
  for (const g of groups) {
    if (Array.isArray(g.models)) {
      g.models = g.models.map(m => m.includes("cloudflare-workers-ai/") ? m.replace("cloudflare-workers-ai/", "auto/") : m);
      count++;
    }
  }
  writeFileSync(file, JSON.stringify(data, null, 2));
  console.log(`🧹 Limpiados ${count} grupos de ruteo de referencias cloudflare-workers-ai.`);
}
