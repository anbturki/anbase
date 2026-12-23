import { AppError, ConflictError, NotFoundError } from "@anbase/errors";

/** Stable codes of the server errors a resource raises at request time; each answers 500. */
export const RESOURCE_ERROR_CODES = [
  "resource_scope_missing",
  "resource_write_lost",
] as const;
export type ResourceErrorCode = (typeof RESOURCE_ERROR_CODES)[number];
export const RESOURCE_ERROR_CODE = {
  scopeMissing: "resource_scope_missing",
  writeLost: "resource_write_lost",
} as const satisfies Record<string, ResourceErrorCode>;

const INTERNAL = "internal";

/** The suffix of the code a missing row answers with: `note` gives `note_not_found`. */
export const RESOURCE_NOT_FOUND_SUFFIX = "_not_found";

/** The suffix of the code a write that breaks a unique rule answers with: `note_conflict`. */
export const RESOURCE_CONFLICT_SUFFIX = "_conflict";

/**
 * What a resource throws when a row is missing or belongs to another scope.
 * A port, as `SessionGuardErrorPort` is: a service with its own error base
 * class maps the refusal to it instead of adopting `@anbase/errors`.
 */
export interface ResourceErrorPort {
  notFound(resource: string): Error;
  /** A create or update the store refused as a duplicate (`ResourceConflictError`). */
  conflict(resource: string): Error;
}

/**
 * A 404 with the code `<resource>_not_found`. Another scope's row answers
 * the same, so an id never reveals that it exists elsewhere.
 */
export const anbaseResourceErrors: ResourceErrorPort = {
  notFound: (resource) =>
    new NotFoundError(
      `No ${resource} with that id.`,
      undefined,
      `${resource}${RESOURCE_NOT_FOUND_SUFFIX}`,
    ),
  conflict: (resource) =>
    new ConflictError(
      `A ${resource} with these values already exists.`,
      undefined,
      `${resource}${RESOURCE_CONFLICT_SUFFIX}`,
    ),
};

/**
 * What a repository throws when a write breaks a unique rule, so the
 * service can answer `errors.conflict` without knowing the store.
 */
export class ResourceConflictError extends Error {
  constructor(resource: string, options?: ErrorOptions) {
    super(`${resource}: the write breaks a unique rule.`, options);
    this.name = "ResourceConflictError";
  }
}

/** A resource built with options that cannot work together: thrown at startup, never for a request. */
export class ResourceConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResourceConfigError";
  }
}

/**
 * A scoped repository was called without a scope: a route that skipped the
 * session guard's `scope` check. Refused before any query, as a server error.
 */
export class ResourceScopeMissingError extends AppError {
  constructor(resource: string) {
    super(
      INTERNAL,
      `${resource}: a scoped resource was called without a scope; guard its routes with { scope: true }.`,
      undefined,
      RESOURCE_ERROR_CODE.scopeMissing,
    );
  }
}

/** A write the store reports as done that returned no row: a server error, never a client one. */
export class ResourceWriteLostError extends AppError {
  constructor(resource: string) {
    super(
      INTERNAL,
      `${resource}: the store accepted the write but returned no row.`,
      undefined,
      RESOURCE_ERROR_CODE.writeLost,
    );
  }
}
