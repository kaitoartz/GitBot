import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
if (!existsSync(new URL("../dist/server-common.js", import.meta.url))) {
  throw new Error("dist/server-common.js is missing — run npm run build:cli first");
}
const { startSseHeartbeat } = require("../dist/server-common.js");

function fakeRes() {
  return {
    headersSent: true,
    writableEnded: false,
    destroyed: false,
    chunks: [],
    writeHead() {},
    write(chunk) { this.chunks.push(chunk); },
    end() { this.writableEnded = true; },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("heartbeat emits SSE comments until stopped", async () => {
  const res = fakeRes();
  const stop = startSseHeartbeat(res, 10);
  await sleep(35);
  const count = res.chunks.filter((c) => c === ": ping\n\n").length;
  assert.ok(count >= 2, `expected >=2 pings, got ${count}`);
  stop();
  const after = res.chunks.length;
  await sleep(30);
  assert.equal(res.chunks.length, after, "no pings after stop");
});

test("heartbeat clears the timer when the client closes", async () => {
  const res = fakeRes();
  const stop = startSseHeartbeat(res, 10);
  res.writableEnded = true;
  await sleep(30);
  assert.equal(res.chunks.length, 0, "no writes once writableEnded");
  stop();
  res.writableEnded = false;
  await sleep(30);
  assert.equal(res.chunks.length, 0, "no pings after clearInterval");
});
