import { colors } from "../../colors";
import { type CliError, HUMAN_STYLE } from "../cli-error";
import type { Reporter } from "../reporter";
import { ERROR_LABEL } from "../spelling";

// Through console, as the commands always printed: Bun's console adds its own
// colour codes on a colour terminal, so a raw stream write would not match.
export function createHumanReporter(): Reporter {
  return {
    succeed(_command, result) {
      if (result.human !== undefined) console.log(result.human);
    },
    fail(_command, error: CliError) {
      switch (error.human.style) {
        case HUMAN_STYLE.labelled:
          console.error(colors.red(ERROR_LABEL), error.message);
          break;
        case HUMAN_STYLE.plain:
          console.error(colors.red(error.message));
          break;
        case HUMAN_STYLE.silent:
          break;
      }
      if (error.human.trailer !== undefined) console.error(error.human.trailer);
    },
  };
}
