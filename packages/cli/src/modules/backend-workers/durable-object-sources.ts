import { ELYSIA_PACKAGE } from "../paths";
import { CONTAINERS_PACKAGE } from "./container-kinds";
import type { WorkerBindingTypes } from "./contributions";
import { BINDINGS_TYPE, type DurableObjectSpec } from "./durable-object-kinds";
import { GENERATED_HEADER } from "./sources";

/** `ContainerProxy` must be exported from the Worker's main module for a container's outbound handlers to run. */
export const CONTAINER_PROXY_EXPORT = `export { ContainerProxy } from "${CONTAINERS_PACKAGE}";\n`;

/** Re-exports every class, so src/worker.ts (the Worker's main module) exports them for wrangler. */
export const DURABLE_OBJECT_CLASSES_MODULE = "src/lib/durable-objects.ts";
/** One typed stub accessor per class. */
export const DURABLE_OBJECT_STUBS_MODULE = "src/lib/object-stubs.ts";
/** The WebSocket routes, as the innermost layer of the Worker's `around`. */
export const DURABLE_OBJECT_ROUTES_MODULE = "src/lib/object-routes.ts";

export const STUBS_SPECIFIER = "./object-stubs";

export const ROUTE_LAYER = "routeDurableObjects";

/** The headers a route sets on the request an object receives, overwriting any the client sent. */
export const ROUTE_HEADERS = {
  principal: {
    exported: "OBJECT_PRINCIPAL_HEADER",
    name: "x-object-principal",
  },
  name: { exported: "OBJECT_NAME_HEADER", name: "x-object-name" },
} as const;

export const DURABLE_OBJECTS_EXPORT_LINE =
  'export * from "./lib/durable-objects";\n';

/** The project-owned resolver a `custom` route calls, in src/<durableObjectsDir>. */
export const CUSTOM_PRINCIPAL = {
  file: "principal",
  exported: "resolvePrincipal",
} as const;

// DocumentRoom -> document-room, the seeded file's name.
export function classFileName(className: string): string {
  return className.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

// DocumentRoom -> documentRoom, the stub accessor's name.
export function accessorName(className: string): string {
  return `${className.charAt(0).toLowerCase()}${className.slice(1)}`;
}

/** A backend module (`src/lib/x.ts`) as a file seeded in src/<dir> imports it. */
export function seedImport(dir: string, module: string): string {
  const up = "../".repeat(dir.split("/").length);
  return `${up}${module.replace(/^src\//, "").replace(/\.ts$/, "")}`;
}

/** The seeded class file, relative to the backend. */
export function classFilePath(dir: string, spec: DurableObjectSpec): string {
  return `src/${dir}/${classFileName(spec.className)}.ts`;
}

/** The seeded custom resolver, relative to the backend. */
export function customPrincipalPath(dir: string): string {
  return `src/${dir}/${CUSTOM_PRINCIPAL.file}.ts`;
}

function classSpecifier(dir: string, spec: DurableObjectSpec): string {
  return `../${dir}/${classFileName(spec.className)}`;
}

/** `src/lib/durable-objects.ts`: the classes, re-exported for the Worker's main module, with wrangler's types in scope. */
export function durableObjectClassesSource(
  objects: readonly DurableObjectSpec[],
  dir: string,
  typesPath: string,
  containers: boolean,
): string {
  const lines = objects.map(
    (spec) =>
      `export { ${spec.className} } from "${classSpecifier(dir, spec)}";\n`,
  );
  if (containers) lines.unshift(CONTAINER_PROXY_EXPORT);
  return `/// <reference path="../../${typesPath}" />
${GENERATED_HEADER}
${lines.join("")}`;
}

function accessor(spec: DurableObjectSpec): string {
  return `/** The ${spec.className} Durable Object named \`name\`, on the ${spec.binding} binding; only inside a Worker call. */
export function ${accessorName(spec.className)}(name: string) {
  return workerEnv<${BINDINGS_TYPE}>().${spec.binding}.getByName(name);
}
`;
}

/**
 * `src/lib/object-stubs.ts`: one accessor per class, returning the stub for
 * a name, and the headers a route sets, which a class file reads whether or
 * not a route exists.
 */
export function durableObjectStubsSource(
  objects: readonly DurableObjectSpec[],
): string {
  const { principal, name } = ROUTE_HEADERS;
  return `${GENERATED_HEADER}
import { workerEnv } from "${ELYSIA_PACKAGE}";
import type { ${BINDINGS_TYPE} } from "./bindings";

/** Who a route let through, set on the request a Durable Object receives; empty on a public route. */
export const ${principal.exported} = "${principal.name}";

/** The object name a route opened, set on the request a Durable Object receives. */
export const ${name.exported} = "${name.name}";

/**
 * \`request\` without the two headers only the generated route may set: call it
 * before forwarding any inbound request to an object stub yourself.
 */
export function withoutRouteHeaders(request: Request): Request {
  const forwarded = new Request(request);
  forwarded.headers.delete(${principal.exported});
  forwarded.headers.delete(${name.exported});
  return forwarded;
}

${objects.map(accessor).join("\n")}`;
}

/** Each class's binding on `WorkerBindings`: a namespace typed by the class, for typed RPC stubs. */
export function durableObjectBindingTypes(
  objects: readonly DurableObjectSpec[],
  dir: string,
): WorkerBindingTypes {
  const imports = objects.map((spec) => ({
    from: classSpecifier(dir, spec),
    types: [spec.className],
  }));
  const fields = objects.map((spec) => [
    spec.binding,
    `DurableObjectNamespace<${spec.className}>`,
  ]);
  return { imports, fields: Object.fromEntries(fields) };
}
