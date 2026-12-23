export interface OAuth2ProviderConfig {
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  revokeUrl?: string;
}

export interface OAuth2Tokens {
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds?: number;
}

export class OAuth2Error extends Error {}

interface RawTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}

async function postForm(url: string, body: URLSearchParams): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
}

function toOAuth2Tokens(raw: RawTokenResponse): OAuth2Tokens {
  if (raw.access_token === undefined) {
    throw new OAuth2Error("Token response did not include an access token.");
  }
  const tokens: OAuth2Tokens = { accessToken: raw.access_token };
  if (raw.refresh_token !== undefined) {
    tokens.refreshToken = raw.refresh_token;
  }
  if (raw.expires_in !== undefined) {
    tokens.expiresInSeconds = raw.expires_in;
  }
  return tokens;
}

async function requestTokens(
  tokenUrl: string,
  body: URLSearchParams,
): Promise<OAuth2Tokens> {
  const response = await postForm(tokenUrl, body);
  if (!response.ok) {
    throw new OAuth2Error(
      `OAuth2 token endpoint responded with status ${response.status}.`,
    );
  }
  const raw = (await response.json()) as RawTokenResponse;
  return toOAuth2Tokens(raw);
}

export async function exchangeCodeForTokens(
  config: OAuth2ProviderConfig,
  params: { code: string; redirectUri: string; codeVerifier?: string },
): Promise<OAuth2Tokens> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });
  if (params.codeVerifier !== undefined) {
    body.set("code_verifier", params.codeVerifier);
  }
  return requestTokens(config.tokenUrl, body);
}

export async function refreshAccessToken(
  config: OAuth2ProviderConfig,
  refreshToken: string,
): Promise<OAuth2Tokens> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });
  return requestTokens(config.tokenUrl, body);
}

export async function revokeAtProvider(
  config: OAuth2ProviderConfig,
  token: string,
): Promise<void> {
  if (config.revokeUrl === undefined) {
    throw new OAuth2Error("This provider config has no revokeUrl configured.");
  }
  const response = await postForm(
    config.revokeUrl,
    new URLSearchParams({ token }),
  );
  if (!response.ok) {
    throw new OAuth2Error(
      `OAuth2 revoke endpoint responded with status ${response.status}.`,
    );
  }
}
