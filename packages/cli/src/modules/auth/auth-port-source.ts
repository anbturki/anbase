import { SESSION_PORT_GROUP } from "./client-config-source";
import { type AuthConfigOptions, sendsPublishedLinks } from "./config-options";
import { isCombined } from "./email-sign-in";
import { emailCodeSend } from "./email-sign-in-source";
import { AUTH_METHOD, type AuthMethod } from "./methods";
import {
  authPortImport,
  passkeyPortGroup,
  passkeyPortHelpers,
} from "./passkey-wiring";
import { SENT_LINK_KEYS, sentLinksSpecifier } from "./sent-links";
import { includeIf } from "./source";

interface PortGroup {
  readonly method: AuthMethod;
  readonly source: string | ((options: AuthConfigOptions) => string);
}

// Published, a spent or expired link lands on the web app's error page
// instead of the callback URL; better-auth resolves it against its baseURL,
// and the sent-link forwarder moves that onto the web origin.
function magicLinkErrorCallback(options: AuthConfigOptions): string {
  if (!sendsPublishedLinks(options)) return "";
  return `
          errorCallbackURL: SENT_LINKS.${SENT_LINK_KEYS.errorPage}.published,`;
}

const PORT_GROUPS: readonly PortGroup[] = [
  {
    method: AUTH_METHOD.password,
    source: `  password: {
    signIn: async ({ identifier, password }) =>
      toResult(await authClient.signIn.email({ email: identifier, password })),
    signUp: async ({ identifier, password, name }) =>
      toResult(
        await authClient.signUp.email({ email: identifier, password, name }),
      ),
  },
`,
  },
  {
    method: AUTH_METHOD.emailCode,
    source: (options) => `  emailCode: {
${emailCodeSend(isCombined(options.emailSignIn), magicLinkErrorCallback(options))}    verify: async ({ identifier, code }) =>
      toResult(
        await authClient.signIn.emailOtp({ email: identifier, otp: code }),
      ),
  },
`,
  },
  {
    method: AUTH_METHOD.emailLink,
    source: (options) => `  emailLink: {
    send: async ({ identifier, callbackUrl }) =>
      toResult(
        await authClient.signIn.magicLink({
          email: identifier,
          callbackURL: callbackUrl,${magicLinkErrorCallback(options)}
        }),
      ),
  },
`,
  },
  {
    method: AUTH_METHOD.google,
    source: `  social: {
    start: async ({ provider, callbackUrl }) =>
      toResult(
        await authClient.signIn.social({
          provider,
          callbackURL: callbackUrl,
        }),
      ),
  },
`,
  },
];

// Translates better-auth's { data, error } shape into AuthPort's never-throw
// { error }. Registry-item screens (sign-in-form, otp-verify-form, etc.)
// call useAuthPort() and never touch authClient directly - this is the one
// file that does, so swapping the auth library is a one-file change. A
// method the project left out has no group at all, and its screens render
// nothing.
const ORGANIZATION_PORT_GROUP = `  organization: {
    useActive: useActiveOrganization,
    setActive: async ({ organizationId }) =>
      toResult(await authClient.organization.setActive({ organizationId })),
    acceptInvitation: async ({ invitationId }) =>
      toResult(await authClient.organization.acceptInvitation({ invitationId })),
    rejectInvitation: async ({ invitationId }) =>
      toResult(await authClient.organization.rejectInvitation({ invitationId })),
  },
`;

const ACTIVE_ORGANIZATION_HOOK = `
function useActiveOrganization(): ActiveOrganizationState {
  const { data, isPending } = authClient.useActiveOrganization();
  if (!data) return { organization: null, isPending };
  return {
    organization: {
      id: data.id,
      name: data.name,
      slug: data.slug,
      logo: data.logo,
    },
    isPending,
  };
}
`;

function portGroupSource(group: PortGroup, options: AuthConfigOptions): string {
  return typeof group.source === "string"
    ? group.source
    : group.source(options);
}

export function authPortAdapter(options: AuthConfigOptions): string {
  const organizations = options.organizations !== null;
  const groups =
    PORT_GROUPS.filter((group) => options.methods.has(group.method))
      .map((group) => portGroupSource(group, options))
      .join("") +
    passkeyPortGroup(options.passkey) +
    includeIf(organizations, ORGANIZATION_PORT_GROUP) +
    SESSION_PORT_GROUP;
  const sentLinksImport = includeIf(
    sendsPublishedLinks(options) && options.methods.has(AUTH_METHOD.emailLink),
    `import { SENT_LINKS } from "${sentLinksSpecifier(options.scope)}";\n`,
  );
  return `${authPortImport(organizations, options.passkey)}
${sentLinksImport}import { authClient } from "./auth-client";

function toResult(res: {
  error: { message?: string; code?: string } | null;
}): { error: { message: string; code?: string } | null } {
  return {
    error: res.error
      ? {
          message: res.error.message ?? "Something went wrong.",
          code: res.error.code,
        }
      : null,
  };
}
${passkeyPortHelpers(options.passkey)}${includeIf(organizations, ACTIVE_ORGANIZATION_HOOK)}
export const authPort: AuthPort = {
${groups}};
`;
}
