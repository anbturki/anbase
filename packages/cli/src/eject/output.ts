import { colors } from "../colors";
import type { CommandIo } from "../contract/command-outcome";
import { WARN_LABEL } from "../contract/spelling";

/** Human-mode lines; under --json nothing is printed, since the result carries the same facts. */
export interface EjectOutput {
  log(...parts: unknown[]): void;
  error(...parts: unknown[]): void;
  warn(warnings: readonly string[]): void;
}

const SILENT: EjectOutput = {
  log: () => {},
  error: () => {},
  warn: () => {},
};

const CONSOLE: EjectOutput = {
  log: (...parts) => console.log(...parts),
  error: (...parts) => console.error(...parts),
  warn: (warnings) => {
    for (const warning of warnings)
      console.log(colors.yellow(WARN_LABEL), warning);
  },
};

export function outputFor(io: CommandIo): EjectOutput {
  if (io.json) return SILENT;
  return CONSOLE;
}
