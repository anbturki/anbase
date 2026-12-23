import { AUTH_CONFIG_FILE } from "../auth/files";
import { AUTH_MCP_FILE } from "../auth/mcp-oauth-source";
import { MCP_GUARD_FILE } from "../auth/mcp-resource-source";
import { ELYSIA_PACKAGE, sharedConfigSpecifier } from "../paths";
import type { WorkerImport } from "./contributions";
import {
  DURABLE_OBJECT_ROUTE_AUTH,
  DURABLE_OBJECT_ROUTE_AUTH_VALUES,
  type DurableObjectRouteAuth,
  type DurableObjectSpec,
} from "./durable-object-kinds";
import {
  accessorName,
  CUSTOM_PRINCIPAL,
  ROUTE_HEADERS,
  ROUTE_LAYER,
  STUBS_SPECIFIER,
} from "./durable-object-sources";
import { GENERATED_HEADER, importLines } from "./sources";

/** What one routes file is generated from. */
export interface RoutesInput {
  readonly scope: string;
  readonly dir: string;
  readonly nameMaxLength: number;
  /** undefined: every scope auth.mcpScopes lists. */
  readonly routeScopes: readonly string[] | undefined;
  readonly routed: readonly DurableObjectSpec[];
}

interface Principal {
  readonly name: string;
  readonly imports: (input: RoutesInput) => readonly WorkerImport[];
  /** The resolver's own code; empty when it is imported. */
  readonly source: (input: RoutesInput) => string;
}

const MCP_SCOPES_EXPORT = "MCP_SCOPES";

function tokenImports(input: RoutesInput): WorkerImport[] {
  const guard = {
    from: `./${MCP_GUARD_FILE.file}`,
    named: [MCP_GUARD_FILE.exported],
  };
  if (input.routeScopes !== undefined) return [guard];
  return [
    guard,
    { from: `./${AUTH_MCP_FILE.file}`, named: [MCP_SCOPES_EXPORT] },
  ];
}

// Every scope MCP clients may be granted unless durableObjectRouteScopes narrows it.
function tokenScopes(input: RoutesInput): string {
  if (input.routeScopes === undefined) return `[...${MCP_SCOPES_EXPORT}]`;
  return `[${input.routeScopes.map((scope) => `"${scope}"`).join(", ")}]`;
}

// Each resolver answers the caller's principal, or the refusal to return.
const PRINCIPALS: Readonly<Record<DurableObjectRouteAuth, Principal>> = {
  [DURABLE_OBJECT_ROUTE_AUTH.session]: {
    name: "sessionPrincipal",
    imports: ({ scope }) => [
      { from: sharedConfigSpecifier(scope), named: ["config"] },
      {
        from: `./${AUTH_CONFIG_FILE.file}`,
        named: [AUTH_CONFIG_FILE.exported],
      },
    ],
    source:
      () => `// A browser sends the session cookie with a WebSocket upgrade from any page, so
// only the app's own origins may open one (cross-site WebSocket hijacking). A
// browser always names the origin; a request with Fetch metadata but no
// Origin is refused, and one with neither (a non-browser client) still needs
// the session below.
function isTrustedOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin !== null) return config.cors.origins.includes(origin);
  return request.headers.get("sec-fetch-mode") === null;
}

async function sessionPrincipal(request: Request): Promise<string | Response> {
  if (!isTrustedOrigin(request)) return new Response(null, { status: 403 });
  const session = await ${AUTH_CONFIG_FILE.exported}.api.getSession({ headers: request.headers });
  if (session === null) return new Response(null, { status: 401 });
  return session.user.id;
}
`,
  },
  [DURABLE_OBJECT_ROUTE_AUTH.mcpToken]: {
    name: "tokenPrincipal",
    imports: tokenImports,
    source: (
      input,
    ) => `// The guard checks the token's signature, issuer, audience and lifetime, and these scopes.
const ROUTE_TOKEN_SCOPES = ${tokenScopes(input)};

async function tokenPrincipal(request: Request): Promise<string | Response> {
  const result = await ${MCP_GUARD_FILE.exported}.authenticate(request, { scopes: ROUTE_TOKEN_SCOPES });
  if (!result.ok) {
    const headers = { "www-authenticate": result.wwwAuthenticate };
    return new Response(null, { status: result.status, headers });
  }
  const { subject, clientId } = result.principal;
  if (subject !== null) return subject;
  // A client acting for itself is told apart from a user with the same id.
  if (clientId !== null) return \`client:\${clientId}\`;
  return new Response(null, { status: 403 });
}
`,
  },
  [DURABLE_OBJECT_ROUTE_AUTH.custom]: {
    name: CUSTOM_PRINCIPAL.exported,
    imports: ({ dir }) => [
      {
        from: `../${dir}/${CUSTOM_PRINCIPAL.file}`,
        named: [CUSTOM_PRINCIPAL.exported],
      },
    ],
    source: () => "",
  },
  [DURABLE_OBJECT_ROUTE_AUTH.none]: {
    name: "publicPrincipal",
    imports: () => [],
    source: () => `async function publicPrincipal(): Promise<string> {
  return "";
}
`,
  },
};

/** The route auth modes `routed` uses, in their declared order. */
export function authModes(routed: readonly DurableObjectSpec[]) {
  const used = new Set(routed.flatMap((spec) => spec.route?.auth ?? []));
  return DURABLE_OBJECT_ROUTE_AUTH_VALUES.filter((mode) => used.has(mode));
}

function routeImports(
  input: RoutesInput,
  modes: readonly DurableObjectRouteAuth[],
): string {
  const accessors = input.routed.map((spec) => accessorName(spec.className));
  const headers = Object.values(ROUTE_HEADERS).map(({ exported }) => exported);
  const imports: WorkerImport[] = [
    { from: ELYSIA_PACKAGE, types: ["WorkerAround"] },
    ...modes.flatMap((mode) => PRINCIPALS[mode].imports(input)),
    { from: STUBS_SPECIFIER, named: [...headers, ...accessors] },
  ];
  return importLines(imports, true).join("\n");
}

function routeEntry(spec: DurableObjectSpec): string {
  if (spec.route === undefined) return "";
  return `  {
    prefix: "${spec.route.prefix}/",
    principal: ${PRINCIPALS[spec.route.auth].name},
    stub: ${accessorName(spec.className)},
  },
`;
}

const { principal: PRINCIPAL_HEADER, name: NAME_HEADER } = ROUTE_HEADERS;

const ROUTES_BODY = `async function upgrade(route: ObjectRoute, name: string, request: Request): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return new Response(null, { status: 426, headers: { upgrade: "websocket" } });
  }
  const principal = await route.principal(request);
  if (principal instanceof Response) return principal;
  const forwarded = new Request(request);
  forwarded.headers.set(${PRINCIPAL_HEADER.exported}, principal);
  forwarded.headers.set(${NAME_HEADER.exported}, name);
  return route.stub(name).fetch(forwarded);
}

/** Answers GET <prefix>/<name> with the named object's WebSocket; every other request goes on to the app. */
export const ${ROUTE_LAYER}: WorkerAround = (next, request) => {
  const { pathname } = new URL(request.url);
  const route = ROUTES.find(({ prefix }) => pathname.startsWith(prefix));
  if (route === undefined) return next();
  const name = pathname.slice(route.prefix.length);
  if (request.method !== "GET" || !OBJECT_NAME.test(name)) {
    return Promise.resolve(new Response(null, { status: 404 }));
  }
  return upgrade(route, name, request);
};
`;

/**
 * `src/lib/object-routes.ts`: a request-aware layer answering each route's
 * WebSocket upgrade before Elysia sees it, since Elysia rebuilds a returned
 * Response and would drop the WebSocket a Durable Object answers with.
 */
export function durableObjectRoutesSource(input: RoutesInput): string {
  const modes = authModes(input.routed);
  const resolvers = modes
    .map((mode) => PRINCIPALS[mode].source(input))
    .filter((source) => source !== "")
    .map((source) => `${source}\n`)
    .join("");
  return `${GENERATED_HEADER}
${routeImports(input, modes)}

// Unreserved URL characters only, so a name needs no decoding.
const OBJECT_NAME = /^[A-Za-z0-9._~-]{1,${input.nameMaxLength}}$/;

interface ObjectRoute {
  readonly prefix: string;
  readonly principal: (request: Request) => Promise<string | Response>;
  readonly stub: (name: string) => { fetch(request: Request): Promise<Response> };
}

${resolvers}const ROUTES: readonly ObjectRoute[] = [
${input.routed.map(routeEntry).join("")}];

${ROUTES_BODY}`;
}
