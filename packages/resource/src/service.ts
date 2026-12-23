import {
  composeExtensions,
  type ExtendedOperation,
  runExtended,
} from "@anbase/extend";
import { RESOURCE_OPERATION, type ResourceOperation } from "./constants";
import {
  anbaseResourceErrors,
  ResourceConfigError,
  ResourceConflictError,
  type ResourceErrorPort,
} from "./errors";
import {
  RESOURCE_HOOK_POINTS,
  RESOURCE_OVERRIDE_POINTS,
  type ResourceCreateInput,
  type ResourceExtensions,
  type ResourceHookContext,
  type ResourceHookSignatures,
  type ResourceIdInput,
  type ResourceListInput,
  type ResourceOverrideSignatures,
  type ResourceUpdateInput,
} from "./extension-points";
import type {
  ResourceListQuery,
  ResourcePage,
  ResourceRepository,
  ResourceScope,
} from "./repository-port";

/** A resource name: the singular, in snake_case; it names the `<name>_not_found` code. */
export const RESOURCE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;

export interface ResourceServiceOptions {
  /** The singular, snake_case: `note`, `blog_post`. */
  readonly name: string;
  readonly errors?: ResourceErrorPort;
}

/** What the routes call; each method throws `errors.notFound` for a row outside the scope. */
export interface ResourceService<Row, Create, Update, Id = string> {
  readonly name: string;
  list(
    scope: ResourceScope,
    query: ResourceListQuery,
  ): Promise<ResourcePage<Row>>;
  get(scope: ResourceScope, id: Id): Promise<Row>;
  create(scope: ResourceScope, input: Create): Promise<Row>;
  update(scope: ResourceScope, id: Id, input: Update): Promise<Row>;
  delete(scope: ResourceScope, id: Id): Promise<void>;
}

type Operation<Input, Result> = ExtendedOperation<
  ResourceOperation,
  Input,
  Result,
  ResourceHookContext
>;

function found<Row>(row: Row | null, notFound: () => Error): Row {
  if (row === null) throw notFound();
  return row;
}

async function unlessConflict<T>(
  write: () => Promise<T>,
  conflict: () => Error,
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof ResourceConflictError) throw conflict();
    throw error;
  }
}

/**
 * The resource's use cases over a repository, with `before<Op>`/`after<Op>`
 * hooks, an override per operation and plugins (`@anbase/extend`). A row
 * another scope owns reads as missing.
 */
export function createResourceService<Row, Create, Update, Id = string>(
  repository: ResourceRepository<Row, Create, Update, Id>,
  options: ResourceServiceOptions,
  extensions: ResourceExtensions<Row, Create, Update, Id> = {},
): ResourceService<Row, Create, Update, Id> {
  if (!RESOURCE_NAME_PATTERN.test(options.name)) {
    throw new ResourceConfigError(
      `Resource name "${options.name}" must be snake_case: a lowercase letter, then lowercase letters, digits and underscores.`,
    );
  }
  const errors = options.errors ?? anbaseResourceErrors;
  const notFound = () => errors.notFound(options.name);
  const conflict = () => errors.conflict(options.name);
  const context: ResourceHookContext = { resource: options.name };
  const composed = composeExtensions<
    ResourceHookSignatures<Row, Create, Update, Id>,
    ResourceOverrideSignatures<Row, Create, Update, Id>
  >(extensions, {
    hooks: RESOURCE_HOOK_POINTS,
    overrides: RESOURCE_OVERRIDE_POINTS,
  });
  const onError = composed.hooks("onError");

  const list: Operation<ResourceListInput, ResourcePage<Row>> = {
    op: RESOURCE_OPERATION.list,
    before: composed.hooks("beforeList"),
    after: composed.hooks("afterList"),
    onError,
    overrides: composed.overrides("list"),
  };
  const get: Operation<ResourceIdInput<Id>, Row> = {
    op: RESOURCE_OPERATION.get,
    before: composed.hooks("beforeGet"),
    after: composed.hooks("afterGet"),
    onError,
    overrides: composed.overrides("get"),
  };
  const create: Operation<ResourceCreateInput<Create>, Row> = {
    op: RESOURCE_OPERATION.create,
    before: composed.hooks("beforeCreate"),
    after: composed.hooks("afterCreate"),
    onError,
    overrides: composed.overrides("create"),
  };
  const update: Operation<ResourceUpdateInput<Update, Id>, Row> = {
    op: RESOURCE_OPERATION.update,
    before: composed.hooks("beforeUpdate"),
    after: composed.hooks("afterUpdate"),
    onError,
    overrides: composed.overrides("update"),
  };
  const remove: Operation<ResourceIdInput<Id>, void> = {
    op: RESOURCE_OPERATION.delete,
    before: composed.hooks("beforeDelete"),
    after: composed.hooks("afterDelete"),
    onError,
    overrides: composed.overrides("delete"),
  };

  return {
    name: options.name,
    list: (scope, query) =>
      runExtended(list, { scope, query }, context, (call) =>
        repository.list(call.scope, call.query),
      ),
    get: (scope, id) =>
      runExtended(get, { scope, id }, context, async (call) =>
        found(await repository.get(call.scope, call.id), notFound),
      ),
    create: (scope, input) =>
      runExtended(create, { scope, input }, context, (call) =>
        unlessConflict(
          () => repository.create(call.scope, call.input),
          conflict,
        ),
      ),
    update: (scope, id, input) =>
      runExtended(update, { scope, id, input }, context, async (call) => {
        const write = () => repository.update(call.scope, call.id, call.input);
        return found(await unlessConflict(write, conflict), notFound);
      }),
    delete: (scope, id) =>
      runExtended(remove, { scope, id }, context, async (call) => {
        const deleted = await repository.delete(call.scope, call.id);
        if (!deleted) throw notFound();
      }),
  };
}
