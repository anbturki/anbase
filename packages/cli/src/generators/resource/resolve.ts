import {
  RESOURCE_OPERATIONS,
  type ResourceOperation,
  ROUTE_GUARD,
  ROUTE_GUARDS,
  type RouteGuard,
} from "@anbase/resource/constants";
import { AnswerError } from "../../answers";
import { API_MOUNT } from "../../modules/paths";
import {
  GUARD_SEPARATOR,
  LIST_SEPARATOR,
  NO_SCOPE,
  PAGINATION_KINDS,
  type PaginationKind,
  RESOURCE_ANSWER_KEYS,
  RESOURCE_ANSWER_SPECS,
  RESOURCE_GENERATOR_ID,
  RESOURCE_ID_KINDS,
  RESOURCE_LAYOUTS,
  type ResourceAnswerKey,
  type ResourceIdKind,
  type ResourceLayout,
  TEST_KINDS,
  TESTS_OFF,
  type TestKind,
} from "./answers";
import {
  type Field,
  FieldSpecError,
  parseFields,
  RESERVED_FIELD_NAMES,
} from "./fields";
import { camelFromSnake, snakeCase } from "./names";

/** Every answer resolved, as the files are rendered from and the manifest records. */
export interface ResourcePlanAnswers {
  readonly fields: string;
  readonly plural: string;
  readonly path: string;
  readonly scope: string;
  readonly id: ResourceIdKind;
  readonly timestamps: boolean;
  readonly softDelete: boolean;
  readonly operations: readonly ResourceOperation[];
  readonly guards: string;
  readonly pagination: PaginationKind;
  readonly pageSize: number;
  readonly maxPageSize: number;
  readonly layout: ResourceLayout;
  readonly tests: readonly string[];
  readonly dir: string;
}

/** The answers as the templates read them. */
export interface ResolvedResource {
  readonly name: string;
  readonly answers: ResourcePlanAnswers;
  readonly fields: readonly Field[];
  /** The scope column's property, or undefined for an unscoped resource. */
  readonly scopeKey?: string;
  readonly scopeColumn?: string;
  readonly guards: Readonly<Record<ResourceOperation, RouteGuard>>;
  readonly tests: readonly TestKind[];
}

function isOperation(value: unknown): value is ResourceOperation {
  return RESOURCE_OPERATIONS.some((operation) => operation === value);
}

function isGuard(value: unknown): value is RouteGuard {
  return ROUTE_GUARDS.some((guard) => guard === value);
}

function isTestKind(value: string): value is TestKind {
  return TEST_KINDS.some((kind) => kind === value);
}

function oneOf<const K extends string>(
  kinds: readonly K[],
  value: unknown,
  fallback: K,
): K {
  return kinds.find((kind) => kind === value) ?? fallback;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function everyOperation(
  guard: RouteGuard,
): Record<ResourceOperation, RouteGuard> {
  return {
    list: guard,
    get: guard,
    create: guard,
    update: guard,
    delete: guard,
  };
}

function guardsOf(raw: string): Record<ResourceOperation, RouteGuard> {
  if (isGuard(raw)) return everyOperation(raw);
  const guards = everyOperation(ROUTE_GUARD.session);
  for (const entry of raw.split(LIST_SEPARATOR)) {
    const [operation, guard] = entry.split(GUARD_SEPARATOR);
    if (isOperation(operation) && isGuard(guard)) guards[operation] = guard;
  }
  return guards;
}

function testsOf(raw: readonly string[]): TestKind[] {
  if (raw.includes(TESTS_OFF)) {
    if (raw.length > 1) {
      throw new AnswerError(
        `--answer ${RESOURCE_GENERATOR_ID}.tests: ${TESTS_OFF} cannot be combined with ${TEST_KINDS.join(" or ")}.`,
      );
    }
    return [];
  }
  return raw.filter(isTestKind);
}

function listOf(
  value: unknown,
  fallback: readonly string[],
): readonly string[] {
  if (!Array.isArray(value)) return fallback;
  return value.filter((item): item is string => typeof item === "string");
}

function answerError(key: ResourceAnswerKey, reason: string): AnswerError {
  return new AnswerError(`--answer ${RESOURCE_GENERATOR_ID}.${key}: ${reason}`);
}

/** The answers with every default filled in, checked against each other. */
export function resolveResource(
  name: string,
  passed: Partial<Record<ResourceAnswerKey, unknown>>,
): ResolvedResource {
  const specs = RESOURCE_ANSWER_SPECS;
  const plural = text(passed.plural, `${name}s`);
  const scope = text(passed.scope, specs.scope.default);
  const scopeKey = scope === NO_SCOPE ? undefined : camelFromSnake(scope);
  const fieldsRaw = text(passed.fields, "");
  const reserved: string[] = [...RESERVED_FIELD_NAMES];
  if (scopeKey !== undefined) reserved.push(scopeKey);
  let fields: readonly Field[];
  try {
    fields = parseFields(fieldsRaw, reserved);
  } catch (error) {
    if (!(error instanceof FieldSpecError)) throw error;
    throw answerError(RESOURCE_ANSWER_KEYS.fields, error.message);
  }
  const operations = listOf(passed.operations, specs.operations.default).filter(
    isOperation,
  );
  const pageSize = Number(passed.pageSize ?? specs.pageSize.default);
  const maxPageSize = Number(passed.maxPageSize ?? specs.maxPageSize.default);
  if (pageSize > maxPageSize) {
    throw answerError(
      RESOURCE_ANSWER_KEYS.pageSize,
      `${pageSize} is above maxPageSize ${maxPageSize}; raise maxPageSize or lower pageSize.`,
    );
  }
  const guardsRaw = text(passed.guards, specs.guards.default);
  const guards = guardsOf(guardsRaw);
  const publicOperations = operations.filter(
    (operation) => guards[operation] === ROUTE_GUARD.public,
  );
  if (scopeKey !== undefined && publicOperations.length) {
    throw answerError(
      RESOURCE_ANSWER_KEYS.guards,
      `${publicOperations.join(", ")} cannot be ${ROUTE_GUARD.public} on a scoped resource, whose rows are filtered by the session's scope; use scope=${NO_SCOPE} or keep them ${ROUTE_GUARD.session}.`,
    );
  }
  const testsRaw = listOf(passed.tests, specs.tests.default);
  const answers: ResourcePlanAnswers = {
    fields: fieldsRaw,
    plural,
    path: text(passed.path, `${API_MOUNT}/${snakeCase(plural)}`),
    scope,
    id: oneOf(RESOURCE_ID_KINDS, passed.id, specs.id.default),
    timestamps: flag(passed.timestamps, specs.timestamps.default),
    softDelete: flag(passed.softDelete, specs.softDelete.default),
    operations,
    guards: guardsRaw,
    pagination: oneOf(
      PAGINATION_KINDS,
      passed.pagination,
      specs.pagination.default,
    ),
    pageSize,
    maxPageSize,
    layout: oneOf(RESOURCE_LAYOUTS, passed.layout, specs.layout.default),
    tests: testsRaw,
    dir: text(passed.dir, specs.dir.default),
  };
  return {
    name,
    answers,
    fields,
    scopeKey,
    scopeColumn: scopeKey === undefined ? undefined : scope,
    guards,
    tests: testsOf(testsRaw),
  };
}
