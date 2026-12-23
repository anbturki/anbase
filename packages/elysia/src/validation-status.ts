import { ERROR_CODES, type ErrorCode, STATUS_FOR_CODE } from "@anbase/errors";

/**
 * Every `ValidationError.type` Elysia 1.4 constructs. Elysia declares the
 * field as a plain `string`, so this list is the closed set: `headers` comes
 * from the compiled (AOT) handler, `header` from the dynamic one, `property`
 * from a custom `t.*` type's decode or encode, `message` from a WebSocket
 * payload, and `env` from startup `env` validation.
 */
export const ELYSIA_VALIDATION_TYPES = [
  "body",
  "query",
  "params",
  "headers",
  "header",
  "cookie",
  "message",
  "property",
  "response",
  "env",
] as const;

export type ElysiaValidationType = (typeof ELYSIA_VALIDATION_TYPES)[number];

/** The table key for a `type` not in `ELYSIA_VALIDATION_TYPES`. */
export const UNMAPPED_VALIDATION_TYPE = "unmapped";

/** The table key for a `t.File({ type })` upload of another type (Elysia's `InvalidFileType`). */
export const FILE_TYPE_VALIDATION = "fileType";

export const VALIDATION_STATUS_KEYS = [
  ...ELYSIA_VALIDATION_TYPES,
  UNMAPPED_VALIDATION_TYPE,
  FILE_TYPE_VALIDATION,
] as const;

export type ValidationStatusKey = (typeof VALIDATION_STATUS_KEYS)[number];

export type ValidationStatusTable = Record<ValidationStatusKey, number>;

const DEFAULT_CLIENT_CODE = "unprocessable" satisfies ErrorCode;
const CLIENT_FAILURE = STATUS_FOR_CODE[DEFAULT_CLIENT_CODE];
const SERVER_FAILURE = STATUS_FOR_CODE.internal;

/**
 * `property` cannot say whether a request value or a response value failed,
 * so it fails closed: a response shape never reaches the wire by default.
 * `fileType` follows `body` unless set itself (see `resolveValidationStatusTable`).
 */
export const DEFAULT_VALIDATION_STATUS = {
  body: CLIENT_FAILURE,
  query: CLIENT_FAILURE,
  params: CLIENT_FAILURE,
  headers: CLIENT_FAILURE,
  header: CLIENT_FAILURE,
  cookie: CLIENT_FAILURE,
  message: CLIENT_FAILURE,
  property: SERVER_FAILURE,
  response: SERVER_FAILURE,
  env: SERVER_FAILURE,
  [UNMAPPED_VALIDATION_TYPE]: SERVER_FAILURE,
  [FILE_TYPE_VALIDATION]: CLIENT_FAILURE,
} as const satisfies ValidationStatusTable;

const ERROR_STATUS_RANGE = { min: 400, max: 599 } as const;

function isStatusKey(type: string): type is ValidationStatusKey {
  return VALIDATION_STATUS_KEYS.some((known) => known === type);
}

// A wrong upload type is a body problem, so a project that moved body
// failures elsewhere moves these too unless it names fileType itself.
function defaultFor(
  type: ValidationStatusKey,
  table: ValidationStatusTable,
): number {
  if (type === FILE_TYPE_VALIDATION) return table.body;
  return DEFAULT_VALIDATION_STATUS[type];
}

function assertErrorStatus(type: string, status: number): void {
  const inRange =
    status >= ERROR_STATUS_RANGE.min && status <= ERROR_STATUS_RANGE.max;
  if (Number.isInteger(status) && inRange) return;
  throw new RangeError(
    `validationStatus.${type} must be an integer HTTP error status from ${ERROR_STATUS_RANGE.min} to ${ERROR_STATUS_RANGE.max}, got ${status}.`,
  );
}

export function resolveValidationStatusTable(
  overrides: Partial<ValidationStatusTable> = {},
): ValidationStatusTable {
  const table: ValidationStatusTable = { ...DEFAULT_VALIDATION_STATUS };
  for (const type of VALIDATION_STATUS_KEYS) {
    const status = overrides[type] ?? defaultFor(type, table);
    assertErrorStatus(type, status);
    table[type] = status;
  }
  return table;
}

export function validationStatusFor(
  table: ValidationStatusTable,
  type: string,
): number {
  if (isStatusKey(type)) return table[type];
  return table[UNMAPPED_VALIDATION_TYPE];
}

/**
 * The `@anbase/errors` code whose status is `status`, so an overridden 400
 * reads `bad_request`; a status no code owns keeps `DEFAULT_CLIENT_CODE`.
 */
export function clientCodeFor(status: number): ErrorCode {
  const owner = ERROR_CODES.find((code) => STATUS_FOR_CODE[code] === status);
  return owner ?? DEFAULT_CLIENT_CODE;
}
