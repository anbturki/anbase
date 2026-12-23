import type { SENT_LINK_FORWARD } from "@anbase/sent-links";
import { DEFAULT_FORWARDED_METHODS } from "@anbase/sent-links/forwarded-methods";
import { API_MOUNT, CLIENT_DIR, SHARED_DIR, sharedPackage } from "../paths";
import type { ResolvedSentLink } from "./mcp-oauth-links";
import { AUTH_METHOD } from "./methods";

/** better-auth's default `basePath` (better-auth dist/context/create-context.mjs). */
export const AUTH_MOUNT = `${API_MOUNT}/auth`;

export const DEFAULT_PUBLISHED_PREFIX = "/auth";
export const PUBLISHED_PREFIX_PATTERN = /^(\/[a-z0-9-]+)+$/;

/** The client's rewrite proxies everything under the api mount, so a published path there never reaches the web app. */
export function isUnderApiMount(prefix: string): boolean {
  return prefix === API_MOUNT || prefix.startsWith(`${API_MOUNT}/`);
}

const SENT_LINKS_SUBPATH = "sent-links";
export const SENT_LINKS_EXPORT = `./${SENT_LINKS_SUBPATH}`;
export const SENT_LINKS_ENTRY = `${SENT_LINKS_EXPORT}/index.ts`;
export const SENT_LINKS_PATH = `${SHARED_DIR}/${SENT_LINKS_SUBPATH}/index.ts`;
export const SENT_LINK_PROXY_PATH = `${CLIENT_DIR}/src/lib/sent-link-proxy.ts`;

/** better-auth names a social provider by the same id as its sign-in method. */
export const GOOGLE_PROVIDER = AUTH_METHOD.google;

interface SentLinkDefault {
  readonly published: string;
  /** Null for a page the web app renders itself: nothing is forwarded. */
  readonly internal: string | null;
  /** The query parameter a page reads its id from. */
  readonly query?: string;
  /** Set only on an entry that takes a posted form (the package's SENT_LINK_FORWARD key). */
  readonly forward?: keyof typeof SENT_LINK_FORWARD;
}

/**
 * The defaults the generated table starts from, relative to the published
 * prefix and better-auth's mount. The generated table is the project's own
 * data from then on.
 */
const SENT_LINK_DEFAULTS = {
  magicLinkVerify: {
    published: "/sign-in-link",
    internal: "/magic-link/verify",
  },
  oauthCallback: {
    published: "/callback/:provider",
    internal: "/callback/:provider",
  },
  // A page, not a forward: once onAPIError.errorURL is set, better-auth's own
  // /error answers with a 302 back to it (dist/api/routes/error.mjs), so
  // forwarding this path would loop.
  errorPage: {
    published: "/error",
    internal: null,
  },
} as const satisfies Record<string, SentLinkDefault>;

export type SentLinkKey = keyof typeof SENT_LINK_DEFAULTS;

export const OPTIONAL_SENT_LINK_KEYS = [
  "invitation",
  "magicLinkConfirm",
] as const;
export type OptionalSentLinkKey = (typeof OPTIONAL_SENT_LINK_KEYS)[number];

export const SENT_LINK_KEYS = {
  magicLinkVerify: "magicLinkVerify",
  oauthCallback: "oauthCallback",
  errorPage: "errorPage",
  invitation: "invitation",
  magicLinkConfirm: "magicLinkConfirm",
} as const satisfies Record<
  SentLinkKey | OptionalSentLinkKey,
  SentLinkKey | OptionalSentLinkKey
>;

/** Entries in the table only while the option of the same name is on. */
const OPTIONAL_SENT_LINK_DEFAULTS = {
  // The organization invitation page; the invitation id travels in `query`.
  invitation: {
    published: "/invitation",
    internal: null,
    query: "id",
  },
  // Where the sign-in link's page posts its form; the page at
  // magicLinkVerify's published path spends nothing itself.
  magicLinkConfirm: {
    published: "/sign-in-link/confirm",
    internal: "/magic-link/verify",
    forward: "formAsQuery",
  },
} as const satisfies Record<OptionalSentLinkKey, SentLinkDefault>;

export const INVITATION_LINK_KEY = "invitation" satisfies OptionalSentLinkKey;

export type SentLinksOptions = Readonly<Record<OptionalSentLinkKey, boolean>>;

const NO_OPTIONAL_LINKS: SentLinksOptions = {
  invitation: false,
  magicLinkConfirm: false,
};

/** The import specifier the shared package's sent-links export resolves to. */
export function sentLinksSpecifier(scope: string): string {
  return `${sharedPackage(scope)}/${SENT_LINKS_SUBPATH}`;
}

/** Where better-auth redirects a failed OAuth callback, on the web origin. */
export function errorPagePath(prefix: string): string {
  return `${CLIENT_DIR}/src/app${prefix}${SENT_LINK_DEFAULTS.errorPage.published}/page.tsx`;
}

export function oauthCallbackInternalPath(provider: string): string {
  return `${AUTH_MOUNT}/callback/${provider}`;
}

/** Next's App Router serves every published path under the prefix from one catch-all. */
export function sentLinkRoutePath(prefix: string): string {
  return `${CLIENT_DIR}/src/app${prefix}/[...link]/route.ts`;
}

/** The page the emailed sign-in link opens when links are confirmed; it shadows the catch-all for that path. */
export function magicLinkPagePath(prefix: string): string {
  return `${CLIENT_DIR}/src/app${prefix}${SENT_LINK_DEFAULTS.magicLinkVerify.published}/page.tsx`;
}

/** The web page an organization invitation link opens. */
export function invitationPagePath(prefix: string): string {
  return `${CLIENT_DIR}/src/app${prefix}${OPTIONAL_SENT_LINK_DEFAULTS.invitation.published}/page.tsx`;
}

function internalEntry(link: SentLinkDefault): string {
  if (link.internal === null) return "null";
  return `"${AUTH_MOUNT}${link.internal}"`;
}

function tableLinks(
  options: SentLinksOptions,
): Readonly<Record<string, SentLinkDefault>> {
  const included = OPTIONAL_SENT_LINK_KEYS.filter((key) => options[key]).map(
    (key): [string, SentLinkDefault] => [key, OPTIONAL_SENT_LINK_DEFAULTS[key]],
  );
  return { ...SENT_LINK_DEFAULTS, ...Object.fromEntries(included) };
}

function queryEntry(link: SentLinkDefault): string {
  if (link.query === undefined) return "";
  return `    query: "${link.query}",
`;
}

const FORWARD_IMPORT = "SENT_LINK_FORWARD";

function forwardEntry(link: SentLinkDefault): string {
  if (link.forward === undefined) return "";
  return `    forward: ${FORWARD_IMPORT}.${link.forward},
`;
}

function tableEntries(prefix: string, options: SentLinksOptions): string {
  return Object.entries(tableLinks(options))
    .map(
      ([key, link]) => `  ${key}: {
    published: "${prefix}${link.published}",
    internal: ${internalEntry(link)},
${queryEntry(link)}${forwardEntry(link)}  },
`,
    )
    .join("");
}

function invitationPageNote(prefix: string, options: SentLinksOptions): string {
  if (!options.invitation) return "";
  return `
// ${INVITATION_LINK_KEY} is ${invitationPagePath(prefix)}, likewise.`;
}

function confirmNote(prefix: string, options: SentLinksOptions): string {
  if (!options.magicLinkConfirm) return "";
  return `
// ${SENT_LINK_KEYS.magicLinkVerify}'s GET is served by ${magicLinkPagePath(prefix)},
// which posts to ${SENT_LINK_KEYS.magicLinkConfirm}; only that post spends the link.`;
}

function packageImport(options: SentLinksOptions): string {
  const names = options.magicLinkConfirm
    ? `createSentLinks, ${FORWARD_IMPORT}`
    : "createSentLinks";
  return `import { ${names} } from "${SENT_LINKS_PACKAGE}";`;
}

export const SENT_LINKS_PACKAGE = "@anbase/sent-links";

function resolvedEntries(
  links: Readonly<Record<string, ResolvedSentLink>>,
): string {
  return Object.entries(links)
    .map(([key, link]) => {
      const internal = link.internal === null ? "null" : `"${link.internal}"`;
      return `  ${key}: {
    published: "${link.published}",
    internal: ${internal},
  },
`;
    })
    .join("");
}

function resolvedNote(
  prefix: string,
  links: Readonly<Record<string, ResolvedSentLink>>,
): string {
  if (!Object.keys(links).length) return "";
  return `
// The OAuth entries serve MCP clients: the discovery document is published at
// the RFC 8414 well-known path of the issuer, outside ${prefix}, from its own route.`;
}

export function sentLinksSource(
  prefix: string,
  options: SentLinksOptions = NO_OPTIONAL_LINKS,
  resolved: Readonly<Record<string, ResolvedSentLink>> = {},
): string {
  return `${packageImport(options)}

// Paths sent out of the product: emailed links and OAuth redirect URIs.
// A published path is permanent once sent. Never edit one: add a new entry
// and keep serving the old path for as long as its links can still arrive.
// Published paths stay under ${prefix}, which the client's catch-all serves.
// An internal of null is a page the web app renders itself: errorPage is
// ${errorPagePath(prefix)}, so moving its published path means moving that file.${invitationPageNote(prefix, options)}${confirmNote(prefix, options)}${resolvedNote(prefix, resolved)}
export const SENT_LINKS = {
${tableEntries(prefix, options)}${resolvedEntries(resolved)}} as const;

export type SentLinkKey = keyof typeof SENT_LINKS;

// Checks the table when this module loads, so a bad entry fails at startup.
const sentLinks = createSentLinks(SENT_LINKS);

export const { publishedUrl, pageUrl, internalUrlFor, publishedLocation } =
  sentLinks;
`;
}

// HEAD is not exported: Next answers it with the GET export
// (next/dist/server/route-modules/app-route/helpers/auto-implement-methods.js),
// which the forwarder answers 204 as a probe.
const routeExports = DEFAULT_FORWARDED_METHODS.map(
  (method) => `export const ${method} = forwardSentLink;\n`,
).join("");

const ROUTE_IMPORT = `import { forwardSentLink } from "@/lib/sent-link-proxy";`;

export const SENT_LINK_ROUTE = `${ROUTE_IMPORT}

${routeExports}`;

/** The catch-all route; with CORS on it also takes OPTIONS, which the forwarder answers as a preflight. */
export function sentLinkRouteSource(cors: boolean): string {
  if (!cors) return SENT_LINK_ROUTE;
  return `${SENT_LINK_ROUTE}export const OPTIONS = forwardSentLink;\n`;
}
