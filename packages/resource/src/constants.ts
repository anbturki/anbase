import type { KeysetDirection } from "@anbase/db";

/** What a resource answers: list, read one, create, update and delete. */
export const RESOURCE_OPERATIONS = [
  "list",
  "get",
  "create",
  "update",
  "delete",
] as const;
export type ResourceOperation = (typeof RESOURCE_OPERATIONS)[number];
export const RESOURCE_OPERATION = {
  list: "list",
  get: "get",
  create: "create",
  update: "update",
  delete: "delete",
} as const satisfies { readonly [Op in ResourceOperation]: Op };

/** Who may call an operation: a signed-in principal through the session guard, or anyone. */
export const ROUTE_GUARDS = ["session", "public"] as const;
export type RouteGuard = (typeof ROUTE_GUARDS)[number];
export const ROUTE_GUARD = {
  session: "session",
  public: "public",
} as const satisfies { readonly [Guard in RouteGuard]: Guard };

/** The page size a list returns when the caller names none, and the most it returns. */
export const RESOURCE_PAGE_SIZE = { default: 20, max: 100 } as const;

export interface ResourcePageSize {
  readonly default: number;
  readonly max: number;
}

/** How a repository lists when the caller sets nothing: newest first, `RESOURCE_PAGE_SIZE` rows. */
export const RESOURCE_REPOSITORY_DEFAULTS = {
  direction: "desc",
  pageSize: RESOURCE_PAGE_SIZE,
} as const satisfies {
  direction: KeysetDirection;
  pageSize: ResourcePageSize;
};

/** The path parameter an item route names: `/:id`. */
export const RESOURCE_ID_PARAM = "id";

/** The HTTP shape of the routes when the caller sets nothing; `createResourceRoutes` reads each. */
export const RESOURCE_HTTP_DEFAULTS = {
  guard: ROUTE_GUARD.session,
  status: { created: 201, deleted: 204 },
  paths: { collection: "", item: `/:${RESOURCE_ID_PARAM}` },
  listParams: { cursor: "cursor", limit: "limit" },
} as const;
