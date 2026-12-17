import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryCredentialStore } from "../src/auth/credential-store.ts";
import { createModels } from "../src/models.ts";
import { InMemoryModelsStore } from "../src/models-store.ts";
import { MITTWALD_BASE_URL, mittwaldProvider } from "../src/providers/mittwald.ts";

function listResponse(data: unknown[]): Response {
	return new Response(JSON.stringify({ object: "list", data }), {
		status: 200,
		headers: { "content-type": "application/json" },
	});
}

async function modelsWithKey(store = new InMemoryModelsStore()) {
	const credentials = new InMemoryCredentialStore();
	await credentials.modify("mittwald", async () => ({ type: "api_key", key: "test-key" }));
	const models = createModels({ credentials, modelsStore: store });
	models.setProvider(mittwaldProvider());
	return models;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("mittwald provider", () => {
	it("ships a fallback catalog before any refresh", () => {
		const ids = mittwaldProvider()
			.getModels()
			.map((model) => model.id);
		expect(ids).toContain("DeepSeek-V4.1-Flash-1214");
		expect(ids).not.toContain("GLM-OCR");
	});

	it("replaces the fallback with the chat models the endpoint lists", async () => {
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(
				listResponse([
					{ id: "DeepSeek-V4.1-Flash-1214", mode: "chat", max_input_tokens: 1000000, max_output_tokens: 262144 },
					{ id: "brand-new-chat", mode: "chat", max_input_tokens: 65536, max_output_tokens: 200000 },
					{ id: "GLM-OCR", mode: "chat", max_input_tokens: 8192, max_output_tokens: 8192 },
					{ id: "Qwen3-Embedding-8B", mode: "embedding", max_input_tokens: 32768, max_output_tokens: 32768 },
					{ id: "no-mode" },
				]),
			);
		const models = await modelsWithKey();

		const result = await models.refresh({ providers: ["mittwald"] });

		expect(result.errors).toEqual(new Map());
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe(`${MITTWALD_BASE_URL}/models`);
		expect((init?.headers as Record<string, string>).authorization).toBe("Bearer test-key");
		// Retired fallback models do not reappear; GLM-OCR and non-chat modes are dropped.
		expect(models.getModels("mittwald").map((model) => model.id)).toEqual([
			"DeepSeek-V4.1-Flash-1214",
			"brand-new-chat",
		]);
		// A known id keeps its capability hints and takes the live context window.
		expect(models.getModel("mittwald", "DeepSeek-V4.1-Flash-1214")).toMatchObject({
			input: ["text", "image"],
			reasoning: true,
			contextWindow: 1000000,
			maxTokens: 131072,
		});
		// An unknown id gets the defaults, with the output budget capped at half the window.
		expect(models.getModel("mittwald", "brand-new-chat")).toMatchObject({
			api: "openai-completions",
			baseUrl: MITTWALD_BASE_URL,
			reasoning: true,
			input: ["text"],
			contextWindow: 65536,
			maxTokens: 32768,
		});
	});

	it("keeps the previous models when the list request fails or lists no chat model", async () => {
		const models = await modelsWithKey();
		const before = models.getModels("mittwald").map((model) => model.id);

		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("nope", { status: 401 }));
		const failed = await models.refresh({ providers: ["mittwald"] });
		expect(failed.errors.get("mittwald")).toMatchObject({ code: "model_source" });
		expect(models.getModels("mittwald").map((model) => model.id)).toEqual(before);

		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			listResponse([{ id: "Qwen3-Embedding-8B", mode: "embedding" }]),
		);
		await models.refresh({ providers: ["mittwald"] });
		expect(models.getModels("mittwald").map((model) => model.id)).toEqual(before);
	});

	it("restores the cached list without network access", async () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			listResponse([{ id: "cached-model", mode: "chat", max_input_tokens: 32768, max_output_tokens: 8192 }]),
		);
		const store = new InMemoryModelsStore();
		await (await modelsWithKey(store)).refresh({ providers: ["mittwald"] });

		const fresh = await modelsWithKey(store);
		await fresh.refresh({ providers: ["mittwald"], allowNetwork: false });

		expect(fresh.getModels("mittwald").map((model) => model.id)).toEqual(["cached-model"]);
	});

	it("does not call the endpoint without a key", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch");
		const models = createModels({ credentials: new InMemoryCredentialStore() });
		models.setProvider(mittwaldProvider());

		await models.refresh({ providers: ["mittwald"] });

		expect(fetchMock).not.toHaveBeenCalled();
	});
});
