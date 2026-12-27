export const CREDENTIAL_PROVIDERS = ["google", "cloudflare"] as const;
export type CredentialProvider = (typeof CREDENTIAL_PROVIDERS)[number];
export const CREDENTIAL_PROVIDER = {
  google: "google",
  cloudflare: "cloudflare",
} as const satisfies Record<CredentialProvider, CredentialProvider>;

export const CHECK_RESULTS = ["accepted", "refused", "unreachable"] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];
export const CHECK_RESULT = {
  accepted: "accepted",
  refused: "refused",
  unreachable: "unreachable",
} as const satisfies Record<CheckResult, CheckResult>;

export type HttpFetch = (url: string, init: RequestInit) => Promise<Response>;

/** Asks a provider whether it knows the credentials, with a call that changes nothing there. */
export interface CredentialCheck {
  readonly name: string;
  check(
    values: Readonly<Record<string, string>>,
    http: HttpFetch,
  ): Promise<CheckResult>;
}

const TIMEOUT_MS = 10_000;

export interface ProviderAnswer {
  readonly status: number;
  readonly body: unknown;
}

/** The provider's JSON answer; undefined when none came back. */
export async function ask(
  http: HttpFetch,
  url: string,
  init: RequestInit,
): Promise<ProviderAnswer | undefined> {
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const response = await http(url, { ...init, signal });
    const body: unknown = await response.json();
    return { status: response.status, body };
  } catch {
    return undefined;
  }
}

export function fieldOf(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return Reflect.get(value, key);
}
