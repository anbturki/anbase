import type { ValidationIssue } from "@anbase/errors";
import type { AuditJsonValue, AuditMetadata } from "./audit-event";
import type { AuditPolicy } from "./audit-policy";

const LINE_BREAKS = /[\r\n]/g;

function stripLineBreaks(value: string): string {
  return value.replace(LINE_BREAKS, "");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

interface WalkState {
  policy: AuditPolicy;
  issues: ValidationIssue[];
  ancestors: Set<object>;
}

/** `defineProperty`, so a `__proto__` key is stored as data instead of replacing the prototype. */
function setEntry(
  target: AuditMetadata,
  key: string,
  value: AuditJsonValue,
): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function walkObject(
  value: Record<string, unknown>,
  path: string,
  state: WalkState,
): AuditMetadata {
  state.ancestors.add(value);
  const result: AuditMetadata = {};
  for (const [rawKey, child] of Object.entries(value)) {
    const key = stripLineBreaks(rawKey);
    if (state.policy.redactKeys.has(key.toLowerCase())) {
      setEntry(result, key, state.policy.redactionCensor);
      continue;
    }
    const sanitized = walk(child, `${path}.${key}`, state);
    if (sanitized !== undefined) setEntry(result, key, sanitized);
  }
  state.ancestors.delete(value);
  return result;
}

function walkArray(
  value: readonly unknown[],
  path: string,
  state: WalkState,
): AuditJsonValue[] {
  state.ancestors.add(value);
  const result = value.map(
    (child, index) => walk(child, `${path}[${index}]`, state) ?? null,
  );
  state.ancestors.delete(value);
  return result;
}

/** JSON.stringify's semantics, except that values it would mangle silently are rejected. */
function walk(
  value: unknown,
  path: string,
  state: WalkState,
): AuditJsonValue | undefined {
  if (value === null || typeof value === "boolean") return value;
  if (value === undefined) return undefined;
  if (typeof value === "string") return stripLineBreaks(value);
  if (typeof value === "number") {
    if (Number.isFinite(value)) return value;
    state.issues.push({ path, message: "Must be a finite number." });
    return undefined;
  }
  if (value instanceof Date) {
    if (!Number.isNaN(value.getTime())) return value.toISOString();
    state.issues.push({ path, message: "Must be a valid date." });
    return undefined;
  }
  if (typeof value === "object" && state.ancestors.has(value)) {
    state.issues.push({ path, message: "Must not contain a cycle." });
    return undefined;
  }
  if (
    typeof value === "object" &&
    state.ancestors.size >= state.policy.metadataMaxDepth
  ) {
    state.issues.push({
      path,
      message: `Must nest at most ${state.policy.metadataMaxDepth} levels.`,
    });
    return undefined;
  }
  if (Array.isArray(value)) return walkArray(value, path, state);
  if (isPlainObject(value)) return walkObject(value, path, state);
  state.issues.push({ path, message: "Must be a JSON value." });
  return undefined;
}

/**
 * Redacts secret-named keys at any depth, strips CR and LF from every key and
 * string (log injection, OWASP Logging Cheat Sheet), and pushes an issue for
 * each value that has no JSON form.
 */
export function sanitizeMetadata(
  metadata: Record<string, unknown>,
  policy: AuditPolicy,
  issues: ValidationIssue[],
): AuditMetadata {
  if (!isPlainObject(metadata)) {
    issues.push({ path: "metadata", message: "Must be a plain object." });
    return {};
  }
  return walkObject(metadata, "metadata", {
    policy,
    issues,
    ancestors: new Set(),
  });
}
