---
name: anbase-tool-provider
description: Use when a Bun/TypeScript service needs to call third-party tools through an integration catalog like Composio, Nango, Paragon, Arcade, or Klavis - listing available toolkits/tools, executing a tool by id, or starting a connect flow so an end user authorizes a toolkit. @anbase/tool-provider is a hexagonal port (ToolProvider) with a Composio adapter - reach for this instead of hand-rolling a Composio (or similar) SDK wrapper, especially in "delegated" execution (the adapter holds the credential and makes the call itself, as opposed to handing back a credential for the caller to use).
---

# @anbase/tool-provider

A tool-provider port - `listToolkits`/`listTools`/`getTool`/`getAuthConfig`/`startConnection`/`execute` - with a Composio adapter (`composioToolProvider`). The port is provider-agnostic; nothing in it knows Composio exists.

See the `anbase` skill for how to install it and how to propose changes.

## Port (`ToolProvider`)

```ts
export const EXECUTION_MODES = ["delegated", "credential"] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

export interface ToolProvider {
  readonly name: string;
  readonly executionMode: ExecutionMode;

  listToolkits(): Promise<ToolProviderToolkit[]>;
  listTools(toolkitKey?: string): Promise<ToolProviderTool[]>;
  getTool(toolId: string): Promise<ToolProviderTool | undefined>;

  getAuthConfig(authConfigId: string): Promise<ToolProviderAuthConfig | undefined>;
  startConnection(request: ToolProviderConnectRequest): Promise<ToolProviderConnectResult>;

  execute(request: ToolProviderExecuteRequest): Promise<ToolProviderExecuteResult>;
}
```

**`executionMode` is a hard platform property, never a caller choice.** A tool call either runs on the adapter's own infrastructure against the third party (`"delegated"` - the adapter holds the credential), or the adapter hands back a credential for the caller to use itself (`"credential"`). Composio is delegated-only; declaring `execute` over this closed set (rather than assuming one mode) is what lets a credential-returning second adapter land as a pure add instead of an edit to this port's only verb.

`ToolProviderTool.id` is the port's own caller-facing identifier, never leaked vendor implementation. For the Composio adapter specifically, `id` *is* Composio's own tool slug (`GITHUB_CREATE_ISSUE`) - already stable, human-readable, and globally namespaced, so there's no separate id/slug table to maintain.

## `composioToolProvider` - the Composio adapter

```ts
import { composioToolProvider } from "@anbase/tool-provider";

const toolProvider = composioToolProvider({
  apiKey: process.env.COMPOSIO_API_KEY!,
  toolkitVersions: { github: "20250909_00" }, // optional, per toolkit
});
```

`ComposioToolProviderConfig = { apiKey: string; baseUrl?: string; toolkitVersions?: Record<string, string> }` - passed in explicitly, never read from `process.env` internally. `executionMode` is always `"delegated"`.

**`listTools()` requires a `toolkitKey` - there is no unfiltered call.** Composio's own `tools.getRawComposioTools` type is a discriminated union that always requires an explicit `tools`, `toolkits`, `tags`, `search`, or `authConfigIds` filter; there's no "give me everything" variant. Calling `listTools()` with no key throws immediately, naming the constraint, rather than silently returning nothing or making an unbounded catalog fetch. Call `listToolkits()` first and pass one of its `key`s.

**Tool-execution versioning is handled once, at construction, not per call.** Composio requires every `tools.execute()` call to resolve to a concrete toolkit version - via a per-call `version`, `dangerouslySkipVersionCheck: true`, or `toolkitVersions` configured at SDK-client construction. This adapter always passes `dangerouslySkipVersionCheck: true` on every call; a toolkit listed in the config's `toolkitVersions` still resolves to that pinned version transparently, since that resolution happens inside the Composio client itself - `dangerouslySkipVersionCheck` only skips the hard-failure a genuinely unpinned toolkit would otherwise hit, it doesn't override a version you did pin.

**A tool run that Composio reports as unsuccessful throws, it doesn't return a "failed" result.** `execute()` checks `response.successful` and throws with Composio's own `error` message on `false` - a caller never has to remember to check a boolean on the result to notice a failure.

**No Composio Session is ever created - so there's no sandbox to worry about.** Composio's remote-bash/Jupyter-style sandbox (`COMPOSIO_REMOTE_BASH_TOOL`, `COMPOSIO_REMOTE_WORKBENCH`) is exclusively a Session feature (`composio.sessions.create(...)`, meta-tools, an agentic multi-step loop). This adapter only ever calls `tools.get*`/`tools.execute`/`toolkits.get`/`authConfigs.get`/`connectedAccounts.link` directly, by exact id - it never touches the Session surface at all, so there's no `sandbox: {enable: false}` to pass anywhere.

### The connect flow

```ts
const connection = await toolProvider.startConnection({
  authConfigId: "auth_config_123",
  redirectUrl: "https://your-app.example/callback", // optional
});
// send the end user to connection.url
// connection.connectionHandle is Composio's connected-account id -
// pass it as `connectionHandle` on a later execute() call
```

Maps onto Composio's `connectedAccounts.link(userId, authConfigId, { callbackUrl })` - the current, non-deprecated connect method (`initiate()` is deprecated for Composio-managed OAuth as of 2026-07-03; `link()` has an identical signature/return shape with no deprecation, so the adapter uses it uniformly regardless of which auth scheme the config uses).

## Errors this adapter throws

Three named error classes, each carrying the structured field(s) a caller needs to handle it without string-parsing the message - distinct from `@composio/core`'s own `ComposioToolNotFoundError`/`ComposioAuthConfigNotFoundError` (already caught internally and translated to `undefined`, matching the port's own contract):

| Error | Thrown by | Fields |
|---|---|---|
| `ComposioListFilterRequiredError` | `listTools()` with no `toolkitKey` | - |
| `ComposioConnectionLinkError` | `startConnection()` when Composio returns no `redirectUrl` | `connectionId` |
| `ComposioToolRunFailedError` | `execute()` when Composio reports `successful: false` | `toolId`, `composioError` |

```ts
try {
  await toolProvider.execute({ toolId: "GITHUB_CREATE_ISSUE", input: {} });
} catch (error) {
  if (error instanceof ComposioToolRunFailedError) {
    logger.warn({ toolId: error.toolId, reason: error.composioError }, "tool run failed");
  }
}
```

## Extension points

Change what a tool call or a connect flow does without forking the package
or writing an adapter. Reach for the lowest rung that works (the contract
every package follows is in the `anbase-extend` skill):

| Need | Rung | Use |
|---|---|---|
| Another catalog (Nango, a first-party HTTP tool set) | adapter | any object implementing `ToolProvider` |
| Refuse a tool for a caller, audit every call, record latency | hook | `beforeExecute`, `afterExecute`, `beforeStartConnection`, `afterStartConnection`, `onError` |
| Replace or wrap a call (serve one tool locally, add a retry) | override | `execute`, `startConnection`, each gets `next` |
| Ship a reusable bundle of the above | plugin | `plugins: [...]` |
| Anything else | eject | the `anbase-eject` skill |

`extendToolProvider(provider, extensions)` adds them around any
`ToolProvider`; `createToolProviderPort(config, extensions?)` does the same
for the built-in adapter. With no `extensions`, or ones that add nothing,
both return the adapter itself. `listToolkits`, `listTools`, `getTool` and
`getAuthConfig` are never hooked: they pass straight through.

```ts
import { createToolProviderPort, type ToolProviderPlugin } from "@anbase/tool-provider";

class ToolNotAllowedError extends Error {
  readonly code = "TOOL_NOT_ALLOWED";
}

const allowList: ToolProviderPlugin = {
  id: "tool-allow-list",
  hooks: {
    beforeExecute: (request) => {
      if (!allowed.has(request.toolId)) throw new ToolNotAllowedError(request.toolId);
    },
  },
};

const tools = createToolProviderPort({ provider: "composio", config }, {
  plugins: [allowList],
  hooks: { afterExecute: (_result, event) => audit.toolCalled(event.provider, event.input.toolId) },
});
```

| Point | Kind | Signature | Default | Effect |
|---|---|---|---|---|
| `beforeExecute` | hook | `(request: ToolProviderExecuteRequest, context) => ToolProviderExecuteRequest \| void` | none | runs before the call; return a replacement request, nothing to keep it, or throw a coded error to refuse |
| `afterExecute` | hook | `(result: ToolProviderExecuteResult, event: context & { input }) => void` | none | runs after a successful call; observes only |
| `beforeStartConnection` | hook | `(request: ToolProviderConnectRequest, context) => ToolProviderConnectRequest \| void` | none | runs before a connect link is made; replace or refuse as above |
| `afterStartConnection` | hook | `(result: ToolProviderConnectResult, event: context & { input }) => void` | none | runs after the link is made; observes only |
| `onError` | hook | `(error, event: context & { op, phase: "before" \| "operation", input }) => void` | none | sees every failed `execute` or `startConnection` (`op` says which), a refusing before hook included; the original error is rethrown after it |
| `execute` | override | `(request, next) => ToolProviderExecuteResult` | the adapter's `execute` | replaces the call; `next(request)` runs the adapter (or the override before this one) |
| `startConnection` | override | `(request, next) => ToolProviderConnectResult` | the adapter's `startConnection` | replaces the connect step the same way |

The hook context is `{ provider, executionMode }`: the provider's `name`
and its execution mode - the context itself carries no credentials, but see
the gotcha below on what `afterExecute` sees in `"credential"` mode. Plugins
(`ToolProviderPlugin`: `id`, optional `requires`, `hooks`, `overrides`) run
in list order before the caller's own hooks; the caller's own override is
outermost. Errors carry a stable `code`: `HOOK_FAILED` (with
`operationCompleted: true` from an after hook: the tool already ran, so do
not run it again), and `PLUGIN_DUPLICATE`, `PLUGIN_REQUIRES`,
`INVALID_PLUGIN_ID`, `UNKNOWN_EXTENSION_POINT` when the provider is built.
Exported for listing them: `TOOL_PROVIDER_HOOK_POINTS`,
`TOOL_PROVIDER_OVERRIDE_POINTS`, `TOOL_PROVIDER_OPERATIONS` and
`TOOL_PROVIDER_EXTENSION_POINTS`.

Adopting it: `bun update @anbase/tool-provider`; `@anbase/extend` comes with
it as a peer dependency. Nothing changes until something passes extensions.

Gotchas:

- `afterExecute` and `onError` see the tool's input and output as they are:
  log the fields you need, never the whole `input` or `output`, which can
  hold the end user's data.
- **In `executionMode: "credential"`, `afterExecute`'s result is the
  resolved credential material itself** (`ToolProviderExecuteResult.output`
  for that mode) - a logging or metrics plugin must check `executionMode`
  before writing anything from the result. Composio is delegated-only
  today, so nothing is exposed until a credential-mode adapter lands, but
  write hooks as if one already has.
- A tool call is not idempotent in general: on `HOOK_FAILED` with
  `operationCompleted: true`, fix the hook instead of retrying the call.

## Common mistakes

| Mistake | Fix |
|---|---|
| Calling `listTools()` with no `toolkitKey`, expecting "every tool" | Not supported by Composio itself - call `listToolkits()` first, then `listTools(key)` per toolkit (`ComposioListFilterRequiredError` names the constraint) |
| Passing a `version` string per `execute()` call | Not part of the port - configure `toolkitVersions` once at `composioToolProvider(config)` construction instead |
| Assuming `sandbox: {enable: false}` needs to be threaded through somewhere | It doesn't apply - this adapter never creates a Composio Session, the only surface where sandbox/meta-tools exist |
| Treating a resolved `execute()` promise as success | Not guaranteed by the port's own type - `@anbase/tool-provider`'s Composio adapter already throws `ComposioToolRunFailedError` on `successful: false`, but a hand-rolled adapter must do the same, or a caller has to check `response.successful` itself |
| Reaching for `connectedAccounts.initiate()` in a hand-rolled extension | Deprecated for Composio-managed OAuth (2026-07-03) - use `connectedAccounts.link()`, same shape |

## Don't hand-roll this

Don't write a bespoke Composio SDK wrapper, don't hand-roll toolkit/tool listing with your own filtering rules, and don't reach for Composio's Session/Tool-Router API for a simple "look up this tool and run it" need - `@anbase/tool-provider` already does all of it, generalized behind a port so a second adapter (Nango, Paragon, Arcade, Klavis) is a pure add later.
