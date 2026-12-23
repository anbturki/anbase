const SCOPE_PATTERN = /^@[a-z0-9-~][a-z0-9-._~]*$/;

export class InvalidScopeError extends Error {
  constructor(readonly scope: string) {
    super(
      `Invalid scope "${scope}": expected an npm scope such as @myapp (lowercase letters, digits, '-', '_', '.', '~').`,
    );
    this.name = "InvalidScopeError";
  }
}

export function isValidScope(scope: string): boolean {
  return SCOPE_PATTERN.test(scope);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const PACKAGE_NAME_CHARS = "A-Za-z0-9._~@-";

/**
 * The one rule for what a scope looks like in text: `<scope>/` not preceded
 * by a package-name character, so `@t` matches `@t/db` but not `@at/db` or
 * `x@t/db`, and a bare `@t` is never rewritten.
 */
function scopeToken(scope: string): RegExp {
  return new RegExp(`(?<![${PACKAGE_NAME_CHARS}])${escapeRegExp(scope)}/`, "g");
}

export function mentionsScope(text: string, scope: string): boolean {
  return scopeToken(scope).test(text);
}

export type ScopeRewrite = (text: string, from: string, to: string) => string;

/** Rewrites every `<from>/` scope token in `text` to `<to>/`. */
export function rescope(text: string, from: string, to: string): string {
  if (from === to) return text;
  return text.replace(scopeToken(from), () => `${to}/`);
}
