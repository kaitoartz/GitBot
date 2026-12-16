import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { homedir } from "os";

const rawModels = `group/free-working
auto/deepseek-v4.1-flash-1017
auto/qwen3.8-omni-flash
auto/glm-5.3
auto/deepseek-v4.1-flash
auto/qwen3.8-flash
auto/kimi-k3
auto/qwen3.8-27b
auto/qwen3.8-max
auto/deepseek-v4-flash-0731
auto/qwen3.7-flash
auto/glm-5.2
auto/gpt-6-luna
auto/gpt-5.6-luna
auto/GLM-5.3-Flash
auto/deepseek-v4-flash
auto/minimax-m3.1-flash
auto/mimo-v2.6-flash
auto/nemotron-3.5-super-vl
auto/muse-ember
auto/gemini-2.5-flash
auto/gemini-2.5-flash-lite
auto/gemini-3.1-flash-lite
auto/gemini-3.5-flash-lite
auto/gpt-oss-120b
auto/mistral-nemo
auto/flint-v1.0:free
auto/nemotron-3.5-super-vl:free
auto/claude-haiku-5.5
auto/nemotron-3-ultra-550b-a55b:free
auto/nemotron-3.5-lightning:free
auto/gpt-oss-20b
commandcode-plan/deepseek/deepseek-v4-flash
commandcode-plan/deepseek/deepseek-v4-flash-vision-exp
commandcode-plan/deepseek/deepseek-v4-flash-fast
commandcode-plan/deepseek/deepseek-v4.1-flash
commandcode-plan/deepseek/deepseek-v4.1-flash-fast
commandcode-plan/minimax/minimax-m3.1-flash
commandcode-plan/ornith/ornith-1.5-122b
commandcode-plan/xiaomi/mimo-v2.6-pro
commandcode-plan/xiaomi/mimo-v2.6-flash
commandcode-plan/stepfun/Step-3.5-Flash
commandcode-plan/tencent/hy3-paid
commandcode-plan/nvidia/nemotron-3.5-super-vl
commandcode-plan/stealth/glyph-cluster:free
commandcode-plan/inclusionai/ling-3.1-flash-1019
commandcode-plan/meta/muse-ember
commandcode-plan/gpt-6-luna
commandcode-plan/z-ai/glm-5.3-flash
commandcode-plan/zai-org/GLM-5.2-Fast
commandcode-plan/Qwen/Qwen3.8-Flash
commandcode-plan/Qwen/Qwen3.8-Omni-Flash
commandcode-plan/Qwen/Qwen3.7-Flash
antigravity/gemini-2.5-flash
antigravity/gemini-2.5-flash-lite
antigravity/gemini-3-flash
antigravity/gemini-3.1-flash-lite
antigravity/gemini-3.5-flash-lite
antigravity/gemini-3.8-flash-tiered
github-copilot/gpt-5.4-nano
antseed/deepseek-v4-flash
antseed/deepseek-v4.1-flash
antseed/gemma-4-e4b
antseed/glm-5.3-flash
antseed/gpt-oss-120b
antseed/llama-3.1-8b
antseed/mistral-nemo
antseed/qwen3-235b-instruct
openrouter/baidu/ernie-5.5-flash-preview:free
openrouter/meta/muse-ember
openrouter/liquid/lfm-3-1.7b
openrouter/liquid/lfm-3-1.7b:free
openrouter/ricursiveai/ripple-65b-preview
openrouter/particle-ai/particle-1
openrouter/recursive/flint-v1.0:free
openrouter/minimax/minimax-m3.1-flash
openrouter/deepseek/deepseek-v4.1-flash-1017
openrouter/elorian/glimpse
openrouter/reflection/beam-1.0-501b-a23b
openrouter/nvidia/nemotron-3.5-super-vl
openrouter/nvidia/nemotron-3.5-super-vl:free
openrouter/xiaomi/mimo-v2.6-flash
openrouter/xiaomi/mimo-v2.5-pro
openrouter/xiaomi/mimo-v2.5
openrouter/z-ai/glm-5.3-flash
openrouter/z-ai/glm-4.7-flash
openrouter/z-ai/glm-5.2
openrouter/openai/gpt-6-luna
openrouter/deepseek/deepseek-v4-flash-0731
openrouter/inclusionai/ling-3.0-flash-vl
openrouter/anthropic/claude-haiku-5.5
openrouter/openai/gpt-5.6-luna
openrouter/nvidia/nemotron-3-ultra-550b-a55b:free
openrouter/nvidia/nemotron-3.5-lightning:free
openrouter/google/gemma-4-31b-it
openrouter/google/gemma-4-26b-a4b-it
openrouter/mistralai/mistral-nemo
openrouter/openai/gpt-oss-20b
openrouter/openai/gpt-oss-120b
openrouter/qwen/qwen3.7-flash
openrouter/inclusionai/ling-3.1-flash
nvidia/google/diffusiongemma-26b-a4b-it
nvidia/meta/llama-guard-4-12b
nvidia/minimaxai/minimax-m3.1-flash
nvidia/nvidia/ising-calibration-1.5-31b
nvidia/nvidia/llama-3.1-nemotron-safety-guard-8b-v3
nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning
nvidia/nvidia/nemotron-3-ultra-550b-a55b
nvidia/nvidia/nemotron-3.5-bolt-e4b
nvidia/nvidia/nemotron-3.5-lightning-30b-a3b
nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b
nvidia/nvidia/nemotron-parse-2.0
assembly-ai/qwen3.5-4b-32k-fast
assembly-ai/gemma-4-31b
kiro/auto
free-ai/qwen7b
free-ai/qwen-coder
free-ai/qwen3-coder
free-ai/deepseek-r1
free-ai/mistral
free-ai/qwen3-8b
free-ai/deepseek-r1-7b
free-ai/qwen-vl
free-ai/qwen25-vl
dsh-free-inseguro-prompts-no-privados/big-pickle
dsh-free-inseguro-prompts-no-privados/beam-free
dsh-free-inseguro-prompts-no-privados/flint-40b-free
dsh-free-inseguro-prompts-no-privados/nemotron-3.5-super-vl-free
dsh-free-inseguro-prompts-no-privados/nemotron-3.5-lightning-free
dsh-free-inseguro-prompts-no-privados/jev-1.13-free
dsh-free-inseguro-prompts-no-privados/deepseek-v4.1-flash-free
dsh-free-inseguro-prompts-no-privados/glm-5.3-flash-free
dsh-free-inseguro-prompts-no-privados/z-ai/glm-5.3
dsh-free-inseguro-prompts-no-privados/openai/gpt-oss-20b
dsh-free-inseguro-prompts-no-privados/z-ai/glm-5.3-flash
dsh-free-inseguro-prompts-no-privados/opencode/glm-5.3-flash-free
dsh-free-inseguro-prompts-no-privados/deepseek-ai/deepseek-v4.1-flash
dsh-free-inseguro-prompts-no-privados/moonshotai/kimi-k2.6
dsh-free-inseguro-prompts-no-privados/opencode/deepseek-v4.1-flash-free
dsh-free-inseguro-prompts-no-privados/moonshotai/kimi-k3
dsh-free-inseguro-prompts-no-privados/kilo-auto/free
dsh-free-inseguro-prompts-no-privados/nvidia/nemotron-3.5-super-vl:free
dsh-free-inseguro-prompts-no-privados/nvidia/nemotron-3.5-lightning:free
dsh-free-inseguro-prompts-no-privados/clev/nemotron-3.5-super-vl:free
dsh-free-inseguro-prompts-no-privados/poolside/laguna-s-2.1:free
dsh-free-inseguro-prompts-no-privados/poolside/laguna-xs-2.1:free
dsh-free-inseguro-prompts-no-privados/cohere/north-mini-code:free
dsh-free-inseguro-prompts-no-privados/nvidia/nemotron-3.5-content-safety:free
dsh-free-inseguro-prompts-no-privados/nvidia/nemotron-3-ultra-550b-a55b:free
dsh-free-inseguro-prompts-no-privados/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free
dsh-free-inseguro-prompts-no-privados/openrouter/free
dsh-free-inseguro-prompts-no-privados/combo:recommended-free
iteracompute/qwen/qwen3.8-27b`;

const file = join(homedir(), ".gitbot", "routing-groups.json");
const data = JSON.parse(readFileSync(file, "utf8"));
const groups = Array.isArray(data) ? data : data.groups;

const newModels = rawModels.split("\n").map((l) => l.trim()).filter(Boolean).map((m) => (m.startsWith("magpie/") ? m : "magpie/" + m));

for (const g of groups) {
  g.models = newModels;
}

writeFileSync(file, JSON.stringify(data, null, 2));
console.log(`✅ Actualizados ${groups.length} grupos de ruteo con la lista maestra multi-proveedor.`);
