/**
 * `tools.getRawComposioTools` has no unfiltered listing mode - Composio's
 * own `ToolListParams` is a discriminated union that always requires an
 * explicit `toolkits`, `tools`, `tags`, `search`, or `authConfigIds` filter.
 */
export class ComposioListFilterRequiredError extends Error {
  constructor() {
    super(
      "Composio's tools.getRawComposioTools has no unfiltered listing mode - " +
        "it requires an explicit toolkits, tools, tags, search, or authConfigIds " +
        "filter. Call listToolkits() first and pass one of its keys.",
    );
    this.name = "ComposioListFilterRequiredError";
  }
}

/**
 * `connectedAccounts.link` resolved without a `redirectUrl` - nothing to
 * send the end user to authenticate against.
 */
export class ComposioConnectionLinkError extends Error {
  readonly connectionId: string;

  constructor(connectionId: string) {
    super(
      `Composio returned no redirectUrl for connection request ${connectionId}.`,
    );
    this.name = "ComposioConnectionLinkError";
    this.connectionId = connectionId;
  }
}

/**
 * `tools.execute` resolved (no network/auth failure) but Composio itself
 * reports the run as unsuccessful - distinct from `@composio/core`'s own
 * `ComposioToolExecutionError`, which covers the SDK's own request-level
 * failures, not a normal response with `successful: false`.
 */
export class ComposioToolRunFailedError extends Error {
  readonly toolId: string;
  readonly composioError: string | undefined;

  constructor(toolId: string, composioError: string | null) {
    super(
      `Composio tool "${toolId}" execution failed: ${composioError ?? "unknown error"}`,
    );
    this.name = "ComposioToolRunFailedError";
    this.toolId = toolId;
    this.composioError = composioError ?? undefined;
  }
}
