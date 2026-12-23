import { SEEDED_HEADER } from "../extension";
import {
  BINDINGS_TYPE,
  DURABLE_OBJECT_ROUTE_AUTH,
  type DurableObjectRouteAuth,
  type DurableObjectSpec,
} from "./durable-object-kinds";
import {
  accessorName,
  CUSTOM_PRINCIPAL,
  DURABLE_OBJECT_STUBS_MODULE,
  ROUTE_HEADERS,
  seedImport,
} from "./durable-object-sources";
import { DURABLE_OBJECT_DEFAULTS } from "./durable-objects";
import { BINDINGS_MODULE } from "./sources";

const RUNTIME = "cloudflare:workers";
/** The stubs module, seen from a seeded file in src/<dir>. */

const { principal: PRINCIPAL_HEADER, name: NAME_HEADER } = ROUTE_HEADERS;

// Fails closed: no one may open an object until the project writes who may.
const DENY_BY_DEFAULT = `  // Who may open this object. Until you write the rule, no one may (403). Return
  // true only for the object's members, e.g. with a list kept in its storage:
  //   const members = await this.ctx.storage.get<string[]>("members");
  //   return principal !== null && principal !== "" && (members ?? []).includes(principal);
  // principal: the caller the route let through (empty on a public route);
  // name: the object's name, both set by the generated route only.
  protected async canConnect(_principal: string | null, _name: string | null): Promise<boolean> {
    return false;
  }
`;

const ROUTE_SUMMARY: Readonly<Record<DurableObjectRouteAuth, string>> = {
  [DURABLE_OBJECT_ROUTE_AUTH.session]:
    "  // The route lets through signed-in callers from the app's own origins.\n",
  [DURABLE_OBJECT_ROUTE_AUTH.mcpToken]:
    "  // The route lets through callers with a valid access token holding the route's scopes.\n",
  [DURABLE_OBJECT_ROUTE_AUTH.custom]: `  // The route lets through whoever ${CUSTOM_PRINCIPAL.file}.ts resolves.\n`,
  [DURABLE_OBJECT_ROUTE_AUTH.none]:
    "  // The route is public: anyone reaches this check.\n",
};

function connectGuard(auth: DurableObjectRouteAuth): string {
  return `${ROUTE_SUMMARY[auth]}${DENY_BY_DEFAULT}`;
}

const ACCEPT_CHECK = `    const principal = request.headers.get(${PRINCIPAL_HEADER.exported});
    const name = request.headers.get(${NAME_HEADER.exported});
    if (!(await this.canConnect(principal, name))) return new Response(null, { status: 403 });
    const pair = new WebSocketPair();`;

function hibernatingClass(spec: DurableObjectSpec, guard: string): string {
  return `/** One ${spec.className} per name; its WebSockets hibernate between messages, so an idle object is not billed for duration. */
export class ${spec.className} extends DurableObject<${BINDINGS_TYPE}> {
  override async fetch(request: Request): Promise<Response> {
${ACCEPT_CHECK}
    this.ctx.acceptWebSocket(pair[1]);
    // Kept across hibernation, so a message can be tied to its sender after a wake.
    pair[1].serializeAttachment({ principal });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    for (const peer of this.ctx.getWebSockets()) {
      if (peer !== socket) relay(peer, message);
    }
  }

${guard}}
`;
}

function standardClass(spec: DurableObjectSpec, guard: string): string {
  return `/** One ${spec.className} per name; it stays in memory, and billed, while any WebSocket is open. */
export class ${spec.className} extends DurableObject<${BINDINGS_TYPE}> {
  private readonly sockets = new Set<WebSocket>();

  override async fetch(request: Request): Promise<Response> {
${ACCEPT_CHECK}
    const socket = pair[1];
    socket.accept();
    this.sockets.add(socket);
    socket.addEventListener("message", (event) => this.broadcast(socket, event.data));
    socket.addEventListener("close", () => this.sockets.delete(socket));
    socket.addEventListener("error", () => this.sockets.delete(socket));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private broadcast(from: WebSocket, message: string | ArrayBuffer): void {
    for (const peer of this.sockets) {
      if (peer !== from && !relay(peer, message)) this.sockets.delete(peer);
    }
  }

${guard}}
`;
}

// One peer whose send fails is closed and dropped, never stopping the others.
const RELAY = `const CLOSE_INTERNAL_ERROR = 1011;

/** Sends to one peer; a peer that cannot take it is closed, and false is returned. */
function relay(peer: WebSocket, message: string | ArrayBuffer): boolean {
  try {
    peer.send(message);
    return true;
  } catch {
    try {
      peer.close(CLOSE_INTERNAL_ERROR, "send failed");
    } catch {
      // Already closed: nothing left to release.
    }
    return false;
  }
}
`;

function plainClass(spec: DurableObjectSpec): string {
  return `/** One ${spec.className} per name; reach it with ${accessorName(spec.className)}(name) from src/lib/object-stubs.ts and call its methods over RPC. */
export class ${spec.className} extends DurableObject<${BINDINGS_TYPE}> {}
`;
}

function routedClass(spec: DurableObjectSpec, auth: DurableObjectRouteAuth) {
  const guard = connectGuard(auth);
  if (spec.hibernation) return hibernatingClass(spec, guard);
  return standardClass(spec, guard);
}

/** The class's own file, seeded once: a WebSocket room when it has a route, an empty class otherwise. */
export function durableObjectSeed(
  spec: DurableObjectSpec,
  dir: string = DURABLE_OBJECT_DEFAULTS.durableObjectsDir,
): string {
  const imports = [
    `import { DurableObject } from "${RUNTIME}";`,
    `import type { ${BINDINGS_TYPE} } from "${seedImport(dir, BINDINGS_MODULE)}";`,
  ];
  if (spec.route === undefined) {
    return `${SEEDED_HEADER}\n${imports.join("\n")}\n\n${plainClass(spec)}`;
  }
  imports.push(
    `import { ${NAME_HEADER.exported}, ${PRINCIPAL_HEADER.exported} } from "${seedImport(dir, DURABLE_OBJECT_STUBS_MODULE)}";`,
  );
  const body = routedClass(spec, spec.route.auth);
  return `${SEEDED_HEADER}\n${imports.join("\n")}\n\n${RELAY}\n${body}`;
}

/** The resolver a `custom` route calls, seeded once; it refuses everyone until the project writes it. */
export const CUSTOM_PRINCIPAL_SEED = `${SEEDED_HEADER}

/**
 * Who may open a route whose durableObjectRouteAuth is custom: return the
 * caller's id (the object reads it as its principal), or the Response that
 * refuses them. Until you write it, everyone is refused.
 */
export async function ${CUSTOM_PRINCIPAL.exported}(_request: Request): Promise<string | Response> {
  return new Response(null, { status: 401 });
}
`;
