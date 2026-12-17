import type { Model } from "../../src/types.ts";
import { defineProvider } from "../define.ts";

const BASE_URL = "https://llm.aihosting.mittwald.de/v1";
const NO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

// Offline seed and capability hints. The provider replaces this list with GET {baseUrl}/models at
// runtime (src/providers/mittwald.ts), which reports no vision, reasoning or tool flags, so those
// come from here for known ids. Limits and the exact ids on offer come from the live list.
// Pricing is plan-based, so cost is 0. https://developer.mittwald.de/docs/v2/platform/aihosting/models/
const MODELS: Model<"openai-completions">[] = [
	{
		id: "DeepSeek-V4.1-Flash-1214",
		name: "DeepSeek-V4.1-Flash-1214",
		reasoning: true,
		thinkingLevelMap: { max: "max" },
		input: ["text", "image"],
		contextWindow: 1048576,
		maxTokens: 131072,
	},
	{
		id: "Qwen4-35B-A3B-NVFP4",
		name: "Qwen4-35B-A3B-NVFP4",
		reasoning: true,
		thinkingLevelMap: { xhigh: "xhigh" },
		input: ["text", "image"],
		contextWindow: 1048576,
		maxTokens: 131072,
	},
	{
		id: "Qwen3.8-27B-NVFP4",
		name: "Qwen3.8-27B-NVFP4",
		reasoning: true,
		// The endpoint rejects minimal with a 400.
		thinkingLevelMap: { minimal: null, xhigh: "xhigh" },
		input: ["text", "image"],
		contextWindow: 256000,
		maxTokens: 32768,
	},
	{
		id: "Qwen3.6-35B-A3B-FP8",
		name: "Qwen3.6-35B-A3B-FP8",
		reasoning: true,
		input: ["text", "image"],
		contextWindow: 256000,
		maxTokens: 32768,
	},
	{
		id: "Kolibri-1.1",
		name: "Kolibri-1.1",
		reasoning: true,
		input: ["text"],
		contextWindow: 1048576,
		maxTokens: 65536,
	},
	{
		id: "gpt-oss-120b",
		name: "gpt-oss-120b",
		reasoning: true,
		thinkingLevelMap: { minimal: null },
		input: ["text"],
		contextWindow: 131072,
		maxTokens: 32768,
	},
	{
		id: "Ministral-3-14B-Instruct-2512",
		name: "Ministral-3-14B-Instruct-2512",
		reasoning: false,
		input: ["text", "image"],
		contextWindow: 262144,
		maxTokens: 32768,
	},
	{
		id: "Qwen3.5-0.8B",
		name: "Qwen3.5-0.8B",
		reasoning: false,
		input: ["text"],
		contextWindow: 262144,
		maxTokens: 32768,
	},
].map((model) => ({
	...model,
	api: "openai-completions",
	provider: "mittwald",
	baseUrl: BASE_URL,
	cost: NO_COST,
})) as Model<"openai-completions">[];

export default defineProvider({
	id: "mittwald",
	models: () => structuredClone(MODELS),
});
