import type { ProviderConfig } from "@earendil-works/pi-coding-agent";

/**
 * Pi 0.99+ registers chat, image, and classifier model configs as a union; Omit
 * over that union keeps only their shared keys. Narrow to the chat member, which
 * is the whole element type on older Pi versions.
 */
type ProviderModel = Extract<
	NonNullable<ProviderConfig["models"]>[number],
	{ reasoning: boolean }
>;

/** Responses hints spanning the supported Pi versions, including newer flags. */
export interface MetaResponsesCompat {
	supportsReasoningEffort?: boolean;
	supportsToolSearch?: boolean;
	supportsDeveloperRole?: boolean;
	supportsMidConvoSystemMessages?: boolean;
	supportsLongCacheRetention?: boolean;
	supportsStrictMode?: boolean;
	supportsOpenAIGrammarTools?: boolean;
	supportsAdditionalTools?: boolean;
	supportsExplicitPromptCacheMode?: boolean;
	supportsMidConvoEffort?: boolean;
	supportsMaxOutputTokens?: boolean;
	sessionAffinityFormat?: "openai" | "openai-nosession" | "openrouter";
	promptCacheKeyMode?: "auto" | "disabled" | "enabled";
}

/** This provider never registers metadata for another transport API. */
export type MetaProviderModel = Omit<ProviderModel, "api" | "compat"> & {
	api?: "openai-responses";
	compat?: MetaResponsesCompat;
};
export type MetaProviderConfig = Omit<ProviderConfig, "models"> & {
	models: MetaProviderModel[];
};
export type MetaEnv = Record<string, string | undefined>;
/** Depend on fetch's callable contract, without runtime-specific static helpers. */
export type Fetch = (
	...args: Parameters<typeof globalThis.fetch>
) => ReturnType<typeof globalThis.fetch>;
export type Sleep = (milliseconds: number) => Promise<void>;
