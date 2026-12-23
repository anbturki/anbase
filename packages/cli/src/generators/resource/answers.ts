import {
  RESOURCE_OPERATIONS,
  RESOURCE_PAGE_SIZE,
  ROUTE_GUARD,
  ROUTE_GUARDS,
} from "@anbase/resource/constants";
import type { Manifest } from "@anbase/scaffold";
import { AnswerError, type AnswerSpec, parseFlagAnswer } from "../../answers";
import { generatedMountCollision } from "../../modules/backend/health";
import { API_MOUNT } from "../../modules/paths";
import {
  FIELDS_FORMAT,
  FieldSpecError,
  parseFields,
  RESERVED_FIELD_NAMES,
} from "./fields";
import { CAMEL_NAME, SNAKE_NAME_SOURCE } from "./names";

/** What `--answer resource.<key>=<value>` names: the generator, as a module id names a module. */
export const RESOURCE_GENERATOR_ID = "resource";

/** The generator's own version, recorded with each resource so a later run can re-render it. */
export const RESOURCE_GENERATOR_VERSION = "0.1.0";

export const RESOURCE_ID_KINDS = ["uuid"] as const;
export type ResourceIdKind = (typeof RESOURCE_ID_KINDS)[number];
export const PAGINATION_KINDS = ["keyset"] as const;
export type PaginationKind = (typeof PAGINATION_KINDS)[number];
export const RESOURCE_LAYOUTS = ["feature"] as const;
export type ResourceLayout = (typeof RESOURCE_LAYOUTS)[number];
export const TEST_KINDS = ["route", "service"] as const;
export type TestKind = (typeof TEST_KINDS)[number];
export const TEST_KIND = {
  route: "route",
  service: "service",
} as const satisfies { readonly [K in TestKind]: K };
/** `tests=off`: no generated tests. */
export const TESTS_OFF = "off";
/** `scope=none`: a resource every caller shares. */
export const NO_SCOPE = "none";

export const RESOURCE_ANSWER_KEYS = {
  fields: "fields",
  plural: "plural",
  path: "path",
  scope: "scope",
  id: "id",
  timestamps: "timestamps",
  softDelete: "softDelete",
  operations: "operations",
  guards: "guards",
  pagination: "pagination",
  pageSize: "pageSize",
  maxPageSize: "maxPageSize",
  layout: "layout",
  tests: "tests",
  dir: "dir",
} as const;
export type ResourceAnswerKey =
  (typeof RESOURCE_ANSWER_KEYS)[keyof typeof RESOURCE_ANSWER_KEYS];

export const GUARD_SEPARATOR = ":";
export const LIST_SEPARATOR = ",";
const PAGE_SIZE_LIMIT = 1000;

/** A path of snake_case segments (route-design: snake_case, no trailing slash, no `:param`). */
const RESOURCE_PATH = /^(?:\/[a-z][a-z0-9_]*)+$/;
const DIR_PATTERN = /^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)*$/;
const OPERATION_SOURCE = `(?:${RESOURCE_OPERATIONS.join("|")})`;
const GUARD_SOURCE = `(?:${ROUTE_GUARDS.join("|")})`;
const GUARD_ENTRY_SOURCE = `${OPERATION_SOURCE}${GUARD_SEPARATOR}${GUARD_SOURCE}`;
/** One guard for every operation, or `<operation>:<guard>` entries. */
const GUARDS_PATTERN = new RegExp(
  `^(?:${GUARD_SOURCE}|${GUARD_ENTRY_SOURCE}(?:${LIST_SEPARATOR}${GUARD_ENTRY_SOURCE})*)$`,
);

function fieldsCheck(value: string): string | undefined {
  try {
    parseFields(value, RESERVED_FIELD_NAMES);
    return undefined;
  } catch (error) {
    if (error instanceof FieldSpecError) return error.message;
    throw error;
  }
}

export const RESOURCE_ANSWER_SPECS = {
  [RESOURCE_ANSWER_KEYS.fields]: {
    kind: "text",
    pattern: /^\S.*$/,
    format: FIELDS_FORMAT,
    check: fieldsCheck,
    description: `The resource's own columns, e.g. title:text,body:text?,dueAt:timestamp?:index (required; id, scope and timestamps come from other answers).`,
  },
  [RESOURCE_ANSWER_KEYS.plural]: {
    kind: "text",
    pattern: CAMEL_NAME,
    format: "a camelCase plural such as notes or blogPosts",
    description:
      "The plural: names the table (snake_case) and its export (default: the name plus s).",
  },
  [RESOURCE_ANSWER_KEYS.path]: {
    kind: "text",
    pattern: RESOURCE_PATH,
    format: `a snake_case path such as ${API_MOUNT}/blog_posts`,
    check: (path: string, manifest?: Manifest) =>
      generatedMountCollision(path, manifest),
    description: `Where the collection is served (default: ${API_MOUNT}/<plural in snake_case>).`,
  },
  [RESOURCE_ANSWER_KEYS.scope]: {
    kind: "text",
    pattern: new RegExp(`^(?:${NO_SCOPE}|${SNAKE_NAME_SOURCE})$`),
    format: `${NO_SCOPE}, or a snake_case column such as account_id`,
    description: `A text column every read and write filters on, set from the session guard's scope; ${NO_SCOPE} for a resource every caller shares (default: ${NO_SCOPE}).`,
    default: NO_SCOPE,
  },
  [RESOURCE_ANSWER_KEYS.id]: {
    kind: "choice",
    values: RESOURCE_ID_KINDS,
    description:
      "The primary key: uuid, a random UUID Postgres generates (default: uuid).",
    default: RESOURCE_ID_KINDS[0],
  },
  [RESOURCE_ANSWER_KEYS.timestamps]: {
    kind: "boolean",
    description:
      "createdAt and updatedAt columns; lists are ordered by createdAt (default: true).",
    default: true,
  },
  [RESOURCE_ANSWER_KEYS.softDelete]: {
    kind: "boolean",
    description:
      "A deletedAt column: delete sets it and the row is never read again (default: false).",
    default: false,
  },
  [RESOURCE_ANSWER_KEYS.operations]: {
    kind: "choices",
    values: RESOURCE_OPERATIONS,
    description: `The routes served (default: ${RESOURCE_OPERATIONS.join(",")}).`,
    default: RESOURCE_OPERATIONS,
  },
  [RESOURCE_ANSWER_KEYS.guards]: {
    kind: "text",
    pattern: GUARDS_PATTERN,
    format: `${ROUTE_GUARDS.join(" or ")} for every operation, or <operation>:<guard> entries such as list:public,get:public`,
    description: `Who may call each operation: ${ROUTE_GUARD.session} (the session guard) or ${ROUTE_GUARD.public}; an operation not named is ${ROUTE_GUARD.session} (default: ${ROUTE_GUARD.session}).`,
    default: ROUTE_GUARD.session,
  },
  [RESOURCE_ANSWER_KEYS.pagination]: {
    kind: "choice",
    values: PAGINATION_KINDS,
    description:
      "How lists page: keyset, a cursor on (createdAt, id) (default: keyset).",
    default: PAGINATION_KINDS[0],
  },
  [RESOURCE_ANSWER_KEYS.pageSize]: {
    kind: "integer",
    min: 1,
    max: PAGE_SIZE_LIMIT,
    description: `Rows a list returns when the request names no limit (default: ${RESOURCE_PAGE_SIZE.default}).`,
    default: RESOURCE_PAGE_SIZE.default,
  },
  [RESOURCE_ANSWER_KEYS.maxPageSize]: {
    kind: "integer",
    min: 1,
    max: PAGE_SIZE_LIMIT,
    description: `The most rows a list returns, whatever limit the request names (default: ${RESOURCE_PAGE_SIZE.max}).`,
    default: RESOURCE_PAGE_SIZE.max,
  },
  [RESOURCE_ANSWER_KEYS.layout]: {
    kind: "choice",
    values: RESOURCE_LAYOUTS,
    description:
      "Where the backend files go: feature, one directory per resource under dir (default: feature).",
    default: RESOURCE_LAYOUTS[0],
  },
  [RESOURCE_ANSWER_KEYS.tests]: {
    kind: "choices",
    values: [...TEST_KINDS, TESTS_OFF],
    description: `The tests written next to the resource, run against the project's database: ${TEST_KINDS.join(",")}, or ${TESTS_OFF} (default: ${TEST_KINDS.join(",")}).`,
    default: TEST_KINDS,
  },
  [RESOURCE_ANSWER_KEYS.dir]: {
    kind: "text",
    pattern: DIR_PATTERN,
    format: "a lowercase directory under apps/backend/src, such as features",
    description:
      "The directory under apps/backend/src the feature directories go in (default: features).",
    default: "features",
  },
} as const satisfies Record<ResourceAnswerKey, AnswerSpec>;

const KEY_PREFIX = `${RESOURCE_GENERATOR_ID}.`;

/** `--answer resource.<key>=<value>` flags, each checked against its spec. */
export function parseResourceAnswers(
  raws: readonly string[],
  manifest: Manifest,
): Partial<Record<ResourceAnswerKey, unknown>> {
  const parsed: Partial<Record<ResourceAnswerKey, unknown>> = {};
  for (const raw of raws) {
    const eq = raw.indexOf("=");
    const qualified = eq < 0 ? raw : raw.slice(0, eq);
    if (eq < 0 || !qualified.startsWith(KEY_PREFIX)) {
      throw new AnswerError(
        `--answer takes ${RESOURCE_GENERATOR_ID}.<key>=<value> here (e.g. ${RESOURCE_GENERATOR_ID}.fields=title:text), not "${raw}".`,
      );
    }
    const key = qualified.slice(KEY_PREFIX.length);
    const spec = specOf(key);
    if (spec === undefined) {
      throw new AnswerError(
        `--answer ${qualified}: unknown key; it takes ${Object.values(RESOURCE_ANSWER_KEYS).join(", ")}.`,
      );
    }
    parsed[spec.key] = parseFlagAnswer(
      spec.spec,
      raw.slice(eq + 1),
      qualified,
      manifest,
    );
  }
  return parsed;
}

function specOf(
  key: string,
): { key: ResourceAnswerKey; spec: AnswerSpec } | undefined {
  const known = Object.values(RESOURCE_ANSWER_KEYS).find(
    (candidate) => candidate === key,
  );
  if (known === undefined) return undefined;
  return { key: known, spec: RESOURCE_ANSWER_SPECS[known] };
}
