import {
  AUTH_CLI_PACKAGE,
  BETTER_AUTH_PACKAGE,
  externalRange,
} from "../src/modules/auth/better-auth";

/** The auth CLI spec in a test project with no better-auth installed: the range the module installs. */
export const AUTH_CLI_SPEC = `${AUTH_CLI_PACKAGE}@${externalRange(BETTER_AUTH_PACKAGE)}`;

/** `<spec> generate`, the first two arguments of the schema generation command. */
export const AUTH_GENERATE = `${AUTH_CLI_SPEC} generate`;

export function isAuthGenerate(args: readonly string[]): boolean {
  return args[0] === AUTH_CLI_SPEC && args[1] === "generate";
}
