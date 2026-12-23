/**
 * The exact slice of `@composio/core`'s `Composio` client this adapter
 * calls - narrow and structural so a test can inject a fake without
 * touching the network, and so a client-library upgrade that adds
 * unrelated surface never breaks this file's own type checking.
 */
export interface ComposioClientPort {
  tools: {
    getRawComposioTools(
      query: Record<string, unknown>,
    ): Promise<RawComposioTool[]>;
    getRawComposioToolBySlug(slug: string): Promise<RawComposioTool>;
    execute(
      slug: string,
      body: Record<string, unknown>,
    ): Promise<{
      data: Record<string, unknown>;
      error: string | null;
      successful: boolean;
    }>;
  };
  toolkits: {
    get(query: Record<string, unknown>): Promise<RawComposioToolkit[]>;
  };
  authConfigs: {
    get(id: string): Promise<{ id: string; toolkit: { slug: string } }>;
  };
  connectedAccounts: {
    link(
      userId: string,
      authConfigId: string,
      options?: { callbackUrl?: string },
    ): Promise<{ id: string; redirectUrl?: string | null }>;
  };
}

export interface RawComposioTool {
  slug: string;
  name: string;
  description?: string;
  toolkit?: { slug: string };
  inputParameters?: Record<string, unknown>;
  outputParameters?: Record<string, unknown>;
}

export interface RawComposioToolkit {
  slug: string;
  name: string;
}
