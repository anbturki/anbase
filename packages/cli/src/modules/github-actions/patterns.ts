import {
  DEPLOY_TARGETS,
  JOB,
  JOB_KINDS,
  JOB_SCOPE_SEPARATOR,
} from "./constants";

// Regex sources the answers and the recorded sibling answers are checked
// against. Anything rendered into a shell script passes one of these first.

export function list(item: string): string {
  return `${item}(?:,${item})*`;
}

export function optionalList(item: string): RegExp {
  return new RegExp(`^(?:${list(item)})?$`);
}

export function anchored(source: string): RegExp {
  return new RegExp(`^${source}$`);
}

export const ENVIRONMENT = "[a-z0-9]+(?:-[a-z0-9]+)*";

/** A secret or variable name; the CI provider adds its own reserved names. */
export const NAME = "[A-Z_][A-Z0-9_]*";
export const NAME_FORMAT =
  "uppercase letters, digits and underscores, not starting with a digit";

export const SEGMENT = "(?!\\.{1,2}(?:/|$))[A-Za-z0-9._-]+";
export const RELATIVE_PATH = `${SEGMENT}(?:/${SEGMENT})*`;
export const RELATIVE_PATH_FORMAT =
  "a path relative to the project root: letters, digits, . _ - separated by /, with no . or .. segment";

export const BRANCH = "[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*";
export const RUNNER = "[A-Za-z0-9][A-Za-z0-9._-]*";
export const TARGET = `(?:${DEPLOY_TARGETS.join("|")})`;

/** `<job>` or `deploy.<env>`. */
export const JOB_KEY = `(?:${JOB_KINDS.join("|")}|${JOB.deploy}\\${JOB_SCOPE_SEPARATOR}${ENVIRONMENT})`;
