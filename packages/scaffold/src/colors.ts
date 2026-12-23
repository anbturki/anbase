import { styleText } from "node:util";

/** Text formats `createColors` offers; each is a `util.inspect.colors` name. */
export const COLOR_FORMATS = [
  "bold",
  "dim",
  "black",
  "red",
  "green",
  "yellow",
  "magenta",
  "cyan",
  "white",
  "gray",
  "bgRed",
  "bgCyan",
] as const;
export type ColorFormat = (typeof COLOR_FORMATS)[number];

export type Colorize = (text: string | number) => string;
export type Colors = Readonly<Record<ColorFormat, Colorize>>;

/** What `colorSupport` reads; `process` by default. */
export interface ColorSource {
  env: Readonly<Record<string, string | undefined>>;
  argv: readonly string[];
  platform: string;
  stdout: { isTTY?: boolean };
}

/** The two colour switches, without their dashes: a CLI declares them from here so the spellings never drift. */
export const COLOR_FLAGS = {
  color: "color",
  noColor: "no-color",
} as const;

const NO_COLOR_FLAG = `--${COLOR_FLAGS.noColor}`;
const COLOR_FLAG = `--${COLOR_FLAGS.color}`;
const DUMB_TERMINAL = "dumb";
const WINDOWS = "win32";

function isSet(value: string | undefined): boolean {
  return value !== undefined && value !== "";
}

export type CiClassifier = (env: ColorSource["env"]) => boolean;

/**
 * picocolors' CI test: any non-empty `CI`, `CI=false` included. Stricter
 * rules (ci-info's, which skips `CI=false`) are passed as `isCi`; this one
 * stays the default so piped output keeps picocolors' bytes.
 */
export function isCiVariableSet(env: ColorSource["env"]): boolean {
  return isSet(env.CI);
}

export interface ColorSupportOptions {
  /** Decides whether the environment is CI, which turns colour on. Default `isCiVariableSet`. */
  isCi?: CiClassifier;
}

/**
 * Whether output gets colour. The rule picocolors 1.1.1 applied, kept so the
 * CLI prints the same bytes: `util.styleText`'s own check also honours
 * FORCE_COLOR=0 and ignores CI, which would change piped output.
 */
export function colorSupport(
  source: ColorSource = process,
  { isCi = isCiVariableSet }: ColorSupportOptions = {},
): boolean {
  const { env, argv } = source;
  if (isSet(env.NO_COLOR) || argv.includes(NO_COLOR_FLAG)) return false;
  const interactive =
    source.stdout.isTTY === true && env.TERM !== DUMB_TERMINAL;
  const forced = isSet(env.FORCE_COLOR) || argv.includes(COLOR_FLAG);
  return forced || source.platform === WINDOWS || interactive || isCi(env);
}

function plain(text: string | number): string {
  return String(text);
}

function colorsFrom(style: (format: ColorFormat) => Colorize): Colors {
  return {
    bold: style("bold"),
    dim: style("dim"),
    black: style("black"),
    red: style("red"),
    green: style("green"),
    yellow: style("yellow"),
    magenta: style("magenta"),
    cyan: style("cyan"),
    white: style("white"),
    gray: style("gray"),
    bgRed: style("bgRed"),
    bgCyan: style("bgCyan"),
  };
}

/** One formatter per `COLOR_FORMATS` entry; with `enabled` false each returns its text unchanged. */
export function createColors(enabled: boolean = colorSupport()): Colors {
  // validateStream is off because `enabled` already decided, by the rule above.
  return colorsFrom((format) =>
    enabled
      ? (text) => styleText(format, String(text), { validateStream: false })
      : plain,
  );
}

// One process-wide choice, like `configurePrompts`: a CLI resolves it once
// from its parsed command line. Until then `colorSupport()` decides, on first use.
let configured: Colors | undefined;

function active(): Colors {
  configured ??= createColors();
  return configured;
}

/** Sets whether `colors`, and every logger built without its own `colors`, writes escapes. */
export function configureColors(enabled: boolean): void {
  configured = createColors(enabled);
}

/** Runs `work` with colour set to `enabled`, then puts back the choice in force before it. */
export async function withColors<T>(
  enabled: boolean,
  work: () => Promise<T>,
): Promise<T> {
  const previous = configured;
  configureColors(enabled);
  try {
    return await work();
  } finally {
    configured = previous;
  }
}

/** The shared formatters: each call reads the choice `configureColors` made, else `colorSupport()`. */
export const colors: Colors = colorsFrom(
  (format) => (text) => active()[format](text),
);
