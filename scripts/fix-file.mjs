import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { homedir } from "os";

const file = join(homedir(), ".config", "opencode", "opencode.json");
if (existsSync(file)) {
  // por si acaso
}
