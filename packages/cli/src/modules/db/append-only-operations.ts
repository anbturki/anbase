/** The operations an append-only guard refuses; `db.appendOnlyAllow` lets a table keep some. */
export const APPEND_ONLY_OPERATIONS = ["update", "delete", "truncate"] as const;

export type AppendOnlyOperation = (typeof APPEND_ONLY_OPERATIONS)[number];

export const APPEND_ONLY_OPERATION = {
  update: "update",
  delete: "delete",
  truncate: "truncate",
} as const satisfies Record<AppendOnlyOperation, AppendOnlyOperation>;

/** The operations db's DML grant gives the app role, so a revoke takes them back. */
export const REVOCABLE_OPERATIONS = [
  APPEND_ONLY_OPERATION.update,
  APPEND_ONLY_OPERATION.delete,
] as const;

type RevocableOperation = (typeof REVOCABLE_OPERATIONS)[number];

export const REVOCABLE_PRIVILEGES = {
  update: "UPDATE",
  delete: "DELETE",
} as const satisfies Record<RevocableOperation, string>;

/** `operations` in `APPEND_ONLY_OPERATIONS` order, each once. */
export function inOperationOrder(
  operations: readonly AppendOnlyOperation[],
): AppendOnlyOperation[] {
  return APPEND_ONLY_OPERATIONS.filter((op) => operations.includes(op));
}

export function isAppendOnlyOperation(
  value: string,
): value is AppendOnlyOperation {
  return APPEND_ONLY_OPERATIONS.some((op) => op === value);
}
