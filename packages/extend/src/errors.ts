export const EXTENSION_ERROR_CODES = [
  "HOOK_FAILED",
  "PLUGIN_DUPLICATE",
  "PLUGIN_REQUIRES",
  "INVALID_PLUGIN_ID",
  "UNKNOWN_EXTENSION_POINT",
] as const;
export type ExtensionErrorCode = (typeof EXTENSION_ERROR_CODES)[number];
export const EXTENSION_ERROR_CODE = {
  HOOK_FAILED: "HOOK_FAILED",
  PLUGIN_DUPLICATE: "PLUGIN_DUPLICATE",
  PLUGIN_REQUIRES: "PLUGIN_REQUIRES",
  INVALID_PLUGIN_ID: "INVALID_PLUGIN_ID",
  UNKNOWN_EXTENSION_POINT: "UNKNOWN_EXTENSION_POINT",
} as const satisfies { readonly [Code in ExtensionErrorCode]: Code };

export interface ExtensionErrorInit {
  readonly code: ExtensionErrorCode;
  /** The hook, override, key or plugin the failure names, e.g. `afterSend`. */
  readonly point: string;
  readonly hint: string;
  readonly cause?: unknown;
  /** With HOOK_FAILED: true when the operation itself completed, so retrying it repeats it. */
  readonly operationCompleted?: boolean;
  /** With HOOK_FAILED from an after hook: what the completed operation returned. */
  readonly result?: unknown;
  /** With HOOK_FAILED from an onError hook: the operation's own error. */
  readonly original?: unknown;
}

export class ExtensionError extends Error {
  readonly code: ExtensionErrorCode;
  readonly point: string;
  readonly hint: string;
  readonly operationCompleted: boolean;
  readonly result: unknown;
  readonly original: unknown;

  constructor(message: string, init: ExtensionErrorInit) {
    super(message, { cause: init.cause });
    this.name = "ExtensionError";
    this.code = init.code;
    this.point = init.point;
    this.hint = init.hint;
    this.operationCompleted = init.operationCompleted ?? false;
    this.result = init.result;
    this.original = init.original;
  }
}

const CODES: ReadonlySet<string> = new Set(EXTENSION_ERROR_CODES);

/**
 * Structural rather than `instanceof`, so an error from another installed copy
 * of this package is still recognised; a stray `code` alone does not match.
 */
export function isExtensionFailure(error: unknown): error is ExtensionError {
  if (!(error instanceof Error)) return false;
  const code: unknown = Reflect.get(error, "code");
  const point: unknown = Reflect.get(error, "point");
  const completed: unknown = Reflect.get(error, "operationCompleted");
  return (
    typeof code === "string" &&
    CODES.has(code) &&
    typeof point === "string" &&
    typeof completed === "boolean"
  );
}
