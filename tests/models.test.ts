import { describe, expect, test } from "bun:test";
import {
	META_API_BASE_URL,
	META_PROVIDER_ID,
	MUSE_USER_AGENT,
} from "../src/meta/constants.ts";
import {
	fallbackModels,
	isNonChatModelId,
	metaFallbackCost,
	restoreProviderModels,
	toProviderModels,
} from "../src/meta/models.ts";
import type { MetaProviderModel } from "../src/meta/types.ts";
import { withMuseUserAgent } from "./muse-env.ts";

function requiredModel(
	models: MetaProviderModel[],
	index = 0,
): MetaProviderModel {
	const model = models[index];
	if (!model) throw new Error(`Expected model at index ${index}`);
	return model;
}

describe("Meta model decoding", () => {
	test("rejects non-catalog shapes without throwing", () => {
		for (const value of [
			undefined,
			null,
			false,
			[],
			42,
			"catalog",
			{},
			{ data: {} },
			{ data: null },
		]) {
			expect(toProviderModels(value)).toEqual([]);
		}
	});

	test("skips invalid entries and duplicates while preserving valid neighbors", () => {
		expect(
			toProviderModels({
				data: [
					null,
					[],
					{},
					{ id: " " },
					{ id: 12 },
					{ id: "muse-new" },
					{ id: "muse-new" },
					{ id: "hidden", metadata: { "muse-code": { is_hidden: true } } },
					{ id: "muse-next" },
				],
			}).map(({ id }) => id),
		).toEqual(["muse-new", "muse-next"]);
	});

	test("sanitizes malformed fields independently instead of corrupting provider metadata", () => {
		const [model] = toProviderModels({
			data: [
				{
					id: "muse-spark-1.3",
					metadata: {
						"muse-code": {
							name: { invalid: true },
							reasoning: "false",
							is_hidden: "true",
							modalities: { input: "image" },
							limit: { context: Infinity, output: 1.5 },
							variants: {
								high: { reasoningEffort: 42 },
								xhigh: { reasoningEffort: " " },
								max: [],
							},
							cost: { input: " ", output: -2, cached: { invalid: true } },
						},
					},
				},
			],
		});
		expect(model).toEqual(fallbackModels()[0]);
	});

	test("ignores scalar and array metadata containers", () => {
		for (const metadata of [
			null,
			"invalid",
			[],
			{ "muse-code": [] },
			{ "muse-code": "invalid" },
		]) {
			expect(
				toProviderModels({ data: [{ id: "muse-spark-1.3", metadata }] }),
			).toEqual([requiredModel(fallbackModels())]);
		}
	});

	test("preserves false reasoning, free costs and valid model-specific efforts", () => {
		const [model] = toProviderModels({
			data: [
				{
					id: "muse-future",
					metadata: {
						"muse-code": {
							name: "Future",
							reasoning: false,
							modalities: { input: ["video", "image", null] },
							cost: { input: 0, output: "0", cached: "0" },
							variants: { high: { reasoningEffort: "deep" } },
						},
					},
				},
			],
		});
		expect(model).toMatchObject({
			name: "Future",
			reasoning: false,
			input: ["text", "image"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			thinkingLevelMap: { high: "deep", max: null },
		});
	});

	test("gates server-advertised Contributor max while preserving custom effort names", async () => {
		const catalog = {
			data: [
				{
					id: "muse-spark-1.3-contributor",
					metadata: {
						"muse-code": { variants: { max: { reasoningEffort: "max" } } },
					},
				},
			],
		};
		await withMuseUserAgent(undefined, () =>
			expect(toProviderModels(catalog)[0]?.thinkingLevelMap?.max).toBeNull(),
		);
		await withMuseUserAgent("1", () =>
			expect(toProviderModels(catalog)[0]?.thinkingLevelMap?.max).toBe("max"),
		);
		await withMuseUserAgent(undefined, () =>
			expect(
				toProviderModels({
					data: [
						{
							id: "muse-spark-1.3-contributor",
							metadata: {
								"muse-code": {
									variants: { max: { reasoningEffort: "ultra" } },
								},
							},
						},
					],
				})[0]?.thinkingLevelMap?.max,
			).toBe("ultra"),
		);
	});

	test("detaches fallback model configurations and cost lookups", () => {
		const models = fallbackModels();
		const original = fallbackModels();
		const model = requiredModel(models);
		model.name = "changed";
		model.input.length = 0;
		model.cost.input = 99;
		if (model.thinkingLevelMap) model.thinkingLevelMap.high = "changed";
		if (model.compat && "supportsToolSearch" in model.compat)
			model.compat.supportsToolSearch = false;
		const cost = metaFallbackCost(model.id);
		if (cost) cost.input = 100;
		const ember = models.find(({ id }) => id === "muse-ember-1.0");
		if (ember && "tiers" in ember.cost && Array.isArray(ember.cost.tiers)) {
			if (ember.cost.tiers[0]) ember.cost.tiers[0].input = 99;
			ember.cost.tiers.length = 0;
		}
		const emberCost = metaFallbackCost("muse-ember-1.0");
		if (emberCost && "tiers" in emberCost && Array.isArray(emberCost.tiers)) {
			if (emberCost.tiers[0]) emberCost.tiers[0].output = 99;
		}
		expect(fallbackModels()).toEqual(original);
		expect(metaFallbackCost(model.id)?.input).toBe(1.25);
		expect(metaFallbackCost("muse-ember-1.0")).toMatchObject({
			input: 0.1,
			tiers: [{ inputTokensAbove: 200_000, input: 0.3, output: 1.5 }],
		});
		expect(metaFallbackCost("unknown")).toBeUndefined();
	});

	test("catalog decoding never shares nested values with later calls or fallback models", () => {
		const catalog = {
			data: [{ id: "muse-spark-1.3" }, { id: "muse-spark-1.2" }],
		};
		const models = toProviderModels(catalog);
		const model = requiredModel(models);
		model.input.length = 0;
		model.cost.input = 99;
		if (model.thinkingLevelMap) model.thinkingLevelMap.high = "changed";
		expect(requiredModel(models, 1).input).toEqual(["text", "image"]);
		expect(toProviderModels(catalog)[0]).toEqual(fallbackModels()[0]);
	});
});

describe("Meta cached model decoding", () => {
	test("preserves detached pricing tiers and ignores incomplete or malformed tiers", () => {
		const tier = {
			inputTokensAbove: 200_000,
			input: 3,
			output: 8,
			cacheRead: 0.3,
			cacheWrite: 0,
		};
		// Only unknown IDs keep cached prices; bundled IDs take theirs from the table.
		const cached = {
			...requiredModel(fallbackModels()),
			id: "muse-next-1.0",
			provider: META_PROVIDER_ID,
			api: "openai-responses",
			cost: {
				input: 1,
				output: 4,
				cacheRead: 0.1,
				cacheWrite: 0,
				tiers: [tier],
			},
		};
		const model = requiredModel(
			restoreProviderModels([
				{
					...cached,
					cost: {
						...cached.cost,
						tiers: [
							null,
							{ ...tier, inputTokensAbove: -1 },
							{ inputTokensAbove: 1 },
							{ ...tier, output: -8 },
							tier,
						],
					},
				},
			]),
		);
		expect(model.cost).toMatchObject({ tiers: [tier] });
		tier.input = 99;
		expect(model.cost).toMatchObject({ tiers: [{ input: 3 }] });
	});

	test("skips invalid/provider-mismatched/API-mismatched records and keeps valid siblings", () => {
		const valid = {
			...requiredModel(fallbackModels()),
			provider: META_PROVIDER_ID,
			api: "openai-responses",
		};
		const models = restoreProviderModels([
			null,
			[],
			{},
			{ ...valid, provider: "other" },
			{ ...valid, api: "openai-completions" },
			{ ...valid, id: "" },
			valid,
			valid,
		]);
		expect(models).toHaveLength(1);
		expect(models[0]).toMatchObject({
			id: valid.id,
			api: "openai-responses",
			baseUrl: META_API_BASE_URL,
		});
		expect("provider" in requiredModel(models)).toBe(false);
		for (const value of [null, undefined, {}, "models"])
			expect(restoreProviderModels(value)).toEqual([]);
	});

	test("pins restored models to the direct Meta endpoint whatever baseUrl was cached", () => {
		const valid = {
			...requiredModel(fallbackModels()),
			provider: META_PROVIDER_ID,
			api: "openai-responses",
		};
		const models = restoreProviderModels([
			{ ...valid, id: "muse-spark-1.3", baseUrl: "https://evil.example/v1" },
			{ ...valid, id: "muse-spark-1.2", baseUrl: "http://api.meta.ai/v1" },
		]);
		expect(models.map(({ id, baseUrl }) => [id, baseUrl])).toEqual([
			["muse-spark-1.3", META_API_BASE_URL],
			["muse-spark-1.2", META_API_BASE_URL],
		]);
	});

	test("drops cached User-Agent headers so the Muse fingerprint stays opt-in", () => {
		const valid = {
			...requiredModel(fallbackModels()),
			provider: META_PROVIDER_ID,
			api: "openai-responses",
		};
		const models = restoreProviderModels([
			{
				...valid,
				id: "muse-spark-1.3-contributor",
				headers: { "User-Agent": MUSE_USER_AGENT, "X-Cached": "yes" },
			},
			{
				...valid,
				id: "muse-wonder-1.0-contributor",
				headers: { "user-agent": MUSE_USER_AGENT },
			},
		]);
		expect(models.map(({ id, headers }) => [id, headers])).toEqual([
			["muse-spark-1.3-contributor", { "X-Cached": "yes" }],
			["muse-wonder-1.0-contributor", undefined],
		]);
	});

	test("repairs malformed cached fields and preserves valid overrides on unknown IDs", () => {
		const [model] = restoreProviderModels([
			{
				id: "muse-next-1.0",
				provider: META_PROVIDER_ID,
				api: "openai-responses",
				name: 42,
				baseUrl: 42,
				reasoning: {},
				input: "image",
				contextWindow: -1,
				maxTokens: NaN,
				cost: { input: -1, output: "7", cacheRead: null, cacheWrite: 0.5 },
				thinkingLevelMap: { high: 10, low: null, xhigh: "deep" },
				headers: { "X-Valid": "yes", "X-Invalid": 42 },
				compat: {
					supportsToolSearch: false,
					supportsDeveloperRole: "no",
					supportsMidConvoEffort: true,
					sessionAffinityFormat: "openrouter",
					promptCacheKeyMode: "enabled",
					unsafe: {},
				},
			},
		]);
		if (!model) throw new Error("Expected a restored model");
		expect(model).toMatchObject({
			name: "Muse Next 1.0",
			baseUrl: META_API_BASE_URL,
			reasoning: true,
			input: ["text"],
			contextWindow: 1_048_576,
			maxTokens: 256_000,
			cost: { input: 0, output: 7, cacheRead: 0, cacheWrite: 0.5 },
			thinkingLevelMap: { low: null, high: "high", xhigh: "deep" },
			headers: { "X-Valid": "yes" },
			compat: {
				supportsToolSearch: false,
				supportsMidConvoEffort: true,
				sessionAffinityFormat: "openrouter",
				promptCacheKeyMode: "enabled",
			},
		});
		expect(model.compat).not.toHaveProperty("unsafe");
		expect(model.compat).not.toHaveProperty("supportsDeveloperRole");
		const [invalidMode] = restoreProviderModels([
			{
				id: "muse-next-2.0",
				provider: META_PROVIDER_ID,
				api: "openai-responses",
				compat: {
					supportsMidConvoEffort: "yes",
					promptCacheKeyMode: "bogus",
				},
			},
		]);
		expect(invalidMode?.compat).not.toHaveProperty("supportsMidConvoEffort");
		expect(invalidMode?.compat).not.toHaveProperty("promptCacheKeyMode");
	});

	test("restores bundled IDs with their bundled name, price, and input over stale cached values", () => {
		// Shape 0.7.4 persisted from the bare catalog: id-derived name, text-only,
		// $0. Limits, effort names, headers, and compat still come from the cache.
		const stale = (id: string) => ({
			id,
			provider: META_PROVIDER_ID,
			api: "openai-responses",
			baseUrl: META_API_BASE_URL,
			name: id,
			reasoning: true,
			input: ["text"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			contextWindow: 1_007_997,
			maxTokens: 131_072,
			thinkingLevelMap: { high: "deep" },
			headers: { "X-Cached": "yes" },
			compat: { supportsToolSearch: false },
		});
		const byId = Object.fromEntries(
			restoreProviderModels([
				stale("muse-wonder-1.0"),
				stale("muse-ember-1.0"),
				stale("muse-ember-1.1"),
				{ ...stale("muse-spark-1.3"), cost: { input: 9, output: 9 } },
				stale("muse-next-1.0"),
			]).map((model) => [model.id, model]),
		);

		expect(byId["muse-wonder-1.0"]).toMatchObject({
			name: "Muse Wonder 1.0",
			input: ["text", "image"],
			cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 0 },
			contextWindow: 1_007_997,
			maxTokens: 131_072,
			thinkingLevelMap: { high: "deep" },
			headers: { "X-Cached": "yes" },
			compat: { supportsToolSearch: false },
		});
		expect(byId["muse-ember-1.0"]).toMatchObject({
			name: "Muse Ember 1.0",
			input: ["text", "image"],
			cost: {
				input: 0.1,
				output: 0.5,
				cacheRead: 0.004,
				cacheWrite: 0,
				tiers: [
					{
						inputTokensAbove: 200_000,
						input: 0.3,
						output: 1.5,
						cacheRead: 0.012,
						cacheWrite: 0,
					},
				],
			},
			contextWindow: 1_007_997,
			maxTokens: 131_072,
		});
		expect(byId["muse-ember-1.1"]).toMatchObject({
			name: "Muse Ember 1.1",
			input: ["text", "image"],
			cost: { input: 0.07, output: 0.35, cacheRead: 0.002, cacheWrite: 0 },
			contextWindow: 1_007_997,
			maxTokens: 131_072,
			thinkingLevelMap: { high: "deep", max: "max" },
		});
		expect(byId["muse-spark-1.3"]).toMatchObject({
			name: "Muse Spark 1.3",
			input: ["text", "image"],
			cost: { input: 1.25, output: 4.25, cacheRead: 0.15, cacheWrite: 0 },
		});
		// Unknown IDs keep what the cache says, since only the catalog knows them.
		expect(byId["muse-next-1.0"]).toMatchObject({
			name: "muse-next-1.0",
			input: ["text"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		});
	});

	test("restore applies known max policy over stale cached values", async () => {
		const cached = (id: string, max: string | null) => ({
			id,
			provider: META_PROVIDER_ID,
			api: "openai-responses",
			thinkingLevelMap: { max },
		});
		await withMuseUserAgent(undefined, () => {
			const byId = Object.fromEntries(
				restoreProviderModels([
					cached("muse-spark-1.3", null),
					cached("muse-wonder-1.0", null),
					cached("muse-wonder-full-1.0", null),
					cached("muse-ember-1.0", null),
					cached("muse-ember-1.1", null),
					cached("muse-wonder-1.0-contributor", "max"),
					cached("muse-wonder-full-1.0-contributor", "max"),
				]).map((model) => [model.id, model]),
			);
			expect(byId["muse-spark-1.3"]?.thinkingLevelMap?.max).toBe("max");
			expect(byId["muse-wonder-1.0"]?.thinkingLevelMap?.max).toBe("max");
			expect(byId["muse-wonder-full-1.0"]?.thinkingLevelMap?.max).toBe("max");
			expect(byId["muse-ember-1.0"]?.thinkingLevelMap?.max).toBe("max");
			expect(byId["muse-ember-1.1"]?.thinkingLevelMap?.max).toBe("max");
			expect(
				byId["muse-wonder-1.0-contributor"]?.thinkingLevelMap?.max,
			).toBeNull();
			expect(
				byId["muse-wonder-full-1.0-contributor"]?.thinkingLevelMap?.max,
			).toBeNull();
		});
		await withMuseUserAgent("1", () => {
			const [model] = restoreProviderModels([
				cached("muse-wonder-1.0-contributor", null),
			]);
			expect(model?.thinkingLevelMap?.max).toBe("max");
		});
	});

	test("restored nested values are detached from the cache snapshot", () => {
		const cached = {
			...requiredModel(fallbackModels()),
			provider: META_PROVIDER_ID,
			api: "openai-responses",
			headers: { "X-Test": "original" },
		};
		const snapshot = structuredClone(cached);
		const [model] = restoreProviderModels([cached]);
		if (!model) throw new Error("Expected a restored model");
		model.cost.input = 10;
		model.input.length = 0;
		if (model.thinkingLevelMap) model.thinkingLevelMap.high = "changed";
		if (model.headers) model.headers["X-Test"] = "changed";
		if (model.compat && "supportsToolSearch" in model.compat)
			model.compat.supportsToolSearch = false;
		expect(cached).toEqual(snapshot);
	});
});

describe("Meta catalog families", () => {
	const nonChatIds = ["sam-3.1", "muse-voice-transcribe-1.0", "muse-image-1.0"];

	test("recognizes the per-image, per-hour, and per-frame families by prefix", () => {
		for (const id of [
			...nonChatIds,
			"sam-4.0",
			"muse-image-1.1",
			"muse-voice-translate-2.0",
		]) {
			expect(isNonChatModelId(id), id).toBe(true);
		}
		for (const id of [
			"muse-spark-1.3",
			"muse-wonder-1.0",
			"muse-next-1.0",
			"sam",
			"samba-1.0",
		]) {
			expect(isNonChatModelId(id), id).toBe(false);
		}
	});

	test("drops non-chat catalog entries even when they carry metadata", () => {
		const models = toProviderModels({
			data: [
				{ id: "muse-spark-1.3" },
				...nonChatIds.map((id) => ({
					id,
					metadata: {
						"muse-code": {
							name: "Looks like a chat model",
							reasoning: true,
							modalities: { input: ["text", "image"] },
						},
					},
				})),
				{ id: "muse-wonder-1.0" },
			],
		});

		expect(models.map(({ id }) => id)).toEqual([
			"muse-spark-1.3",
			"muse-wonder-1.0",
		]);
	});

	test("drops non-chat models persisted by an earlier release on restore", () => {
		// Shape of the `meta` entry 0.7.4 wrote from the bare 2026-10-23 catalog.
		const persisted = [
			"muse-wonder-full-1.0-contributor",
			"muse-wonder-full-1.0",
			"muse-wonder-1.0-contributor",
			"muse-wonder-1.0",
			"sam-3.1",
			"muse-spark-1.3-contributor",
			"muse-voice-transcribe-1.0",
			"muse-spark-1.3",
			"muse-image-1.0",
			"muse-spark-1.2-contributor",
			"muse-spark-1.2",
			"muse-spark-1.1",
		].map((id) => ({
			id,
			provider: META_PROVIDER_ID,
			api: "openai-responses",
			baseUrl: META_API_BASE_URL,
			name: id,
			reasoning: true,
			input: ["text"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			contextWindow: 1_048_576,
			maxTokens: 256_000,
		}));

		const restored = restoreProviderModels(persisted).map(({ id }) => id);

		expect(restored).toEqual(
			persisted.map(({ id }) => id).filter((id) => !nonChatIds.includes(id)),
		);
		expect(restored.some(isNonChatModelId)).toBe(false);
	});

	test("bundles the Wonder models with Meta's published rate and image input", async () => {
		await withMuseUserAgent(undefined, () => {
			const byId = Object.fromEntries(
				fallbackModels().map((model) => [model.id, model]),
			);
			expect(byId["muse-wonder-1.0"]).toMatchObject({
				name: "Muse Wonder 1.0",
				input: ["text", "image"],
				cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 0 },
				contextWindow: 1_048_576,
				thinkingLevelMap: { max: "max" },
			});
			expect(metaFallbackCost("muse-wonder-1.0")?.output).toBe(20);
			// Subscription-only models have no published per-token rate.
			for (const id of [
				"muse-wonder-full-1.0",
				"muse-wonder-1.0-contributor",
				"muse-wonder-full-1.0-contributor",
			]) {
				expect(byId[id]?.cost, id).toEqual({
					input: 0,
					output: 0,
					cacheRead: 0,
					cacheWrite: 0,
				});
				expect(byId[id]?.input, id).toEqual(["text", "image"]);
			}
			expect(byId["muse-wonder-full-1.0"]?.thinkingLevelMap?.max).toBe("max");
			expect(
				byId["muse-wonder-1.0-contributor"]?.thinkingLevelMap?.max,
			).toBeNull();
			expect(
				byId["muse-wonder-full-1.0-contributor"]?.thinkingLevelMap?.max,
			).toBeNull();
		});
	});

	test("decodes bare Muse Ember 1.1 with flat pricing at any context length", async () => {
		await withMuseUserAgent(undefined, () => {
			const id = "muse-ember-1.1";
			const [model] = toProviderModels({ data: [{ id }] });
			expect(model).toMatchObject({
				name: "Muse Ember 1.1",
				input: ["text", "image"],
				contextWindow: 1_048_576,
				maxTokens: 524_288,
				thinkingLevelMap: { max: "max" },
			});
			const cost = {
				input: 0.07,
				output: 0.35,
				cacheRead: 0.002,
				cacheWrite: 0,
			};
			expect(model?.cost).toEqual(cost);
			expect(metaFallbackCost(id)).toEqual(cost);
		});
	});

	test("bundles Muse Ember 1.0 with tiered pricing, 512K output, image input, and max effort", async () => {
		const emberCost = {
			input: 0.1,
			output: 0.5,
			cacheRead: 0.004,
			cacheWrite: 0,
			tiers: [
				{
					inputTokensAbove: 200_000,
					input: 0.3,
					output: 1.5,
					cacheRead: 0.012,
					cacheWrite: 0,
				},
			],
		};
		await withMuseUserAgent(undefined, () => {
			const ember = fallbackModels().find(({ id }) => id === "muse-ember-1.0");
			expect(ember).toMatchObject({
				name: "Muse Ember 1.0",
				input: ["text", "image"],
				cost: emberCost,
				contextWindow: 1_048_576,
				maxTokens: 524_288,
				thinkingLevelMap: { max: "max" },
			});
			const [bare] = toProviderModels({ data: [{ id: "muse-ember-1.0" }] });
			expect(bare?.cost).toEqual(emberCost);
			expect(bare?.maxTokens).toBe(524_288);
			// Explicit remote cost overrides drop bundled tiers rather than mixing rates.
			const [overridden] = toProviderModels({
				data: [
					{
						id: "muse-ember-1.0",
						metadata: { "muse-code": { cost: { input: "0.2" } } },
					},
				],
			});
			expect(overridden?.cost).toEqual({
				input: 0.2,
				output: 0.5,
				cacheRead: 0.004,
				cacheWrite: 0,
			});
		});
	});
});
