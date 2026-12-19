import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { classifyError } = require("../dist/routing.js");

test("classifyError correctly detects connectex / connection refused with embedded 502 as provider error", () => {
  const err = {
    message: 'antseed: Post "http://localhost:8379/v1/chat/completions": dial tcp [::1]:8379: connectex: No connection could be made because the target machine actively refused it. (502: you can retry your request)'
  };
  const kind = classifyError(err, "antseed");
  assert.equal(kind, "provider");
});
