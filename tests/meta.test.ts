/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import type {
	ModelsStoreEntry,
	RefreshModelsContext,
} from "@earendil-works/pi-ai";
import {
	createMetaProviderConfig,
	isNonChatModelId,
	loginMeta,
	META_API_BASE_URL,
	META_MODEL_CATALOG_URL,
	META_PROVIDER_ID,
	mintMetaApiKey,
	refreshMetaModels,
	refreshMetaToken,
	toProviderModels,
} from "../extensions/meta.ts";
import { resolveLiveMetaApiKey } from "./live-key.ts";
import { withMuseUserAgent } from "./muse-env.ts";

const LIVE_CATALOG_SNAPSHOT_2026_08_10 = [
	"muse-spark-1.3",
	"muse-spark-1.3-contributor",
	"muse-spark-1.2",
	"muse-spark-1.2-contributor",
	"muse-spark-1.1",
];
/** GET /v1/models on 2026-10-23: bare entries, in the server's order, with no muse-code metadata. */
const LIVE_CATALOG_SNAPSHOT_2026_10_23 = [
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
];
/** GET /v1/models on 2026-12-01: adds muse-ember-1.0 to the bare catalog. */
const LIVE_CATALOG_SNAPSHOT_2026_12_01 = [
	"muse-ember-1.0",
	...LIVE_CATALOG_SNAPSHOT_2026_10_23,
];
/** Chat IDs from Pi's refreshed Meta cache, after filtering non-chat families. */
const CACHED_CHAT_IDS_2026_12_12 = [
	"muse-ember-1.1",
	"muse-ember-1.0",
	"muse-wonder-1.0",
	"muse-spark-1.3-contributor",
	"muse-spark-1.3",
	"muse-spark-1.2-contributor",
	"muse-spark-1.2",
	"muse-spark-1.1",
];
/** Billed per image, audio hour, or video frame; never chat models. */
const NON_CHAT_IDS_2026_10_23 = [
	"sam-3.1",
	"muse-voice-transcribe-1.0",
	"muse-image-1.0",
];
const liveApiKey = resolveLiveMetaApiKey();
const liveCatalogTest = liveApiKey ? test : test.skip;

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

describe("Meta OAuth provider", () => {
	test("maps the Muse catalog into Pi model metadata", () => {
		const models = toProviderModels({
			data: [
				{
					id: "muse-spark-test",
					metadata: {
						"muse-code": {
							name: "Muse Spark Test",
							reasoning: true,
							modalities: { input: ["text", "image"] },
							limit: { context: 123_000, output: 45_000 },
							variants: { high: { reasoningEffort: "deep" } },
							cost: { input: "1.25", output: "4.25", cached: "0.15" },
						},
					},
				},
				{ id: "hidden", metadata: { "muse-code": { is_hidden: true } } },
			],
		});

		expect(models).toHaveLength(1);
		expect(models[0]).toMatchObject({
			id: "muse-spark-test",
			name: "Muse Spark Test",
			input: ["text", "image"],
			contextWindow: 123_000,
			maxTokens: 45_000,
			cost: { input: 1.25, output: 4.25, cacheRead: 0.15, cacheWrite: 0 },
			thinkingLevelMap: { off: null, high: "deep", max: null },
			compat: { supportsReasoningEffort: true, supportsToolSearch: true },
		});
	});

	// Live-probed 2026-09-06: POST /v1/responses accepts reasoning.effort
	// "max" on muse-spark-1.3 with any User-Agent. Live-probed 2026-09-25:
	// muse-spark-1.3-contributor accepts "max" only when the request
	// carries the Muse User-Agent fingerprint, so it is exposed only when
	// META_MUSE_USER_AGENT opts in (covered in meta-cache.test.ts). Every
	// other Muse Spark model 400s with "Supported values: [minimal, low,
	// medium, high, xhigh]". The bare catalog carries no variants block, so
	// known IDs inherit max support from their bundled fallbacks, which the
	// known-max policy in muse-policy.ts re-applies on every list, while
	// custom server-advertised effort names still win. Literal Contributor
	// max always requires opt-in.
	test("exposes max effort only where the model supports it", async () => {
		const models = await withMuseUserAgent(undefined, () =>
			toProviderModels({
				data: [
					{ id: "muse-spark-1.3" },
					{ id: "muse-spark-1.3-contributor" },
					{ id: "muse-spark-1.2" },
					{ id: "muse-spark-1.2-contributor" },
					{ id: "muse-wonder-1.0" },
					{ id: "muse-wonder-full-1.0" },
					{ id: "muse-wonder-1.0-contributor" },
					{ id: "muse-wonder-full-1.0-contributor" },
					{ id: "muse-ember-1.0" },
					{ id: "muse-ember-1.1" },
					{
						id: "muse-spark-future",
						metadata: {
							"muse-code": { variants: { max: { reasoningEffort: "ultra" } } },
						},
					},
				],
			}),
		);

		expect(models).toHaveLength(11);
		const byId = Object.fromEntries(models.map((m) => [m.id, m]));
		expect(byId["muse-spark-1.3"]?.thinkingLevelMap).toMatchObject({
			xhigh: "xhigh",
			max: "max",
		});
		expect(byId["muse-spark-1.3-contributor"]?.thinkingLevelMap).toMatchObject({
			xhigh: "xhigh",
			max: null,
		});
		expect(byId["muse-spark-1.2"]?.thinkingLevelMap).toMatchObject({
			xhigh: "xhigh",
			max: null,
		});
		expect(byId["muse-spark-1.2-contributor"]?.thinkingLevelMap).toMatchObject({
			xhigh: "xhigh",
			max: null,
		});
		for (const id of [
			"muse-wonder-1.0",
			"muse-wonder-full-1.0",
			"muse-ember-1.0",
			"muse-ember-1.1",
		]) {
			expect(byId[id]?.thinkingLevelMap).toMatchObject({
				xhigh: "xhigh",
				max: "max",
			});
		}
		for (const id of [
			"muse-wonder-1.0-contributor",
			"muse-wonder-full-1.0-contributor",
		]) {
			expect(byId[id]?.thinkingLevelMap).toMatchObject({
				xhigh: "xhigh",
				max: null,
			});
		}
		expect(byId["muse-spark-future"]?.thinkingLevelMap).toMatchObject({
			max: "ultra",
		});

		const optedIn = await withMuseUserAgent("1", () =>
			toProviderModels({
				data: [
					{ id: "muse-wonder-1.0-contributor" },
					{ id: "muse-wonder-full-1.0-contributor" },
				],
			}),
		);
		for (const model of optedIn)
			expect(model.thinkingLevelMap?.max).toBe("max");
	});

	test("maps known bare catalog entries to complete bundled metadata", () => {
		const bundled = new Map(
			createMetaProviderConfig().models.map((model) => [model.id, model]),
		);
		const seen = new Set<string>();
		// Catalogs can omit bundled IDs. Preserve each list's membership and order.
		for (const ids of [
			LIVE_CATALOG_SNAPSHOT_2026_12_01,
			CACHED_CHAT_IDS_2026_12_12,
		]) {
			const models = toProviderModels({ data: ids.map((id) => ({ id })) });
			const chatIds = ids.filter((id) => !NON_CHAT_IDS_2026_10_23.includes(id));
			expect(models.map(({ id }) => id)).toEqual(chatIds);
			for (const model of models) {
				expect(bundled.get(model.id), model.id).toEqual(model);
				seen.add(model.id);
			}
		}
		expect(seen).toEqual(new Set(bundled.keys()));
	});

	test("maps unknown IDs with incomplete metadata to fallback defaults", () => {
		const models = toProviderModels({
			data: [
				{ id: "muse-bare-unknown" },
				{ id: "muse-empty-metadata", metadata: { "muse-code": {} } },
				{
					id: "muse-missing-limits",
					metadata: {
						"muse-code": { cost: { input: "1", output: "2" } },
					},
				},
				{
					id: "muse-missing-output-cost",
					metadata: {
						"muse-code": {
							limit: { context: 123_000, output: 45_000 },
							cost: { input: "1" },
						},
					},
				},
				{
					id: "muse-blank-input-cost",
					metadata: {
						"muse-code": {
							limit: { context: 123_000, output: 45_000 },
							cost: { input: " ", output: "2" },
						},
					},
				},
				{
					id: "muse-metadata-unknown",
					metadata: {
						"muse-code": {
							name: "Muse Metadata Unknown",
							modalities: { input: ["text"] },
							limit: { context: 123_000, output: 45_000 },
							cost: { input: "1", output: "2", cached: "0.1" },
						},
					},
				},
			],
		});

		// Relaxed gate: every non-hidden id is emitted; missing fields fall back.
		expect(models).toHaveLength(6);
		const byId = Object.fromEntries(models.map((m) => [m.id, m]));
		expect(byId["muse-bare-unknown"]).toMatchObject({
			contextWindow: 1_048_576,
			maxTokens: 256_000,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		});
		expect(byId["muse-empty-metadata"]).toMatchObject({
			contextWindow: 1_048_576,
			maxTokens: 256_000,
		});
		expect(byId["muse-missing-limits"]).toMatchObject({
			contextWindow: 1_048_576,
			maxTokens: 256_000,
			cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
		});
		expect(byId["muse-missing-output-cost"]).toMatchObject({
			contextWindow: 123_000,
			maxTokens: 45_000,
			cost: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 },
		});
		// Blank/whitespace cost strings are treated as missing → fallback, not 0-as-free.
		expect(byId["muse-blank-input-cost"]).toMatchObject({
			contextWindow: 123_000,
			maxTokens: 45_000,
			cost: { input: 0, output: 2, cacheRead: 0, cacheWrite: 0 },
		});
		expect(byId["muse-metadata-unknown"]).toMatchObject({
			id: "muse-metadata-unknown",
			name: "Muse Metadata Unknown",
			contextWindow: 123_000,
			maxTokens: 45_000,
			cost: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0 },
		});
	});

	test("bundled fallbacks and the non-chat filter cover every live catalog snapshot", () => {
		const fallbackIDs = new Set(
			(createMetaProviderConfig().models ?? []).map((model) => model.id),
		);

		for (const id of [
			...LIVE_CATALOG_SNAPSHOT_2026_08_10,
			...LIVE_CATALOG_SNAPSHOT_2026_10_23,
			...LIVE_CATALOG_SNAPSHOT_2026_12_01,
			...CACHED_CHAT_IDS_2026_12_12,
		]) {
			expect(
				fallbackIDs.has(id) || isNonChatModelId(id),
				`${id} needs a bundled definition or a non-chat prefix`,
			).toBe(true);
		}
		for (const id of NON_CHAT_IDS_2026_10_23) {
			expect(isNonChatModelId(id), id).toBe(true);
			expect(fallbackIDs.has(id), id).toBe(false);
		}
	});

	test("persists fetched models with complete provider metadata", async () => {
		let persisted: ModelsStoreEntry | undefined;
		const context = {
			credential: { type: "api_key", key: "model-api-key" },
			store: {
				read: async () => persisted,
				write: async (entry: ModelsStoreEntry) => {
					persisted = entry;
				},
				delete: async () => {
					persisted = undefined;
				},
			},
			allowNetwork: true,
			signal: new AbortController().signal,
		} as unknown as RefreshModelsContext;
		const before = Date.now();
		const models = await refreshMetaModels(context, (async () =>
			jsonResponse({
				data: [{ id: "muse-spark-1.2" }],
			})) as unknown as typeof fetch);

		expect(models).toHaveLength(1);
		expect(persisted?.checkedAt).toBeGreaterThanOrEqual(before);
		expect(persisted?.models).toHaveLength(1);
		expect(persisted?.models[0]).toMatchObject({
			id: "muse-spark-1.2",
			provider: META_PROVIDER_ID,
			api: "openai-responses",
			baseUrl: META_API_BASE_URL,
			contextWindow: 1_048_576,
		});
	});

	test("restores persisted models when network refresh is unavailable", async () => {
		const fallback = (createMetaProviderConfig().models ?? [])[0];
		if (!fallback) throw new Error("Meta fallback model is required");
		let fetchCalled = false;
		const context = {
			credential: { type: "api_key", key: "model-api-key" },
			store: {
				read: async () => ({
					models: [
						{
							...fallback,
							provider: META_PROVIDER_ID,
							api: "openai-responses" as const,
							baseUrl: META_API_BASE_URL,
						},
					],
					checkedAt: Date.now(),
				}),
				write: async () => {},
				delete: async () => {},
			},
			allowNetwork: false,
			signal: new AbortController().signal,
		} as unknown as RefreshModelsContext;
		const models = await refreshMetaModels(context, (async () => {
			fetchCalled = true;
			throw new Error("network should not be used");
		}) as unknown as typeof fetch);

		expect(fetchCalled).toBe(false);
		expect(models).toHaveLength(1);
		expect(models[0]).toMatchObject({
			id: fallback.id,
			api: "openai-responses",
			baseUrl: META_API_BASE_URL,
			contextWindow: fallback.contextWindow,
		});
		expect(models[0]).not.toHaveProperty("provider");
	});

	// Pi 0.84 replaced the 0.83 `store` read/write pair with an immutable
	// `stored` snapshot plus generation-checked `publish`. The package supports
	// both, so both refresh-context shapes need coverage.
	test("publishes fetched models through the Pi 0.84 refresh context", async () => {
		const published: Array<{ persist?: ModelsStoreEntry | null }> = [];
		const context = {
			credential: { type: "api_key", key: "model-api-key" },
			publish: async (publication: { persist?: ModelsStoreEntry | null }) => {
				published.push(publication);
				return true;
			},
			allowNetwork: true,
			signal: new AbortController().signal,
		} as unknown as RefreshModelsContext;
		const before = Date.now();
		const models = await refreshMetaModels(context, (async () =>
			jsonResponse({
				data: [{ id: "muse-spark-1.2" }],
			})) as unknown as typeof fetch);

		expect("store" in context).toBe(false);
		expect(models).toHaveLength(1);
		expect(published).toHaveLength(1);
		expect(published[0]?.persist?.checkedAt).toBeGreaterThanOrEqual(before);
		expect(published[0]?.persist?.models).toHaveLength(1);
		expect(published[0]?.persist?.models[0]).toMatchObject({
			id: "muse-spark-1.2",
			provider: META_PROVIDER_ID,
			api: "openai-responses",
			baseUrl: META_API_BASE_URL,
			contextWindow: 1_048_576,
		});
	});

	test("restores the Pi 0.84 stored snapshot without network access", async () => {
		const fallback = (createMetaProviderConfig().models ?? [])[0];
		if (!fallback) throw new Error("Meta fallback model is required");
		let fetchCalled = false;
		let publishCalled = false;
		const context = {
			credential: { type: "api_key", key: "model-api-key" },
			stored: {
				models: [
					{
						...fallback,
						provider: META_PROVIDER_ID,
						api: "openai-responses" as const,
						baseUrl: META_API_BASE_URL,
					},
				],
				checkedAt: Date.now(),
			},
			publish: async () => {
				publishCalled = true;
				return true;
			},
			allowNetwork: false,
			signal: new AbortController().signal,
		} as unknown as RefreshModelsContext;
		const models = await refreshMetaModels(context, (async () => {
			fetchCalled = true;
			throw new Error("network should not be used");
		}) as unknown as typeof fetch);

		expect("store" in context).toBe(false);
		expect(fetchCalled).toBe(false);
		expect(publishCalled).toBe(false);
		expect(models).toHaveLength(1);
		expect(models[0]).toMatchObject({
			id: fallback.id,
			api: "openai-responses",
			baseUrl: META_API_BASE_URL,
			contextWindow: fallback.contextWindow,
		});
		expect(models[0]).not.toHaveProperty("provider");
	});

	test("does not persist an empty catalog and restores the previous cache", async () => {
		const fallback = (createMetaProviderConfig().models ?? [])[0];
		if (!fallback) throw new Error("Meta fallback model is required");
		const cached: ModelsStoreEntry = {
			models: [
				{
					...fallback,
					provider: META_PROVIDER_ID,
					api: "openai-responses" as const,
					baseUrl: META_API_BASE_URL,
				},
			],
			checkedAt: Date.now(),
		};
		let persisted: ModelsStoreEntry | undefined = cached;
		const context = {
			credential: { type: "api_key", key: "model-api-key" },
			store: {
				read: async () => persisted,
				write: async (entry: ModelsStoreEntry) => {
					persisted = entry;
				},
				delete: async () => {
					persisted = undefined;
				},
			},
			allowNetwork: true,
			signal: new AbortController().signal,
		} as unknown as RefreshModelsContext;
		const models = await refreshMetaModels(context, (async () =>
			jsonResponse({ data: [] })) as unknown as typeof fetch);

		expect(models).toHaveLength(1);
		expect(models[0]?.id).toBe(fallback.id);
		expect(persisted).toBe(cached);
	});

	test("restores the persisted catalog when a network refresh fails", async () => {
		const fallback = (createMetaProviderConfig().models ?? [])[0];
		if (!fallback) throw new Error("Meta fallback model is required");
		const context = {
			credential: { type: "api_key", key: "model-api-key" },
			store: {
				read: async () => ({
					models: [
						{
							...fallback,
							provider: META_PROVIDER_ID,
							api: "openai-responses" as const,
							baseUrl: META_API_BASE_URL,
						},
					],
					checkedAt: Date.now(),
				}),
				write: async () => {
					throw new Error("should not persist a failed refresh");
				},
				delete: async () => {},
			},
			allowNetwork: true,
			signal: new AbortController().signal,
		} as unknown as RefreshModelsContext;
		const models = await refreshMetaModels(context, (async () => {
			throw new Error("catalog unreachable");
		}) as unknown as typeof fetch);

		expect(models).toHaveLength(1);
		expect(models[0]?.id).toBe(fallback.id);
	});

	test("treats a Pi 0.84 AbortSignal as cancellation, not a fetch mock", async () => {
		await expect(
			refreshMetaToken(
				{
					refresh: "identity-token",
					access: "old-key",
					expires: Date.now(),
				},
				AbortSignal.abort(),
			),
		).rejects.toThrow("Meta token refresh was cancelled");
	});

	test("still accepts a fetch mock in the refreshToken second argument", async () => {
		const credentials = await refreshMetaToken(
			{
				refresh: "identity-token",
				access: "old-key",
				expires: Date.now(),
			},
			(async () =>
				jsonResponse({ api_key: "rotated-key" })) as unknown as typeof fetch,
		);
		expect(credentials.access).toBe("rotated-key");
		expect(credentials.refresh).toBe("identity-token");
	});

	// Canary for catalog drift: a new chat ID needs a bundled definition (the
	// live catalog carries no metadata to describe it), and a new non-token
	// family needs a prefix so it stays out of the chat model list.
	liveCatalogTest(
		"live catalog IDs are bundled chat models or filtered non-chat families",
		async () => {
			if (!liveApiKey) throw new Error("A live Meta API key is required");
			const response = await fetch(META_MODEL_CATALOG_URL, {
				headers: {
					Accept: "application/json",
					Authorization: `Bearer ${liveApiKey}`,
					"x-api-version": "1.0.0",
				},
			});
			if (!response.ok) {
				throw new Error(`Meta model catalog failed (HTTP ${response.status})`);
			}
			const body = (await response.json()) as {
				data?: Array<{ id?: unknown }>;
			};
			const liveIDs = (body.data ?? []).flatMap((entry) =>
				typeof entry.id === "string" && entry.id ? [entry.id] : [],
			);
			const fallbackIDs = new Set(
				(createMetaProviderConfig().models ?? []).map((model) => model.id),
			);

			expect(liveIDs).not.toHaveLength(0);
			expect(
				liveIDs.filter((id) => !fallbackIDs.has(id) && !isNonChatModelId(id)),
			).toEqual([]);
			const decoded = toProviderModels(body).map((model) => model.id);
			expect(decoded).toEqual(liveIDs.filter((id) => !isNonChatModelId(id)));
			expect(decoded.some(isNonChatModelId)).toBe(false);
		},
	);

	test("enables tool search for fallback models", () => {
		const models = createMetaProviderConfig().models ?? [];

		expect(models).not.toHaveLength(0);
		expect(
			models.every((model) => {
				const compat = model.compat;
				return (
					compat !== undefined &&
					"supportsToolSearch" in compat &&
					compat.supportsToolSearch === true
				);
			}),
		).toBe(true);
	});

	test("runs device login, polls, and mints a Model API key", async () => {
		const requests: Array<{ url: string; authorization?: string }> = [];
		const responses = [
			jsonResponse({
				device_code: "device-token",
				user_code: "ABCD-1234",
				verification_uri: "https://auth.meta.com/device",
				verification_uri_complete:
					"https://auth.meta.com/device?code=ABCD-1234",
				expires_in: 900,
				interval: 1,
			}),
			jsonResponse({ error: "authorization_pending" }, 400),
			jsonResponse({ access_token: "identity-token" }),
			jsonResponse({
				api_key: "model-api-key",
				base_url: "https://api.meta.ai/v1",
			}),
		];
		const fetchMock = (async (
			input: string | URL | Request,
			init?: RequestInit,
		) => {
			const headers = new Headers(init?.headers);
			requests.push({
				url: String(input),
				authorization: headers.get("Authorization") ?? undefined,
			});
			const response = responses.shift();
			if (!response) throw new Error("Unexpected request");
			return response;
		}) as unknown as typeof fetch;
		const deviceCodes: unknown[] = [];
		const credentials = await loginMeta(
			{
				onAuth() {},
				onDeviceCode(value: unknown) {
					deviceCodes.push(value);
				},
				onPrompt: async () => "",
				onSelect: async () => undefined,
			},
			fetchMock,
			async () => {},
		);

		expect(deviceCodes).toEqual([
			{
				userCode: "ABCD-1234",
				verificationUri: "https://auth.meta.com/device?code=ABCD-1234",
				intervalSeconds: 1,
				expiresInSeconds: 900,
			},
		]);
		expect(credentials.refresh).toBe("identity-token");
		expect(credentials.access).toBe("model-api-key");
		expect(requests.at(-1)?.authorization).toBe("Bearer identity-token");
	});

	for (const status of [401, 403]) {
		test(`directs expired ${status} sessions back to /login meta`, async () => {
			const fetchMock = (async () =>
				jsonResponse(
					{ error: "invalid_token", error_description: "Identity expired" },
					status,
				)) as unknown as typeof fetch;
			await expect(
				refreshMetaToken(
					{
						refresh: "expired-identity-token",
						access: "expired-api-key",
						expires: Date.now(),
					},
					fetchMock,
				),
			).rejects.toThrow(
				`Meta session expired (HTTP ${status}); run /login meta again: Identity expired`,
			);
		});
	}

	test("reports account setup when minting yields no API key", async () => {
		const fetchMock = (async () =>
			jsonResponse({
				require_payment: true,
				action_url: "https://dev.meta.ai/billing",
			})) as unknown as typeof fetch;
		await expect(mintMetaApiKey("identity-token", fetchMock)).rejects.toThrow(
			"Complete setup at https://dev.meta.ai/billing",
		);
	});
});
