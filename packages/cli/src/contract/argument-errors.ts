import { CliError } from "./cli-error";
import { CLI_ERROR_CODE } from "./codes";
import { cliErrorHint } from "./hints";
import { nextStepIn } from "./next-step";

/**
 * A required argument the command line left out: one shape for every command,
 * so `param`, `missing` and `next` read the same whichever command refuses.
 */
export function missingArgumentError(options: {
  argument: string;
  message: string;
  usage: string;
  /** Where the command ran, so the step names its directory. */
  cwd?: string;
}): CliError {
  const placeholder = `<${options.argument}>`;
  return new CliError({
    code: CLI_ERROR_CODE.INPUT_REQUIRED,
    message: options.message,
    param: placeholder,
    missing: [{ flag: placeholder }],
    hint: cliErrorHint(CLI_ERROR_CODE.INPUT_REQUIRED),
    next: [
      nextStepIn(options.cwd, {
        command: options.usage,
        when: "with the argument filled in",
      }),
    ],
  });
}
