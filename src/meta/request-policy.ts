import {
	META_PROMPT_CACHE_RETENTION,
	META_PROVIDER_ID,
	MUSE_USER_AGENT,
} from "./constants.ts";
import { asRecord } from "./http.ts";
import {
	isMuseUserAgentEnabled,
	MUSE_USER_AGENT_MODEL_IDS,
} from "./muse-policy.ts";
import type { MetaEnv } from "./types.ts";

type ProviderHeaders = Record<string, string | null>;

/**
 * Match the direct HTTPS Meta /v1 endpoint, allowing URL-normalized equivalent
 * hostnames, the default port, and trailing slashes. Other hosts, paths, schemes,
 * and ports never receive the Muse client fingerprint.
 */
export function isDirectMetaModelApiUrl(baseUrl: unknown): boolean {
	if (typeof baseUrl !== "string" || !baseUrl) return false;
	// URL.search/hash omit empty delimiters, which still break path appending.
	if (baseUrl.includes("?") || baseUrl.includes("#")) return false;
	try {
		const parsed = new URL(baseUrl);
		return (
			parsed.protocol === "https:" &&
			parsed.hostname.toLowerCase() === "api.meta.ai" &&
			parsed.port === "" &&
			parsed.username === "" &&
			parsed.password === "" &&
			parsed.pathname.replace(/\/+$/, "") === "/v1"
		);
	} catch {
		return false;
	}
}

/**
 * Set the fingerprint only on direct endpoints without an explicit User-Agent.
 * Header names are case-insensitive; null is an explicit suppression and wins.
 * The stream adapter calls applyMetaModelHeaders to check the provider,
 * model and opt-in before using this low-level helper.
 */
export function applyMetaUserAgentFingerprint(
	headers: ProviderHeaders,
	baseUrl: unknown,
): boolean {
	if (!isDirectMetaModelApiUrl(baseUrl) || !asRecord(headers)) return false;
	if (
		Object.keys(headers).some((name) => name.toLowerCase() === "user-agent")
	) {
		return false;
	}
	headers["User-Agent"] = MUSE_USER_AGENT;
	return true;
}

/** Check the in-flight model before adding the fingerprint to request headers. */
export function applyMetaModelHeaders(
	headers: ProviderHeaders,
	model: unknown,
	env: MetaEnv = process.env,
): boolean {
	const requestModel = asRecord(model);
	if (
		requestModel?.provider !== META_PROVIDER_ID ||
		typeof requestModel.id !== "string" ||
		!MUSE_USER_AGENT_MODEL_IDS.has(requestModel.id) ||
		!isMuseUserAgentEnabled(env)
	) {
		return false;
	}
	return applyMetaUserAgentFingerprint(headers, requestModel.baseUrl);
}

/**
 * Fallback guidance when Meta still rejects a subscription request. Pi prefers
 * a stored login over the environment, so switching keys requires both steps.
 */
export const META_ATTESTATION_DENIED_MESSAGE =
	"Meta rejected this Muse Code subscription request (client_attestation_denied). Tool-name aliases cannot guarantee acceptance. Set META_API_KEY to a pay-as-you-go key, run /logout and remove the stored Meta login (a stored login takes precedence over the environment), then restart Pi. Wonder Full and the -contributor models are subscription-only, so also select another model with /model.";

/**
 * Replace an assistant message's attestation error with the guidance above.
 * pi-ai's prefix differs by version (`meta API error (403): …` on Pi 1.x,
 * `OpenAI API error (403): …` on Pi 0.83), so the error code is the match.
 */
export function rewriteMetaAttestationError(message: unknown): boolean {
	const record = asRecord(message);
	if (
		!record ||
		typeof record.errorMessage !== "string" ||
		record.errorMessage === META_ATTESTATION_DENIED_MESSAGE ||
		!record.errorMessage.includes("client_attestation_denied")
	) {
		return false;
	}
	record.errorMessage = META_ATTESTATION_DENIED_MESSAGE;
	return true;
}

/** Set the Responses cache default and remove unsupported empty/none reasoning. */
export function applyMetaResponsesCacheHints(
	payload: unknown,
): Record<string, unknown> | undefined {
	const body = asRecord(payload);
	if (!body) return undefined;
	if (body.prompt_cache_retention === undefined) {
		body.prompt_cache_retention = META_PROMPT_CACHE_RETENTION;
	}
	const reasoning = asRecord(body.reasoning);
	if (
		reasoning &&
		(reasoning.effort === "none" ||
			reasoning.effort === undefined ||
			reasoning.effort === null)
	) {
		delete body.reasoning;
	}
	return body;
}
