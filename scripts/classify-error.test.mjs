import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";

// classifyError lives in the compiled build (src/ is CommonJS).
const require = createRequire(import.meta.url);
if (!existsSync(new URL("../dist/routing.js", import.meta.url))) {
  throw new Error("dist/routing.js is missing — run npm run build:cli first");
}
const { classifyError } = require("../dist/routing.js");

const group = (models) => ({ id: "g", name: "g", models });

test("a retired client rotates: it can never answer, retrying is pointless", () => {
  // Real message from Gemini Code Assist through the Magpie gateway.
  const err = {
    data: {
      message:
        "Gemini CLI: This client is no longer supported for Gemini Code Assist for individuals. " +
        "To continue using Gemini, please migrate to the Antigravity suite of products",
    },
  };
  assert.equal(classifyError(err, "magpie", group(["a/b"])), "model");
  assert.equal(classifyError({ message: "unsupported client version" }), "model");
});

test("an account without balance rotates instead of ending the turn", () => {
  // Arrives as HTTP 400, which used to be classified `fatal` and stopped the group
  // on the first paid-only provider.
  const err = {
    status: 400,
    data: { message: "Aerolink: No active free usage is available on this account. Add balance or buy a plan to continue." },
  };
  assert.equal(classifyError(err, "magpie", group(["a/b"])), "quota");
});

test("out of credit rotates (HTTP 400), it is a quota wall not a bad payload", () => {
  // Magpie gateway wording when an upstream provider's balance is exhausted.
  const err = { status: 400, data: { message: "Antseed: out of credit" } };
  assert.equal(classifyError(err, "magpie", group(["a/b"])), "quota");
  assert.equal(classifyError({ status:429, message:"out of credits" }), "quota");
});

test("a 403 with consumed credits rotates, not auth", () => {
  // Real message: "Zed: Student plan credits consumed. (HTTP 403)". A 403 alone
  // used to be classified `auth` and the group never rotated to the next model.
  const err = { status: 403, data: { message: "Zed: Student plan credits consumed." } };
  assert.equal(classifyError(err, "magpie", group(["a/b"])), "quota");
});

test("a genuinely malformed request still does not rotate", () => {
  // Nothing about another model would fix a bad payload.
  assert.equal(classifyError({ status: 400, message: "messages: field required" }), "fatal");
});

test("an unrecognized error stays unknown so a typo cannot cause a model hop", () => {
  assert.equal(classifyError({ status: 418, message: "short and stout" }), "unknown");
  assert.equal(classifyError({ message: "something we have never seen before" }), "unknown");
});

// --- "Aborted Retry": OpenCode gave up on a retry and the group used to freeze ---

test("an aborted retry rotates: the route is dead for this turn", () => {
  // The Frontend BUG-11 case, verbatim: the UI shows the model in front.
  assert.equal(classifyError({ message: "magpie/auto/qwen3.8-27b: Aborted Retry" }), "model");
  assert.equal(classifyError({ message: "Aborted Retry" }), "model");
  assert.equal(classifyError({ message: "retry aborted after 3 attempts" }), "model");
  assert.equal(classifyError({ message: "Request was aborted during retry" }), "model");
});

test("a plain user abort does not rotate", () => {
  // The user pressing stop must not send the group to another model.
  assert.equal(classifyError({ message: "Aborted" }), "unknown");
  assert.equal(classifyError({ message: "Request aborted" }), "unknown");
  assert.equal(classifyError({ message: "The operation was aborted" }), "unknown");
});

test("a real 401 stays auth even when the wording mentions a retry", () => {
  assert.equal(classifyError({ message: "unauthorized: Aborted Retry", status: 401 }), "auth");
});

test("a dead route rotates:403 permission_error is not account auth", () => {
  // Real Magpie statuses: 403 permission_error "Access to model denied"
  // (AlibabaCloud), 403 "not available on the Workers Free plan" (Cloudflare).
  // Both used to hit the 401/403 status branch and freeze the group.
  assert.equal(
    classifyError(
      { status: 403, data: { message: "AlibabaCloud: Access to model denied. Please make sure you are eligible for using the model." } },
      "magpie",
      group(["a/b"]),
    ),
    "model",
  );
  assert.equal(
    classifyError(
      { status: 403, data: { message: "Cloudflare Workers AI: AiError: Model @cf/x is not available on the Workers Free plan." } },
      "magpie",
      group(["a/b"]),
    ),
    "model",
  );
});

test("an overdue upstream account rotates:400 Arrearage is not a bad payload", () => {
  // Qwen through Magpie: HTTP 400 code "Arrearage" "Access denied…". The 400
  // status used to classify `fatal` and stop the group.
  assert.equal(
    classifyError(
      { status: 400, data: { code: "Arrearage", message: "Qwen: Access denied, please make sure your account is in good standing." } },
      "magpie",
      group(["a/b"]),
    ),
    "model",
  );
  assert.equal(
    classifyError({ status: 400, message: "WorkBuddy AI: model [kimi-k3.1-pro] is not allowed for user type [personal_free_user]" }, "magpie", group(["a/b"])),
    "model",
  );
});

test("a model past end of life rotates: 410 Gone", () => {
  // NVIDIA NIM retires models with 410, which fell through to `unknown`.
  assert.equal(
    classifyError(
      { status: 410, data: { message: "NVIDIA NIM: The model 'z-ai/glm-5.3' has reached its end of life and is no longer available." } },
      "magpie",
      group(["a/b"]),
    ),
    "model",
  );
});

test("out of a brand's credits rotates (HTTP 400)", () => {
  // "You are out of AntSeed credits" has the brand between "out of" and
  // "credits", which the old `out of credits?` pattern missed.
  assert.equal(
    classifyError(
      { status: 400, message: "antseed: You are out of AntSeed credits for this request. Add funds in the AntSeed app." },
      "magpie",
      group(["a/b"]),
    ),
    "quota",
  );
});

test("a genuine 401 still stops the group as auth", () => {
  // The dead-route text branch must not swallow real credential failures.
  assert.equal(classifyError({ status: 401, message: "unauthorized" }, "magpie", group(["a/b"])), "auth");
  assert.equal(classifyError({ status: 401, message: "invalid api key" }, "magpie", group(["a/b"])), "auth");
});

test("a group matcher still wins over the built-in patterns", () => {
  const g = { ...group(["a/b"]), matchers: { magpie: "free usage" } };
  assert.equal(
    classifyError({ status: 400, message: "Free usage limit reached" }, "magpie", g),
    "quota",
  );
});
