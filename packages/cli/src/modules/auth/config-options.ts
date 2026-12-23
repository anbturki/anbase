import type { ApiKeyPlan, OrganizationPlan } from "./answers";
import { confirmsLinks, type EmailSignInPlan } from "./email-sign-in";
import type { McpOAuthPlan } from "./mcp-oauth-plan";
import { AUTH_METHOD, type EnabledMethods } from "./methods";
import type { PasskeyPlan } from "./passkey-answers";
import type { SchemaNames } from "./schema-names";
import type { SignUpPolicy } from "./sets";
import type { SignInRevocation } from "./sign-in-secrets";

export interface AuthConfigOptions {
  // Sent links and the OAuth redirect move onto the web origin's published
  // paths only once the `client` module proxies /api/* same-origin (see
  // usesSameOriginApiProxy): both flows end in a Set-Cookie, which must land
  // on the host the browser then calls.
  readonly publishedLinks: boolean;
  readonly methods: EnabledMethods;
  readonly scope: string;
  readonly urls: LocalUrls;
  readonly organizations: OrganizationPlan | null;
  readonly apiKeys: ApiKeyPlan | null;
  readonly emailSignIn: EmailSignInPlan;
  readonly names: SchemaNames;
  readonly mcpOAuth: McpOAuthPlan | null;
  readonly signUp: SignUpPolicy;
  readonly admin: boolean;
  readonly passkey: PasskeyPlan | null;
  /** Which email sign-in revokes the address's other codes and links; null for none. */
  readonly signInRevocation: SignInRevocation | null;
  /** auth.ts spreads the per-address limit on emailed codes and links. */
  readonly emailLimit: boolean;
}

/** What decides where sent links go. */
type LinkOptions = Pick<
  AuthConfigOptions,
  "publishedLinks" | "methods" | "mcpOAuth" | "emailSignIn"
>;

export interface LocalUrls {
  readonly web: string;
  readonly api: string;
}

export function sendsPublishedLinks(options: LinkOptions): boolean {
  const sendsLinks =
    options.methods.has(AUTH_METHOD.google) ||
    options.methods.has(AUTH_METHOD.emailLink) ||
    options.mcpOAuth !== null;
  return options.publishedLinks && sendsLinks;
}

// A confirm page needs the published link: unproxied, the link goes straight
// to the api, which has no page to render.
export function confirmsPublishedLinks(options: LinkOptions): boolean {
  return (
    sendsPublishedLinks(options) &&
    options.methods.has(AUTH_METHOD.emailLink) &&
    confirmsLinks(options.emailSignIn)
  );
}
