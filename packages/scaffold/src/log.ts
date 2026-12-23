import { type Colors, colors as sharedColors } from "./colors";

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  debug(message: string): void;
  step(message: string): void;
}

function ts(): string {
  const d = new Date();
  return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}:${d.getSeconds().toString().padStart(2, "0")}`;
}

/** `log` with its warnings dropped, for a caller that reports the recorded warnings itself. */
export function withoutWarnings(log: Logger): Logger {
  return { ...log, warn() {} };
}

/** `quiet` keeps warnings and errors only; `colors` defaults to the shared `colors`, so `configureColors` reaches it. */
export function createLogger(
  opts: { verbose?: boolean; quiet?: boolean; colors?: Colors } = {},
): Logger {
  const colors = opts.colors ?? sharedColors;
  return {
    info(message) {
      if (opts.quiet) return;
      console.log(`${colors.gray(ts())} ${colors.cyan("info")} ${message}`);
    },
    warn(message) {
      console.warn(`${colors.gray(ts())} ${colors.yellow("warn")} ${message}`);
    },
    error(message) {
      console.error(`${colors.gray(ts())} ${colors.red("error")} ${message}`);
    },
    debug(message) {
      if (!opts.verbose || opts.quiet) return;
      console.log(
        `${colors.gray(ts())} ${colors.gray("debug")} ${colors.gray(message)}`,
      );
    },
    step(message) {
      if (opts.quiet) return;
      console.log(`${colors.gray("│")} ${colors.green("◇")} ${message}`);
    },
  };
}
