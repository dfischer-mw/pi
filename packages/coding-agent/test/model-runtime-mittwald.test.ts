import { InMemoryCredentialStore } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelRuntime } from "../src/core/model-runtime.ts";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("ModelRuntime mittwald discovery", () => {
	// The runtime wrapped every built-in provider in the pi.dev catalog overlay, whose refresh replaced
	// mittwald's own: pi.dev answered 404 and an empty list was stored, so discovery never showed up.
	it("lists models discovered from the mittwald endpoint, not only the shipped ones", async () => {
		const requested: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = String(input);
			requested.push(url);
			if (!url.startsWith("https://llm.aihosting.mittwald.de/v1/models")) return new Response("{}", { status: 404 });
			return new Response(
				JSON.stringify({
					data: [
						{ id: "Qwen3.5-122B-A10B-FP8", mode: "chat", max_input_tokens: 245760, max_output_tokens: 245760 },
					],
				}),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		});
		const credentials = new InMemoryCredentialStore();
		await credentials.modify("mittwald", async () => ({ type: "api_key", key: "test-key" }));
		const runtime = await ModelRuntime.create({ credentials, modelsPath: null });

		await runtime.refresh({ allowNetwork: true, providers: ["mittwald"] });

		expect(requested).toContain("https://llm.aihosting.mittwald.de/v1/models");
		expect(runtime.getModels("mittwald").map((model) => model.id)).toEqual(["Qwen3.5-122B-A10B-FP8"]);
		expect(runtime.getModels("mittwald")[0]).toMatchObject({
			input: ["text"],
			contextWindow: 245760,
			maxTokens: 122880,
		});
	});
});
