import {
  API_URL_ENV,
  BETTER_AUTH_URL_ENV,
  OPENNEXT_PACKAGE,
  REVERSE_PROXY_PACKAGE,
} from "../paths";
import { type McpCorsPlan, oauthCorsSource } from "./mcp-oauth-cors";
import { SENT_LINKS_PACKAGE, sentLinksSpecifier } from "./sent-links";
import { SENT_LINK_TRANSPORT, type SentLinkTransport } from "./sets";

/** What the forwarder is generated from: the transport, and the service binding it uses. */
export interface SentLinkProxyOptions {
  readonly scope: string;
  readonly apiUrl: string;
  readonly transport: SentLinkTransport;
  /** The web Worker's service binding to the api; set with the service-binding transport. */
  readonly binding?: string;
  /** CORS for the published OAuth endpoints; null or absent sends none. */
  readonly cors?: McpCorsPlan | null;
}

const NODE_HTTP_NOTE = `
// node:http, not fetch: Node's fetch sends sec-fetch-mode: cors on every
// request, so better-auth would answer a forwarded navigation as a script call.`;

function header(options: SentLinkProxyOptions, imports: string): string {
  return `${imports}import { createSentLinkForwarder, createSentLinks } from "${SENT_LINKS_PACKAGE}";
import { SENT_LINKS } from "${sentLinksSpecifier(options.scope)}";

const apiOrigin = process.env.${API_URL_ENV} ?? "${options.apiUrl}";

// better-auth builds its redirects on ${BETTER_AUTH_URL_ENV}, which can be a
// different URL of the same backend than the one this app calls.
function extraApiOrigins(): string[] {
  const betterAuthUrl = process.env.${BETTER_AUTH_URL_ENV};
  if (betterAuthUrl === undefined || betterAuthUrl === "") return [];
  return [betterAuthUrl];
}
${corsBlock(options)}`;
}

function corsBlock(options: SentLinkProxyOptions): string {
  if (!options.cors) return "";
  return oauthCorsSource(options.cors);
}

function corsOption(options: SentLinkProxyOptions, indent: string): string {
  if (!options.cors) return "";
  return `${indent}cors: OAUTH_CORS,\n`;
}

const FORWARD_DOC = `/**
 * Serves a published path by forwarding it to the internal auth endpoint. The
 * browser gets its status and every Set-Cookie unchanged, and a Location on
 * the api origin moves onto the web origin the browser requested.
 */`;

function staticSource(
  options: SentLinkProxyOptions,
  factory: string,
  specifier: string,
  note: string,
): string {
  return `${header(options, `import { ${factory} } from "${specifier}";\n`)}
${FORWARD_DOC}${note}
export const forwardSentLink = createSentLinkForwarder(
  createSentLinks(SENT_LINKS),
  {
    proxy: ${factory}(apiOrigin),
    apiOrigin,
    extraApiOrigins: extraApiOrigins(),
${corsOption(options, "    ")}  },
);
`;
}

function serviceBindingSource(
  options: SentLinkProxyOptions,
  binding: string,
): string {
  const imports = `import { type ReverseProxyPort, type ServiceBindingFetcher, createServiceBindingReverseProxy } from "${REVERSE_PROXY_PACKAGE}";
import { createNodeHttpReverseProxy } from "${REVERSE_PROXY_PACKAGE}/node";
import { getCloudflareContext } from "${OPENNEXT_PACKAGE}";
`;
  return `${header(options, imports)}
const API_BINDING = "${binding}";

const sentLinks = createSentLinks(SENT_LINKS);

function isServiceBinding(value: unknown): value is ServiceBindingFetcher {
  return (
    typeof value === "object" &&
    value !== null &&
    "fetch" in value &&
    typeof value.fetch === "function"
  );
}

// On Workers a fetch cannot reach a route on its own zone, so the api is
// reached over its service binding. Under next dev the api runs outside
// wrangler, where the binding answers 503, so it goes over node:http.
async function proxy(): Promise<ReverseProxyPort> {
  if (process.env.NODE_ENV === "development") return createNodeHttpReverseProxy(apiOrigin);
  const { env } = await getCloudflareContext({ async: true });
  const binding: unknown = Reflect.get(env, API_BINDING);
  if (!isServiceBinding(binding)) {
    throw new Error(\`wrangler.jsonc has no \${API_BINDING} service binding for this environment.\`);
  }
  return createServiceBindingReverseProxy(binding);
}

// OpenNext deletes any client-sent x-opennext-* header before routing, so
// this one is its own: the URL the browser asked for.
function requestUrl(inbound: Request): string {
  return inbound.headers.get("x-opennext-initial-url") ?? inbound.url;
}

${FORWARD_DOC}
export async function forwardSentLink(request: Request): Promise<Response> {
  const forward = createSentLinkForwarder(sentLinks, {
    proxy: await proxy(),
    apiOrigin,
    extraApiOrigins: extraApiOrigins(),
    requestUrl,
${corsOption(options, "    ")}  });
  return forward(request);
}
`;
}

/** apps/client/src/lib/sent-link-proxy.ts for the chosen transport. */
export function sentLinkProxySource(options: SentLinkProxyOptions): string {
  switch (options.transport) {
    case SENT_LINK_TRANSPORT.nodeHttp:
      return staticSource(
        options,
        "createNodeHttpReverseProxy",
        `${REVERSE_PROXY_PACKAGE}/node`,
        NODE_HTTP_NOTE,
      );
    case SENT_LINK_TRANSPORT.fetch:
      return staticSource(
        options,
        "createFetchReverseProxy",
        REVERSE_PROXY_PACKAGE,
        "",
      );
    case SENT_LINK_TRANSPORT.serviceBinding:
      if (options.binding === undefined) {
        throw new Error(
          "auth: sentLinkTransport=service-binding needs cloudflare-workers.apiBinding to name the api's service binding.",
        );
      }
      return serviceBindingSource(options, options.binding);
  }
}
