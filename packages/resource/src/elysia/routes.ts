import { toListEnvelope } from "@anbase/db";
import { DEFAULT_SESSION_GUARD } from "@anbase/elysia";
import { type AnyElysia, type AnySchema, Elysia, status, t } from "elysia";
import {
  RESOURCE_HTTP_DEFAULTS,
  RESOURCE_ID_PARAM,
  RESOURCE_OPERATION,
  RESOURCE_OPERATIONS,
  type ResourceOperation,
  ROUTE_GUARD,
  type RouteGuard,
} from "../constants";
import { ResourceConfigError } from "../errors";
import type {
  ResourceListQuery,
  ResourcePage,
  ResourceScope,
} from "../repository-port";
import type { ResourceService } from "../service";
import type { ResourceSchemas } from "../standard-schema";

/** The statuses a create and a delete answer with. */
export interface ResourceRouteStatus {
  readonly created: number;
  readonly deleted: number;
}

/** The paths under `prefix`; `item` must hold `:id`. */
export interface ResourceRoutePaths {
  readonly collection: string;
  readonly item: string;
}

/** The query parameter names a list reads. */
export interface ResourceListParams {
  readonly cursor: string;
  readonly limit: string;
}

export const RESOURCE_ROUTES_DEFAULTS = {
  ...RESOURCE_HTTP_DEFAULTS,
  guardName: DEFAULT_SESSION_GUARD.name,
  scopeKey: DEFAULT_SESSION_GUARD.contextKeys.scopeId,
  idParams: t.Object({ [RESOURCE_ID_PARAM]: t.String({ format: "uuid" }) }),
} as const satisfies {
  guard: RouteGuard;
  guardName: string;
  scopeKey: string;
  status: ResourceRouteStatus;
  paths: ResourceRoutePaths;
  listParams: ResourceListParams;
  idParams: AnySchema;
};

export interface ResourceRoutesOptions<Row, Create, Update, Id = string> {
  /** Where the collection is mounted: `/notes`. */
  readonly prefix: string;
  readonly service: ResourceService<Row, Create, Update, Id>;
  readonly schemas: ResourceSchemas<Create, Update>;
  /** True when the repository filters on a scope: every route then asks the guard for `{ scope: true }`. */
  readonly scoped: boolean;
  /** The operations to serve; every one by default. */
  readonly operations?: readonly ResourceOperation[];
  /** The guard per operation; `session` for any operation not named. */
  readonly guards?: Partial<Record<ResourceOperation, RouteGuard>>;
  /** The plugin `sessionGuard` (or `namedSessionGuard`) returned; needed when a served operation is `session`. */
  readonly session?: AnyElysia;
  /** The route option the guard reads: its `name`, `session` by default. It must be the macro `session` registers. */
  readonly guardName?: string;
  /** Where the guard puts the scope in the handler context: its `contextKeys.scopeId`. */
  readonly scopeKey?: string;
  /** Validates and coerces `{ id }` from the item path; a UUID string by default. */
  readonly idParams?: AnySchema;
  readonly status?: ResourceRouteStatus;
  readonly paths?: ResourceRoutePaths;
  readonly listParams?: ResourceListParams;
  /** What a list answers with; `@anbase/db`'s list envelope by default. */
  readonly listResponse?: (page: ResourcePage<Row>) => unknown;
}

type RouteContext = Record<string, unknown>;
type UntypedOptions = ResourceRoutesOptions<unknown, unknown, unknown, unknown>;

function field(context: RouteContext, key: string): unknown {
  return Reflect.get(context, key);
}

function objectField(context: RouteContext, key: string): object {
  const value = field(context, key);
  return typeof value === "object" && value !== null ? value : {};
}

function idOf(context: RouteContext): unknown {
  return Reflect.get(objectField(context, "params"), RESOURCE_ID_PARAM);
}

function listQueryOf(
  context: RouteContext,
  params: ResourceListParams,
): ResourceListQuery {
  const query = objectField(context, "query");
  const cursor = Reflect.get(query, params.cursor);
  const limit = Reflect.get(query, params.limit);
  return {
    cursor: typeof cursor === "string" ? cursor : undefined,
    limit: typeof limit === "number" ? limit : undefined,
  };
}

// No `minimum` on limit: Elysia reports a bound failure of a coerced query
// number as a "property" validation, which answers 500; the repository
// already turns a limit below 1 into the default page size.
function listQuerySchema(params: ResourceListParams) {
  return t.Object({
    [params.cursor]: t.Optional(t.String({ minLength: 1 })),
    [params.limit]: t.Optional(t.Numeric()),
  });
}

/** Whether `plugin` registers the route option `name`; Elysia ignores an option no macro claims. */
function registersMacro(plugin: AnyElysia, name: string): boolean {
  const extender: unknown = Reflect.get(plugin, "extender");
  if (typeof extender !== "object" || extender === null) return false;
  const macros: unknown = Reflect.get(extender, "macro");
  return (
    typeof macros === "object" && macros !== null && Object.hasOwn(macros, name)
  );
}

function guardOf(
  options: UntypedOptions,
  operation: ResourceOperation,
): RouteGuard {
  return options.guards?.[operation] ?? RESOURCE_ROUTES_DEFAULTS.guard;
}

function checkGuard(
  name: string,
  session: AnyElysia | undefined,
  guardName: string,
): void {
  if (session === undefined) {
    throw new ResourceConfigError(
      `${name}: a served operation is guarded by the session guard; pass its plugin as session.`,
    );
  }
  if (!registersMacro(session, guardName)) {
    throw new ResourceConfigError(
      `${name}: the session plugin registers no "${guardName}" route option, so its routes would be public; pass the guard's name as guardName.`,
    );
  }
}

function checkOptions(
  options: UntypedOptions,
  operations: readonly ResourceOperation[],
  guardName: string,
  paths: ResourceRoutePaths,
): void {
  const name = options.service.name;
  const publicOperations = operations.filter(
    (operation) => guardOf(options, operation) === ROUTE_GUARD.public,
  );
  if (options.scoped && publicOperations.length) {
    throw new ResourceConfigError(
      `${name}: a scoped resource cannot serve ${publicOperations.join(", ")} publicly; its rows are filtered by the session's scope.`,
    );
  }
  if (operations.length > publicOperations.length) {
    checkGuard(name, options.session, guardName);
  }
  if (!paths.item.includes(`:${RESOURCE_ID_PARAM}`)) {
    throw new ResourceConfigError(
      `${name}: paths.item "${paths.item}" has no :${RESOURCE_ID_PARAM} parameter.`,
    );
  }
}

/**
 * Elysia routes for one resource: list and create on the collection path,
 * get, update (`PATCH`) and delete on the item path, bodies validated by the
 * resource's Standard Schemas and ids by `idParams`, each guarded by the
 * session guard unless marked `public`. A scoped resource reads the scope
 * the guard resolved.
 */
export function createResourceRoutes<Row, Create, Update, Id = string>(
  options: ResourceRoutesOptions<Row, Create, Update, Id>,
): AnyElysia;
// Routes added one by one, as the options choose, leave Elysia's chain
// untyped; the signature above ties the service to its schemas instead.
export function createResourceRoutes(options: UntypedOptions): AnyElysia {
  const defaults = RESOURCE_ROUTES_DEFAULTS;
  const operations = options.operations ?? RESOURCE_OPERATIONS;
  const guardName = options.guardName ?? defaults.guardName;
  const paths = options.paths ?? defaults.paths;
  checkOptions(options, operations, guardName, paths);
  const { service, schemas } = options;
  const scopeKey = options.scopeKey ?? defaults.scopeKey;
  const statuses = options.status ?? defaults.status;
  const listParams = options.listParams ?? defaults.listParams;
  const idParams = options.idParams ?? defaults.idParams;
  const listResponse = options.listResponse ?? toListEnvelope;
  const serves = (operation: ResourceOperation) =>
    operations.includes(operation);

  function hookFor(operation: ResourceOperation): Record<string, unknown> {
    if (guardOf(options, operation) === ROUTE_GUARD.public) return {};
    const requirement = options.scoped ? { scope: true } : true;
    return { [guardName]: requirement };
  }

  function scopeOf(context: RouteContext): ResourceScope {
    const scopeId = field(context, scopeKey);
    return { scopeId: typeof scopeId === "string" ? scopeId : null };
  }

  let app: AnyElysia = new Elysia({
    name: `resource:${service.name}`,
    prefix: options.prefix,
  });
  if (options.session !== undefined) app = app.use(options.session);

  if (serves(RESOURCE_OPERATION.list)) {
    app = app.get(
      paths.collection,
      async (context: RouteContext) =>
        listResponse(
          await service.list(
            scopeOf(context),
            listQueryOf(context, listParams),
          ),
        ),
      {
        ...hookFor(RESOURCE_OPERATION.list),
        query: listQuerySchema(listParams),
      },
    );
  }
  if (serves(RESOURCE_OPERATION.get)) {
    app = app.get(
      paths.item,
      (context: RouteContext) => service.get(scopeOf(context), idOf(context)),
      { ...hookFor(RESOURCE_OPERATION.get), params: idParams },
    );
  }
  if (serves(RESOURCE_OPERATION.create)) {
    app = app.post(
      paths.collection,
      async (context: RouteContext) => {
        const body = field(context, "body");
        const row = await service.create(scopeOf(context), body);
        return status(statuses.created, row);
      },
      { ...hookFor(RESOURCE_OPERATION.create), body: schemas.create },
    );
  }
  if (serves(RESOURCE_OPERATION.update)) {
    app = app.patch(
      paths.item,
      (context: RouteContext) =>
        service.update(scopeOf(context), idOf(context), field(context, "body")),
      {
        ...hookFor(RESOURCE_OPERATION.update),
        params: idParams,
        body: schemas.update,
      },
    );
  }
  if (serves(RESOURCE_OPERATION.delete)) {
    app = app.delete(
      paths.item,
      async (context: RouteContext) => {
        await service.delete(scopeOf(context), idOf(context));
        return status(statuses.deleted);
      },
      { ...hookFor(RESOURCE_OPERATION.delete), params: idParams },
    );
  }
  return app;
}
