import { afterEach, describe, expect, test } from "bun:test";
import {
  exchangeCodeForTokens,
  OAuth2Error,
  type OAuth2ProviderConfig,
  refreshAccessToken,
  revokeAtProvider,
} from "../src/index";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(response: Response): void {
  globalThis.fetch = (() =>
    Promise.resolve(response)) as unknown as typeof fetch;
}

function capturingFetch(): { calls: Request[]; fetch: typeof fetch } {
  const calls: Request[] = [];
  const fetchStub = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(new Request(input, init));
    return Promise.resolve(
      new Response(JSON.stringify({ access_token: "at_1" }), { status: 200 }),
    );
  }) as typeof fetch;
  return { calls, fetch: fetchStub };
}

const config: OAuth2ProviderConfig = {
  tokenUrl: "https://provider.example/token",
  clientId: "client_1",
  clientSecret: "secret_1",
  revokeUrl: "https://provider.example/revoke",
};

describe("exchangeCodeForTokens", () => {
  test("parses a standard token response", async () => {
    stubFetch(
      new Response(
        JSON.stringify({
          access_token: "at_1",
          refresh_token: "rt_1",
          expires_in: 3600,
        }),
        { status: 200 },
      ),
    );

    const tokens = await exchangeCodeForTokens(config, {
      code: "code_1",
      redirectUri: "https://app.example/callback",
    });

    expect(tokens).toEqual({
      accessToken: "at_1",
      refreshToken: "rt_1",
      expiresInSeconds: 3600,
    });
  });

  test("sends code_verifier when PKCE is used", async () => {
    const { calls, fetch } = capturingFetch();
    globalThis.fetch = fetch;

    await exchangeCodeForTokens(config, {
      code: "code_1",
      redirectUri: "https://app.example/callback",
      codeVerifier: "verifier_1",
    });

    const body = await calls[0]?.clone().text();
    expect(body).toContain("code_verifier=verifier_1");
    expect(body).toContain("grant_type=authorization_code");
  });

  test("throws OAuth2Error on a non-ok response without echoing the body", async () => {
    stubFetch(
      new Response(
        JSON.stringify({ error: "invalid_client", client_secret: "secret_1" }),
        {
          status: 401,
        },
      ),
    );

    await expect(
      exchangeCodeForTokens(config, {
        code: "code_1",
        redirectUri: "https://app.example/callback",
      }),
    ).rejects.toThrow(OAuth2Error);

    try {
      await exchangeCodeForTokens(config, {
        code: "code_1",
        redirectUri: "https://app.example/callback",
      });
    } catch (error) {
      expect(error).toBeInstanceOf(OAuth2Error);
      expect((error as OAuth2Error).message).not.toContain("secret_1");
      expect((error as OAuth2Error).message).toContain("401");
    }
  });

  test("throws OAuth2Error when the response has no access_token", async () => {
    stubFetch(
      new Response(JSON.stringify({ token_type: "bearer" }), { status: 200 }),
    );

    await expect(
      exchangeCodeForTokens(config, {
        code: "code_1",
        redirectUri: "https://app.example/callback",
      }),
    ).rejects.toThrow(OAuth2Error);
  });
});

describe("refreshAccessToken", () => {
  test("posts a refresh_token grant", async () => {
    const { calls, fetch } = capturingFetch();
    globalThis.fetch = fetch;

    await refreshAccessToken(config, "rt_1");

    const body = await calls[0]?.clone().text();
    expect(body).toContain("grant_type=refresh_token");
    expect(body).toContain("refresh_token=rt_1");
  });

  test("throws OAuth2Error on a non-ok response", async () => {
    stubFetch(new Response("", { status: 500 }));

    await expect(refreshAccessToken(config, "rt_1")).rejects.toThrow(
      OAuth2Error,
    );
  });
});

describe("revokeAtProvider", () => {
  test("resolves on a successful revoke", async () => {
    stubFetch(new Response("", { status: 200 }));

    await expect(revokeAtProvider(config, "at_1")).resolves.toBeUndefined();
  });

  test("throws OAuth2Error immediately when revokeUrl is not configured", async () => {
    const configWithoutRevoke: OAuth2ProviderConfig = {
      tokenUrl: config.tokenUrl,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    };

    await expect(revokeAtProvider(configWithoutRevoke, "at_1")).rejects.toThrow(
      OAuth2Error,
    );
  });

  test("throws OAuth2Error on a non-ok response", async () => {
    stubFetch(new Response("", { status: 400 }));

    await expect(revokeAtProvider(config, "at_1")).rejects.toThrow(OAuth2Error);
  });
});
