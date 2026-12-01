<img width="3840" height="2160" alt="Meta-Symbol" src="https://github.com/user-attachments/assets/a3074df9-ad80-40ca-b9b9-944b96dda192" />

# pi-meta-oauth

<!-- markdownlint-disable-next-line MD013 -->
![X (formerly Twitter) Follow](https://img.shields.io/twitter/follow/blockedpaths?style=flat&link=https%3A%2F%2Fx.com%2FBlockedPaths)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![GitHub stars](https://img.shields.io/github/stars/BlockedPath/pi-meta-oauth?style=social)](https://github.com/BlockedPath/pi-meta-oauth/stargazers) [![Last Commit](https://img.shields.io/github/last-commit/BlockedPath/pi-meta-oauth)](https://github.com/BlockedPath/pi-meta-oauth/commits/main) [![Issues](https://img.shields.io/github/issues/BlockedPath/pi-meta-oauth)](https://github.com/BlockedPath/pi-meta-oauth/issues) [![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](https://github.com/BlockedPath/pi-meta-oauth/pulls) [![Conventional Commits](https://img.shields.io/badge/Conventional%20Commits-1.0.0-yellow.svg)](https://www.conventionalcommits.org/en/v1.0.0/) [![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue)](https://www.typescriptlang.org/) [![CI](https://github.com/BlockedPath/pi-meta-oauth/actions/workflows/ci.yml/badge.svg)](https://github.com/BlockedPath/pi-meta-oauth/actions/workflows/ci.yml) [![Pi compatible](https://img.shields.io/badge/pi-Compatible-blueviolet)](https://pi.dev)

Meta Model API OAuth for [pi](https://pi.dev).

- Use Muse Spark models through Pi's `openai-responses` provider (not `/chat/completions` — Muse prompt cache is ~0% there)
- Send `prompt_cache_retention: "24h"` on Meta Responses requests unless the payload already set a retention
- Optional, off by default: send the Muse CLI `User-Agent` on direct `muse-spark-1.3-contributor` requests so it accepts reasoning effort `max` (see [Contributor `max`](#contributor-max-opt-in))
- Device authorization against `https://auth.meta.com`
- Model API-key minting through `POST https://api.meta.ai/muse-code/key`
- Dynamic Muse model catalog from `GET https://api.meta.ai/v1/models`

## Install

```bash
pi install npm:pi-meta-oauth

# Or track main
pi install git:github.com/BlockedPath/pi-meta-oauth

# Or from a local checkout
pi install /absolute/path/to/pi-meta-oauth

pi --list-models meta
```

## Login

```text
/login meta
```

Pi displays a device code, opens the Meta authorization flow, and mints a Model API key. Credentials are stored by Pi in `~/.pi/agent/auth.json` under provider `meta`:

```json
{ "meta": { "type": "oauth", "refresh": "<identity>", "access": "<MODEL_API_KEY>", "expires": 123 } }
```

The access key is re-minted daily.

Prefer a static key instead? Set `META_API_KEY` (or `MODEL_API_KEY`) and skip
`/login meta` entirely — requests use it directly.

### Tool names on Meta requests

For requests to `https://api.meta.ai/v1`, the extension translates these function
tool names automatically:

| Tool name | Name sent to Meta |
| --- | --- |
| `bash` | `execute_command` |
| `shell` | `execute_shell` |
| `web_search` | `search_web` |
| `workflow` | `run_workflow` |
| `get_goal` | `fetch_goal` |
| `read_file` | `read_file_content` |
| `write_file` | `write_file_content` |
| `edit_file` | `edit_file_content` |
| `search` | `search_content` |

Pi receives the original names back for execution, streaming updates, and saved
sessions. Replayed tool calls and explicit tool choices use the same aliases.
If another tool already has an alias's name, a numeric suffix avoids a collision.
Each listed name was verified live to trigger `client_attestation_denied` with a
Muse subscription key while its alias was accepted. Meta can still reject a
request whose tools are not listed here.

To alias another blocked name without waiting for a release, set
`META_TOOL_ALIASES` to comma-separated `name=alias` pairs in the environment Pi
starts from, then restart Pi:

```sh
export META_TOOL_ALIASES='grep=search_text,list_files=list_directory'
```

An entry overrides a built-in alias for the same name, and `name=` turns a
built-in alias off (for example `search=`). Names must use letters, digits, `_`,
or `-` (at most 64 characters); malformed entries are ignored.

If Meta still rejects a request with `client_attestation_denied`, Pi shows how
to switch: set `META_API_KEY` to a
pay-as-you-go key, run `/logout` to remove the stored Meta login (a stored login
takes precedence over the environment), and restart Pi. Wonder Full and the
`-contributor` models are subscription-only, so also pick another model with
`/model`.

## Models

Bundled models use a 1,048,576-token context window, up to 256K output tokens (512K for `muse-ember-1.0`), image input, and reasoning levels `minimal`, `low`, `medium`, `high`, and `xhigh`. `muse-spark-1.3`, `muse-wonder-1.0`, `muse-wonder-full-1.0`, and `muse-ember-1.0` additionally support `max`; the `-contributor` variants do too when [opted in](#contributor-max-opt-in). Meta's catalog endpoint has returned bare model IDs without names, prices, or modalities since at least 2026-10-23, so these bundled definitions supply that metadata for known IDs; an unknown ID still appears with default values.

| id | pricing (input/output/cached) $/M |
| --- | --- |
| `muse-spark-1.3` | 1.25 / 4.25 / 0.15 |
| `muse-spark-1.3-contributor` | 0.10 / 0.20 / 0.002 |
| `muse-spark-1.2` | 1.25 / 4.25 / 0.15 |
| `muse-spark-1.2-contributor` | 0.10 / 0.20 / 0.002 |
| `muse-spark-1.1` | 1.25 / 4.25 / 0.15 |
| `muse-wonder-1.0` | 4.00 / 20.00 / 0.20 |
| `muse-wonder-1.0-contributor` | no published per-token rate (Muse Code subscription); Pi shows $0 |
| `muse-wonder-full-1.0` | no published per-token rate (Muse Code subscription); Pi shows $0 |
| `muse-wonder-full-1.0-contributor` | no published per-token rate (Muse Code subscription); Pi shows $0 |
| `muse-ember-1.0` | 0.10 / 0.50 / 0.004 (≤200K input); 0.30 / 1.50 / 0.012 (>200K) |

The catalog also lists Meta's non-chat models, which are billed per generated image, per hour of audio, or per video frame rather than per token: the `muse-image-*`, `muse-voice-*`, and `sam-*` families. The extension hides them from the chat model list, including entries an earlier release cached in `models-store.json`.

> **Contributor-model privacy:** discounted contributor models allow Meta to use prompts and completions for product improvement, including training future Meta models. Use a standard model such as `muse-spark-1.3` if you do not want the contributor terms. See [Meta's model documentation](https://dev.meta.ai/docs/models).

### Contributor `max` (opt-in)

Meta documents reasoning effort `max` for standard-tier `muse-spark-1.3` only. `muse-spark-1.3-contributor` rejects it (HTTP 400) unless the request carries the Muse CLI's `User-Agent` (observed 2026-09-25, same for API-key and `/login meta` credentials). To use it anyway, set `META_MUSE_USER_AGENT=1` (`true` and `yes` also work) in the environment Pi starts from:

| OS / shell | Enable permanently |
| --- | --- |
| macOS (zsh, the default) | `echo 'export META_MUSE_USER_AGENT=1' >> ~/.zshrc` |
| Linux (bash) | `echo 'export META_MUSE_USER_AGENT=1' >> ~/.bashrc` |
| fish (any OS) | `set -Ux META_MUSE_USER_AGENT 1` |
| Windows (PowerShell) | `[Environment]::SetEnvironmentVariable("META_MUSE_USER_AGENT", "1", "User")` |

Then open a **new** terminal and restart Pi. Shells that were already open don't see the change, and long-running terminal apps or multiplexers (e.g. tmux) may need a full restart. On macOS/Linux you can instead run `source ~/.zshrc` (or `~/.bashrc`) in the current shell. For a single run, use `META_MUSE_USER_AGENT=1 pi`. To disable it, remove the line (fish: `set -Ue META_MUSE_USER_AGENT`; Windows: pass `$null` instead of `"1"`) and restart Pi.

The header is the same on every OS. The captured string names `linux-x86_64`, but the platform segment doesn't appear to be checked: it was accepted from Windows (2026-09-26), and oh-my-pi sends the same fixed string on every platform.

With the flag set, the extension exposes `max` on the gated contributor models (`muse-spark-1.3-contributor`, `muse-wonder-1.0-contributor`, and `muse-wonder-full-1.0-contributor`) and sends the captured Muse `User-Agent` on those models' requests to `https://api.meta.ai/v1` only. Other models, proxies and custom `baseUrl`s, and any `User-Agent` you set yourself are left untouched. Without the flag, Contributor `max` is hidden and Pi's own `User-Agent` is sent.

> **Warning:** this makes Pi identify as Meta's first-party Muse client. It relies on undocumented server behavior, is not supported by Meta, may stop working without notice, and may conflict with Meta's terms. Enable it only if you accept that risk for your account.

To scope Pi's model picker to Meta models:

```json
{ "enabledModels": ["meta/*"] }
```

### Making context windows visible to external tools

After a successful network model refresh, the extension persists the Meta
catalog to `~/.pi/agent/models-store.json`. External usage tools such as
[herdr-agent-usage](https://github.com/senna-lang/herdr-agent-usage) can then
show a percentage (for example, `⛁ 2% (24k)`) instead of only an absolute token
count. Pi writes the cache during interactive or RPC startup, and again after
`/login meta`. `pi --list-models meta` lists currently available models but does
not itself trigger a network catalog refresh. The cached catalog is also used
when Pi starts without network access.

On Pi 0.86.1 and later, Pi's built-in pi.dev catalog overlay for `meta` shares
this store entry and refreshes before the extension. The extension persists its
catalog with `lastModified: 0` and `source: "pi-meta-oauth"`, so the overlay
skips pi.dev for 4 hours after a successful Meta refresh. On restore, entries
written by the overlay are ignored in favor of the bundled models, and the base
URL is always `https://api.meta.ai/v1`. If a Meta refresh fails after the
overlay wrote its entry, the extension republishes its last good catalog. If
pi.dev fails while the cached Meta entry is missing, older than 4 hours, or
written by an earlier release, Pi aborts that refresh before the Meta catalog is
fetched.

The bundled fallback uses Meta's nominal `1,048,576`-token context window. A
cached Muse Code 0.1.0/R708.1 catalog observed on 2026-08-06 reported a lower
effective limit of `1,007,997` for `muse-spark-1.2` and
`muse-spark-1.2-contributor`. If you need percentages to match that specific
Muse snapshot, you can still set `contextWindow: 1007997` for those models in
`~/.pi/agent/models.json`; model overrides take precedence over the persisted
catalog.

## Verify

```bash
pi --list-models meta
pi -p --provider meta --model muse-spark-1.3 "Reply exactly: META_OK"
bun install --frozen-lockfile
bun run check
```

`bun run check` runs Biome, TypeScript, and the hermetic test suite. Use
`bun run test` for tests alone, or pass a file or test filter after the command.
The launcher clears Meta credentials in the child process, disables dotenv
loading, and gives it an empty temporary home. Your environment and stored
credentials are preserved. CI uses the same command and committed lockfile.

Live probes run only when `PI_META_LIVE=1` is set, which `bun run test:live`
does for you. Direct `bun test` bypasses the launcher's isolation but skips the
probes, even when you are logged in, unless that variable is already in your
environment; do not export it. `bun run test` always removes it. Live runs
through the launcher ignore `META_MUSE_USER_AGENT` and `META_TOOL_ALIASES`.
The cache probe makes two billable Responses requests plus one retry on a cache
miss. The fingerprint probe makes two tiny Contributor-`max` requests; it sends
the header directly, independently of `META_MUSE_USER_AGENT`. The catalog probe
makes one catalog request and fails when a live model ID has neither a bundled
definition nor a non-chat prefix. All three probes resolve credentials from
`PI_META_LIVE_API_KEY`, `META_API_KEY`, `MODEL_API_KEY`, or an unexpired minted
key in Pi's `auth.json` (`$PI_CODING_AGENT_DIR`, else `~/.pi/agent`), in that
order, and skip when no usable credential exists.

```bash
bun run test:live tests/meta-cache.test.ts
# or, if you are not logged in:
PI_META_LIVE_API_KEY='LLM|...' bun run test:live tests/meta-cache.test.ts
```

## Development

`extensions/meta.ts` is the only registered Pi extension. It registers the
provider; implementation modules live in `src/meta/` and ship with
the package:

- `oauth.ts`: device authorization, cancellable polling, key minting, and refresh.
- `models.ts`: fresh fallback definitions and validation of remote/cached models.
- `model-store.ts`: catalog refresh and Pi 0.83/0.84+ persistence compatibility.
- `muse-policy.ts` and `request-policy.ts`: opt-in effort gating and request hints.
- `provider.ts`, `environment.ts`, `http.ts`, `constants.ts`, and `types.ts`:
  provider assembly and request-local streaming, key aliases, shared transport,
  and common definitions.

The provider's stream adapter applies cache hints and the opt-in fingerprint
using the in-flight request's model and endpoint, not the session's current
selection. Switching models during request preparation cannot apply Meta
settings to another provider's request. Explicit headers and cache-retention
values remain authoritative, including payloads replaced by caller callbacks.

Network JSON and persisted catalogs are validated before becoming Pi model
definitions. Each provider configuration owns its model metadata; mutations
cannot alter later configurations or cached entries. Login honors Pi's abort
signal across authorization, polling, and minting. Catalog persistence remains
best-effort and uses the host's generation check when available.

Use `bun run format` to apply formatting and safe lint fixes, and
`bun run lint` or `bun run typecheck` for individual checks. The extension's
existing named exports remain available from `extensions/meta.ts`.
