import { type ParseArgsOptionsConfig, parseArgs } from "node:util";
import { COLOR_FLAGS } from "@anbase/scaffold";
import { VALUE_FLAGS } from "./commands/flags";

/** Every switch a command or the CLI takes; the token after one is always a positional. */
export const BOOLEAN_FLAGS = [
  "help",
  "version",
  "yes",
  "force",
  "apply",
  "assume-defaults",
  "no-wiring",
  "no-bump",
  "no-manifest",
  "skip-format",
  "dry-run",
  "no-pin",
  "no-install",
  "json",
  "no-input",
  COLOR_FLAGS.color,
  COLOR_FLAGS.noColor,
  "read-only",
  "skip-checks",
] as const;
export type BooleanFlag = (typeof BOOLEAN_FLAGS)[number];
export const BOOLEAN_FLAG = {
  help: "help",
  version: "version",
  yes: "yes",
  force: "force",
  apply: "apply",
  assumeDefaults: "assume-defaults",
  noWiring: "no-wiring",
  noBump: "no-bump",
  noManifest: "no-manifest",
  skipFormat: "skip-format",
  dryRun: "dry-run",
  noPin: "no-pin",
  noInstall: "no-install",
  json: "json",
  noInput: "no-input",
  color: COLOR_FLAGS.color,
  noColor: COLOR_FLAGS.noColor,
  readOnly: "read-only",
  skipChecks: "skip-checks",
} as const satisfies Record<string, BooleanFlag>;

/** The one-letter spellings: `-h`, `-v`, `-y`. */
export const SHORT_FLAGS = {
  help: "h",
  version: "v",
  yes: "y",
} as const satisfies Partial<Record<BooleanFlag, string>>;

/** Everything after it is a positional, never a flag. */
export const OPTION_TERMINATOR = "--";
const SWITCH_ON = "true";
const DASH = "-";

/** The command line before its command is known: the command word, and every flag read loosely. */
export interface ParsedArgv {
  argv: readonly string[];
  command: string | undefined;
  flags: Record<string, string | boolean>;
}

/**
 * `--<switch>=true` as plain `--<switch>`, which node's parser refuses but
 * the CLI has always accepted. Positions stay put, so token indexes still
 * point into the argv the user typed.
 */
export function normalizeSwitches(
  argv: readonly string[],
  switches: readonly string[],
): string[] {
  const terminator = argv.indexOf(OPTION_TERMINATOR);
  return argv.map((token, index) => {
    const afterTerminator = terminator !== -1 && index > terminator;
    if (afterTerminator) return token;
    const on = switches.find((name) => token === `--${name}=${SWITCH_ON}`);
    return on === undefined ? token : `--${on}`;
  });
}

function scanOptions(): ParseArgsOptionsConfig {
  const options: ParseArgsOptionsConfig = {};
  for (const flag of VALUE_FLAGS) options[flag] = { type: "string" };
  for (const flag of BOOLEAN_FLAGS) options[flag] = { type: "boolean" };
  for (const [flag, short] of Object.entries(SHORT_FLAGS)) {
    options[flag] = { type: "boolean", short };
  }
  return options;
}

/** Node's own test for a value that is really the next option (`--cwd --json`). */
export function looksLikeOption(value: string): boolean {
  return value.length > 1 && value.startsWith(DASH);
}

/**
 * The command word and the flags any command knows, read without refusing
 * anything: enough to pick the command, its flag table and the output mode.
 * The command's own strict parse comes after.
 */
export function scanArgv(argv: readonly string[]): ParsedArgv {
  const args = normalizeSwitches(argv, BOOLEAN_FLAGS);
  const { values, positionals, tokens } = parseArgs({
    args,
    options: scanOptions(),
    strict: false,
    allowPositionals: true,
    tokens: true,
  });
  const flags: Record<string, string | boolean> = {};
  for (const [flag, value] of Object.entries(values)) {
    if (typeof value === "string" || typeof value === "boolean") {
      flags[flag] = value;
    }
  }
  // A value flag left without its value swallows the next option in a loose
  // parse; the strict check refuses it, but the switch still counts here.
  for (const token of tokens) {
    if (token.kind !== "option" || token.inlineValue !== false) continue;
    const swallowed = token.value ?? "";
    const name = swallowed.replace(/^--/, "");
    const isSwitch = BOOLEAN_FLAGS.some((flag) => flag === name);
    if (looksLikeOption(swallowed) && isSwitch) flags[name] = true;
  }
  return { argv, command: positionals[0], flags };
}

export function flagBool(
  flags: Record<string, string | boolean>,
  key: BooleanFlag,
): boolean {
  const value = flags[key];
  return value === true || value === SWITCH_ON;
}
