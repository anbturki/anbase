import { parseArgs } from "node:util";
import {
  BOOLEAN_FLAGS,
  looksLikeOption,
  normalizeSwitches,
  type ParsedArgv,
} from "../argv";
import {
  acceptedFlags,
  FLAG_KIND,
  type FlagCommand,
  type FlagTable,
  GLOBAL_FLAG_TABLE,
  parserOptions,
  type SwitchSpec,
  type ValueSpec,
} from "../commands/accepted-flags";
import {
  flagParseError,
  missingFlagValueError,
  switchValueError,
  unknownFlagError,
} from "../contract/flag-errors";
import { closestMatch } from "./suggest";

const LONG_PREFIX = "--";
const VALUE_SEPARATOR = "=";

interface FlagProblems {
  missing: string[];
  unknown: string[];
  valued: string[];
}

interface OptionToken {
  name: string;
  rawName: string;
  index: number;
  value?: string;
  inlineValue?: boolean;
}

function specOf(table: FlagTable, name: string) {
  if (!Object.hasOwn(table, name)) return undefined;
  return Object.entries(table).find(([flag]) => flag === name)?.[1];
}

function withoutValue(typed: string): string {
  const separator = typed.indexOf(VALUE_SEPARATOR);
  return separator === -1 ? typed : typed.slice(0, separator);
}

function lacksValue(token: OptionToken): boolean {
  if (token.value === undefined || token.value === "") return true;
  return !token.inlineValue && looksLikeOption(token.value);
}

/**
 * A one-dash token is a known short alone (`-y`), or refused whole and
 * quoted as typed: node splits `-cwd` into `-c -w -d`.
 */
function typedUnknown(
  argv: readonly string[],
  table: FlagTable,
  token: OptionToken,
): string | undefined {
  const typed = argv[token.index] ?? token.rawName;
  const oneDash = !token.rawName.startsWith(LONG_PREFIX);
  if (oneDash && typed !== token.rawName) return withoutValue(typed);
  if (specOf(table, token.name) === undefined) return token.rawName;
  return undefined;
}

function problemsOf(argv: readonly string[], table: FlagTable): FlagProblems {
  const { tokens } = parseArgs({
    args: normalizeSwitches(argv, BOOLEAN_FLAGS),
    options: table,
    strict: false,
    allowPositionals: true,
    tokens: true,
  });
  const missing = new Set<string>();
  const unknown = new Set<string>();
  const valued = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option") continue;
    const refused = typedUnknown(argv, table, token);
    if (refused !== undefined) {
      unknown.add(refused);
      continue;
    }
    const spec = specOf(table, token.name);
    if (spec?.type === FLAG_KIND.string && lacksValue(token)) {
      missing.add(token.name);
    }
    if (spec?.type === FLAG_KIND.boolean && token.inlineValue) {
      valued.add(`${token.rawName}${VALUE_SEPARATOR}${token.value}`);
    }
  }
  return { missing: [...missing], unknown: [...unknown], valued: [...valued] };
}

function suggestionFor(
  typed: string,
  command: FlagCommand,
): string | undefined {
  const word = typed.replace(/^-+/, "");
  const candidates = [
    ...acceptedFlags(command),
    ...Object.keys(GLOBAL_FLAG_TABLE),
  ];
  const match = closestMatch(word, candidates);
  return match === undefined ? undefined : `${LONG_PREFIX}${match}`;
}

/**
 * Refuses the command line unless every flag is one the command accepts,
 * with a value exactly when it takes one. `usage` is the text human output
 * prints after a missing value, as it always has.
 */
export function checkCommandFlags(
  line: ParsedArgv,
  command: FlagCommand,
  usage: string,
): void {
  const problems = problemsOf(line.argv, parserOptions(command));
  if (problems.missing.length) {
    throw missingFlagValueError(problems.missing, usage);
  }
  const [firstUnknown] = problems.unknown;
  if (firstUnknown !== undefined) {
    throw unknownFlagError({
      command,
      typed: problems.unknown,
      accepted: acceptedFlags(command),
      suggestion: suggestionFor(firstUnknown, command),
    });
  }
  if (problems.valued.length) throw switchValueError(command, problems.valued);
}

type FlagValue<S> = S extends SwitchSpec
  ? boolean
  : S extends { multiple: true }
    ? string[]
    : string;

/** A command's flag values, typed from its table; a flag not given is absent. */
export type FlagValues<T extends FlagTable> = {
  -readonly [F in keyof T]?: FlagValue<T[F]>;
};

export interface CommandFlags<T extends FlagTable> {
  values: FlagValues<T>;
  positional: string[];
}

function valueFits(spec: SwitchSpec | ValueSpec, value: unknown): boolean {
  if (value === undefined) return true;
  if (spec.type === FLAG_KIND.boolean) return typeof value === "boolean";
  if (spec.multiple) {
    return (
      Array.isArray(value) && value.every((item) => typeof item === "string")
    );
  }
  return typeof value === "string";
}

function isFlagValues<T extends FlagTable>(
  table: T,
  values: Record<string, unknown>,
): values is FlagValues<T> {
  return Object.entries(values).every(([flag, value]) => {
    const spec = specOf(table, flag);
    return spec !== undefined && valueFits(spec, value);
  });
}

function hasCode(err: unknown): err is Error & { code: string } {
  return err instanceof Error && "code" in err && typeof err.code === "string";
}

const PARSE_ERROR_PREFIX = "ERR_PARSE_ARGS_";

function strictParse(line: ParsedArgv, table: FlagTable, command: FlagCommand) {
  try {
    return parseArgs({
      args: normalizeSwitches(line.argv, BOOLEAN_FLAGS),
      options: { ...table, ...GLOBAL_FLAG_TABLE },
      strict: true,
      allowPositionals: true,
      allowNegative: false,
    });
  } catch (err) {
    if (hasCode(err) && err.code.startsWith(PARSE_ERROR_PREFIX)) {
      throw flagParseError(command, err.message);
    }
    throw err;
  }
}

/**
 * The command's flag values and positionals (after the command word), read
 * strictly against its table. Run `checkCommandFlags` first: it names the
 * flag at fault, which node's own errors do not.
 */
export function readCommandFlags<T extends FlagTable>(
  line: ParsedArgv,
  command: FlagCommand,
  table: T,
): CommandFlags<T> {
  const parsed = strictParse(line, table, command);
  const values = Object.fromEntries(
    Object.entries(parsed.values).filter(([flag]) =>
      Object.hasOwn(table, flag),
    ),
  );
  if (!isFlagValues(table, values)) {
    throw flagParseError(command, "a flag has a value of the wrong kind.");
  }
  const named = line.command !== undefined;
  const positional = named ? parsed.positionals.slice(1) : parsed.positionals;
  return { values, positional };
}
