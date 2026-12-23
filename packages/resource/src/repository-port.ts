/**
 * Who a call is made for: the scope (account, team, project) the session
 * guard resolved, or `null` for a resource that has no scope column.
 */
export interface ResourceScope {
  readonly scopeId: string | null;
}

export interface ResourceListQuery {
  /** The `nextCursor` of the page before; the first page without one. */
  readonly cursor?: string;
  /** Rows per page; the repository clamps it to its own range. */
  readonly limit?: number;
}

export interface ResourcePage<Row> {
  readonly items: Row[];
  readonly hasMore: boolean;
  readonly nextCursor: string | null;
}

/**
 * Storage for one resource. Every method takes the scope and must never read
 * or write a row of another scope; `null` from `get`/`update` and `false`
 * from `delete` mean "no such row in this scope".
 */
export interface ResourceRepository<Row, Create, Update, Id = string> {
  list(
    scope: ResourceScope,
    query: ResourceListQuery,
  ): Promise<ResourcePage<Row>>;
  get(scope: ResourceScope, id: Id): Promise<Row | null>;
  create(scope: ResourceScope, input: Create): Promise<Row>;
  update(scope: ResourceScope, id: Id, input: Update): Promise<Row | null>;
  delete(scope: ResourceScope, id: Id): Promise<boolean>;
}
