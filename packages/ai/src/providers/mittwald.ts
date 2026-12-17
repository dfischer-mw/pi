import { openAICompletionsApi } from "../api/openai-completions.lazy.ts";
import { envApiKeyAuth } from "../auth/helpers.ts";
import type { Provider } from "../models.ts";
import type { Model } from "../types.ts";
import { isModelType } from "../utils/model-operations.ts";
import { ModelsError } from "../utils/models-error.ts";
import { MITTWALD_MODELS } from "./mittwald.models.ts";

export const MITTWALD_BASE_URL = "https://llm.aihosting.mittwald.de/v1";

const MODELS_TIMEOUT_MS = 15_000;
// The default output budget never exceeds this or half the context window, so a large
// `max_output_tokens` does not leave no room for the prompt.
const MAX_DEFAULT_OUTPUT_TOKENS = 131072;
const FALLBACK_CONTEXT_WINDOW = 128000;
const FALLBACK_MAX_TOKENS = 16384;
// Chat mode, but OCR only: no tool calling.
const EXCLUDED_ID = /^glm-ocr/i;

/** The fields pi reads from an entry of mittwald's `GET /v1/models`. */
interface MittwaldListedModel {
	id: string;
	mode?: string;
	max_input_tokens?: number;
	max_output_tokens?: number;
}

function positiveInt(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

/**
 * Chat models from a `GET /v1/models` body. The endpoint reports limits but no capabilities, so known
 * ids take reasoning, input and thinking levels from the shipped catalog and unknown ids default to a
 * text-only reasoning model with tools. Embedding, rerank, audio and decision models are dropped.
 */
export function mittwaldModelsFromList(
	body: unknown,
	id: string,
	baseUrl: string,
	hints: ReadonlyMap<string, Model<"openai-completions">>,
): Model<"openai-completions">[] {
	const data = typeof body === "object" && body !== null && "data" in body ? body.data : undefined;
	if (!Array.isArray(data)) throw new ModelsError("model_source", "Invalid mittwald model list response");
	const models: Model<"openai-completions">[] = [];
	for (const entry of data as unknown[]) {
		if (typeof entry !== "object" || entry === null) continue;
		const listed = entry as Partial<MittwaldListedModel>;
		if (typeof listed.id !== "string" || listed.mode !== "chat" || EXCLUDED_ID.test(listed.id)) continue;
		const hint = hints.get(listed.id);
		const contextWindow = positiveInt(listed.max_input_tokens) ?? hint?.contextWindow ?? FALLBACK_CONTEXT_WINDOW;
		const listedOutput = positiveInt(listed.max_output_tokens);
		const defaultOutput =
			hint?.maxTokens ??
			Math.min(listedOutput ?? FALLBACK_MAX_TOKENS, MAX_DEFAULT_OUTPUT_TOKENS, Math.floor(contextWindow / 2));
		models.push({
			id: listed.id,
			name: listed.id,
			api: "openai-completions",
			provider: id,
			baseUrl,
			reasoning: hint?.reasoning ?? true,
			...(hint?.thinkingLevelMap && { thinkingLevelMap: hint.thinkingLevelMap }),
			input: hint?.input ?? ["text"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			contextWindow,
			maxTokens: listedOutput ? Math.min(defaultOutput, listedOutput) : defaultOutput,
		});
	}
	return models;
}

/**
 * mittwald AI Hosting. The shipped catalog is the offline fallback; the models the endpoint lists
 * replace it once known, so models mittwald adds or retires need no pi release.
 */
export function mittwaldProvider(): Provider<"openai-completions"> {
	const id = "mittwald";
	const baselineModels = Object.values(MITTWALD_MODELS) as Model<"openai-completions">[];
	const hints = new Map(baselineModels.map((model) => [model.id, model]));
	let dynamicModels: readonly Model<"openai-completions">[] | undefined;
	const streams = openAICompletionsApi();

	return {
		id,
		name: "mittwald AI Hosting",
		baseUrl: MITTWALD_BASE_URL,
		auth: { apiKey: envApiKeyAuth("mittwald AI Hosting API key", ["MITTWALD_API_KEY"]) },
		getModels: () => dynamicModels ?? baselineModels,
		refreshModels: async (context) => {
			if (context.stored) {
				const restored = context.stored.models.filter(
					(model): model is Model<"openai-completions"> => model.provider === id && isModelType(model, "chat"),
				);
				const published =
					restored.length === 0 ||
					(await context.publish({
						update: () => {
							dynamicModels = restored;
						},
					}));
				if (!published) return;
			}
			const key = context.credential?.type === "api_key" ? context.credential.key : undefined;
			if (!context.allowNetwork || context.signal.aborted || !key) return;
			const baseUrl = (context.baseUrl ?? MITTWALD_BASE_URL).replace(/\/+$/, "");
			const response = await fetch(`${baseUrl}/models`, {
				headers: { accept: "application/json", authorization: `Bearer ${key}` },
				signal: AbortSignal.any([context.signal, AbortSignal.timeout(MODELS_TIMEOUT_MS)]),
			});
			if (!response.ok) {
				throw new ModelsError("model_source", `mittwald model list request failed: ${response.status}`);
			}
			const refreshed = mittwaldModelsFromList(await response.json(), id, baseUrl, hints);
			// An empty list keeps the previous one rather than leaving no model to select.
			if (refreshed.length === 0 || context.signal.aborted) return;
			await context.publish({
				persist: { models: refreshed, checkedAt: Date.now() },
				update: () => {
					dynamicModels = refreshed;
				},
			});
		},
		chatApis: ["openai-completions"],
		stream: (model, context, options) => streams.stream(model, context, options),
		streamSimple: (model, context, options) => streams.streamSimple(model, context, options),
	};
}
