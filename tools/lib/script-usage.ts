import { CLI_ERROR_CODE } from "../../packages/cli/src/contract/codes";
import { ENVELOPE_VERSION } from "../../packages/cli/src/contract/envelope";

export const SCRIPT_EXIT = { ok: 0, failed: 1, usage: 2 } as const;

const JSON_FLAG = "--json";
// node:util parseArgs' error code for a flag it does not know.
const UNKNOWN_OPTION = "ERR_PARSE_ARGS_UNKNOWN_OPTION";

function usageCode(error: unknown): string {
  const code = error instanceof Error ? Reflect.get(error, "code") : undefined;
  return code === UNKNOWN_OPTION
    ? CLI_ERROR_CODE.UNKNOWN_FLAG
    : CLI_ERROR_CODE.INVALID_FLAG_VALUE;
}

/**
 * Reports a flag parseArgs refused and exits 2. parseArgs throws before
 * `--json` is known, so the flag is read from argv: with it, the error is the
 * same `{ v, ok, command, error }` document the CLI prints.
 */
export function exitOnUsageError(
  command: string,
  usage: string,
  error: unknown,
): never {
  const message = error instanceof Error ? error.message : String(error);
  if (process.argv.includes(JSON_FLAG)) {
    const failure = { code: usageCode(error), message, hint: usage };
    console.log(
      JSON.stringify({
        v: ENVELOPE_VERSION,
        ok: false,
        command,
        error: failure,
      }),
    );
  } else {
    console.error(`${command}: ${message}\n${usage}`);
  }
  process.exit(SCRIPT_EXIT.usage);
}
