#!/usr/bin/env node
// Deploy the local build (dist/) into the globally installed GitBot package, so
// the running server picks up local edits after `npm run build`.
//
//   npm run build && npm run deploy
//
// The global path is resolved from `npm root -g`, so it works on any machine
// without hardcoding the user profile. Restart the server afterwards.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, copyFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const projectDist = resolve("dist");
if (!existsSync(projectDist)) {
  console.error("No dist/ here. Run `npm run build` first.");
  process.exit(1);
}

let globalRoot;
try {
  globalRoot = execSync("npm root -g", { encoding: "utf-8" }).trim();
} catch {
  console.error("Could not resolve global npm root (`npm root -g` failed).");
  process.exit(1);
}
const target = join(globalRoot, "@gitbot-hq", "gitbot", "dist");

// Manual recursive copy: fs.cpSync throws ERR_FS_CP_EINVAL on Windows when the
// destination directory already exists, so we walk and copy file-by-file.
function copyDir(src, dest) {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const s = join(src, entry);
    const d = join(dest, entry);
    if (statSync(s).isDirectory()) copyDir(s, d);
    else copyFileSync(s, d);
  }
}
copyDir(projectDist, target);
console.log(`deployed dist/ -> ${target}`);
console.log("Restart the GitBot server for changes to take effect.");
