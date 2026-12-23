# @anbase/tool-provider

A tool-provider port for third-party integration catalogs (Composio, Nango,
Paragon, Arcade, Klavis): a self-describing tool catalog plus a two-mode
executor - `"delegated"` (the adapter holds the credential and calls the
tool itself) or `"credential"` (the adapter hands back a credential for the
caller to use).

Part of [anbase](../../README.md). Zero business logic: see the boundary
check at `tools/boundary/`.

## Usage

```ts
import { createToolProviderPort } from "@anbase/tool-provider";

const toolProvider = createToolProviderPort({
  provider: "composio",
  config: {
    apiKey: process.env.COMPOSIO_API_KEY!,
    toolkitVersions: { github: "20250909_00" },
  },
});

const toolkits = await toolProvider.listToolkits();
const tools = await toolProvider.listTools("github");

const connection = await toolProvider.startConnection({
  authConfigId: "auth_config_123",
});
// send the user to connection.url, then execute once they've connected

const result = await toolProvider.execute({
  toolId: "GITHUB_CREATE_ISSUE",
  connectionHandle: connection.connectionHandle,
  input: { owner: "acme", repo: "shop", title: "Bug" },
});
```

## Adapters

- **`composio`** - `executionMode: "delegated"`, config: `{ apiKey, baseUrl?, toolkitVersions? }`.
  `listTools()` requires a `toolkitKey` - Composio's own catalog API has no
  unfiltered listing mode.

## Errors (`composio` adapter)

Three named error classes, each carrying the field(s) needed to handle it
without parsing the message:

| Error | Thrown by | Fields |
|---|---|---|
| `ComposioListFilterRequiredError` | `listTools()` with no `toolkitKey` | - |
| `ComposioConnectionLinkError` | `startConnection()` when Composio returns no `redirectUrl` | `connectionId` |
| `ComposioToolRunFailedError` | `execute()` when Composio reports `successful: false` | `toolId`, `composioError` |

`@composio/core`'s own `ComposioToolNotFoundError`/`ComposioAuthConfigNotFoundError`
are already caught internally and translated to `undefined`, matching
`getTool`/`getAuthConfig`'s own port contract - they never reach a caller.
