# pi-meta-oauth maintainer notes

## Package and checks

This repository ships one Meta OAuth provider. Keep `extensions/meta.ts` as
the only registered extension and preserve its named exports. Keep supporting
modules under `src/meta/` and include them in `package.json`'s `files` list.
Limit runtime dependencies to the entrypoint's import graph. Do not add voice
capture, media tools, slash commands, helper binaries or platform assets.

From the repository root, install with `bun install --frozen-lockfile`.
Run `bun run check` for Biome, strict TypeScript and hermetic tests. The Node
CLI smoke test and runtime import checks live in `tests/package.test.ts`.

- Use `bun run test` for the suite or pass a file, e.g. `bun run test tests/models.test.ts`.
  `scripts/test.ts` strips credentials and request flags, disables dotenv in
  the child and gives it a temporary home. Direct `bun test` bypasses isolation.
- Run `bun run test:live` only on explicit request for billable probes.
  Never export or manually set `PI_META_LIVE` or put a live key in CI.
  Every live probe must use `resolveLiveMetaApiKey()` in `tests/live-key.ts`.
  The launcher sets the gate in live mode and blanks `META_MUSE_USER_AGENT`
  and `META_TOOL_ALIASES`. See [README.md](README.md#optional-billable-checks)
  for credential order and request counts.
- For release prep, `.pi/prompts/release-prep.md` chains the test and
  verification prompts. The package checklist is in `.pi/agents/extension-release.md`.

## Login and catalog refresh

- Follow `src/meta/oauth.ts` for device authorization, cancellable polling and
  daily key minting. Pi stores the identity token as `refresh` and the Model API
  key as `access`. Preserve the exact `Login cancelled` message. For polling
  changes use the injected clock, sleep and fetch in `tests/oauth.test.ts`.
  Check request shapes, back-off and error messages in `tests/meta-failures.test.ts`.
- Route device, mint and catalog requests through `requestJson()` in
  `src/meta/http.ts`. Keep manual redirects and one timeout covering the body
  read. See `tests/http.test.ts`. A catalog timeout (`META_CATALOG_TIMEOUT_MS`)
  restores and republishes the owned cache. Propagate in-flight host cancellation.
- In `src/meta/model-store.ts` support Pi 0.83's mutable `store` and 0.84+'s
  immutable `stored` snapshot with generation-checked `publish`. Never fall
  back to a legacy write after a rejected publish. See `tests/model-store.test.ts`.
- Since Pi 0.86.1 the built-in pi.dev overlay refreshes first through the same
  `models-store.json` entry. Persist `lastModified: 0` and `source: "pi-meta-oauth"`.
  Restore only owned or legacy unmarked entries. Pin the restored base URL to
  `https://api.meta.ai/v1` and drop cached User-Agent headers. The real Pi
  integration in `tests/model-runtime.test.ts` skips versions without that overlay.

## Adding a catalog model

1. For a chat ID, follow `muse-ember-1.0` in `FALLBACK_DEFINITIONS` in
   `src/meta/models.ts`. Bare catalog IDs need bundled names, prices, limits
   and input types. Preserve intentionally zero rates for subscription-only
   Wonder models. For non-chat families extend `NON_CHAT_MODEL_ID_PREFIXES`.
   Keep `isNonChatModelId()` in both catalog decoding and cache restore.
2. Keep the definition's `max` flag consistent with `src/meta/muse-policy.ts`.
   `MAX_EFFORT_MODEL_IDS` gives unconditional support. Only
   `MUSE_USER_AGENT_MODEL_IDS` get the opt-in. Run fallback, catalog and restored
   models through `gateMuseMaxEffort()` and preserve alternative effort names.
3. Check bare entries and stale caches in `tests/models.test.ts`. Bundled IDs
   recover bundled names, prices and inputs while keeping valid cached limits,
   effort names, headers and compat flags. Unknown IDs retain validated cached
   fields subject to the same endpoint and header safeguards.
4. Update the bundled table in `tests/meta-failures.test.ts` and the
   [README model list](README.md#models). Keep previous catalog snapshots in
   `tests/meta.test.ts`. Its live canary flags IDs missing both a definition
   and a non-chat prefix. Use `withMuseUserAgent()` in `tests/muse-env.ts` for
   tests that depend on the opt-in.

## Responses and tool calls

Use the actual request model in `src/meta/provider.ts`'s `streamSimple` adapter.
A session hook can see a different `ctx.model` while a request is in flight.

- Keep `/v1/responses` for prompt caching. Muse Spark had negligible cache
  hits on `/v1/chat/completions`. After the caller's payload callback,
  apply `applyMetaResponsesCacheHints()` to the resulting Meta payload. Default
  missing retention to `24h`, preserve explicit values and remove reasoning
  with missing, null or `none` effort. See `tests/meta-cache.test.ts`.
- In `src/meta/request-policy.ts`, require provider `meta`, a gated model,
  the direct Meta endpoint and explicit `META_MUSE_USER_AGENT` opt-in for the
  captured header. Respect explicit User-Agent values including suppression.
  Check both direct and proxy cases in `tests/request-policy.test.ts`.
- Keep aliases in `src/meta/tool-aliases.ts` scoped to each direct Meta request.
  Read `META_TOOL_ALIASES` through `resolveToolAliases()` per request
  (`name=alias` overrides a default and `name=` disables it). After the
  caller callback, translate definitions, replayed calls and explicit choices
  together. Restore Pi names on all events and results without mutating caller
  tools or history. Keep a live downstream partial isolated from upstream tool
  blocks. Test collisions, concurrency and replay in `tests/tool-aliases.test.ts`.
- `forwardMetaStream()` must settle even on a throw or missing terminal event.
  Emit an error in those cases and keep the helper internal to the provider
  module and its wire tests.

## Pi compatibility

Narrow Pi 0.99+'s model union to chat before `Omit` as in `src/meta/types.ts`.
Narrow `ModelsStoreEntry` models in tests too so chat fields remain available.
CI and Publish share `.github/workflows/pi-compatibility.yml`. The lockfile leg
tests the committed dev pin. When widening support add a matrix leg and keep
an explicit leg for any supported line left behind by a pin bump. Keep the
Amp Bun pin in `.agents/setup` in sync with this workflow.
