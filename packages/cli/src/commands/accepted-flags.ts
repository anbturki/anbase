import { BOOLEAN_FLAG, type BooleanFlag, SHORT_FLAGS } from "../argv";
import { PIN_FLAGS } from "../bumps";
import {
  CLI_COMMAND,
  type CliCommand,
  META_COMMAND,
  resolveCommand,
} from "../contract/commands";
import { EJECT_FLAG } from "../eject/flags";
import { VALUE_FLAG, type ValueFlag } from "./flags";

/** node:util parseArgs option kinds. */
export const FLAG_KINDS = ["boolean", "string"] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];
export const FLAG_KIND = {
  boolean: "boolean",
  string: "string",
} as const satisfies Record<FlagKind, FlagKind>;

export interface SwitchSpec {
  readonly type: typeof FLAG_KIND.boolean;
  readonly short?: string;
}

export interface ValueSpec {
  readonly type: typeof FLAG_KIND.string;
  readonly multiple?: true;
}

/**
 * One command's flags in parseArgs' option shape. A switch can only be a
 * `BOOLEAN_FLAGS` name and a value flag a `VALUE_FLAGS` name, so a flag's
 * kind is the same on every command.
 */
export type FlagTable = { readonly [F in BooleanFlag]?: SwitchSpec } & {
  readonly [F in ValueFlag]?: ValueSpec;
};

const SWITCH = { type: FLAG_KIND.boolean } as const;
const VALUE = { type: FLAG_KIND.string } as const;
const REPEATED = { type: FLAG_KIND.string, multiple: true } as const;
const YES = { type: FLAG_KIND.boolean, short: SHORT_FLAGS.yes } as const;

/** Flags every command accepts. They decide how the CLI runs, so no command reads them. */
export const GLOBAL_FLAG_TABLE = {
  [BOOLEAN_FLAG.json]: SWITCH,
  [BOOLEAN_FLAG.noInput]: SWITCH,
  [BOOLEAN_FLAG.color]: SWITCH,
  [BOOLEAN_FLAG.noColor]: SWITCH,
  [BOOLEAN_FLAG.help]: { type: FLAG_KIND.boolean, short: SHORT_FLAGS.help },
  [BOOLEAN_FLAG.version]: {
    type: FLAG_KIND.boolean,
    short: SHORT_FLAGS.version,
  },
} as const satisfies FlagTable;
export type GlobalFlagTable = typeof GLOBAL_FLAG_TABLE;
export type GlobalFlagName = keyof GlobalFlagTable;

/** Commands with a flag table: every CLI command, and the `help` word. */
export type FlagCommand = CliCommand | typeof META_COMMAND.help;

/**
 * Each command's flags, in the order its usage line and the refusal list
 * them. A command reads exactly these: the parser refuses any other, and
 * `src/index.ts` destructures each table's values whole.
 */
export const COMMAND_FLAGS = {
  [CLI_COMMAND.init]: {
    [VALUE_FLAG.preset]: VALUE,
    [VALUE_FLAG.scope]: VALUE,
    [VALUE_FLAG.answer]: REPEATED,
    [VALUE_FLAG.dependency]: REPEATED,
    [BOOLEAN_FLAG.yes]: YES,
    [BOOLEAN_FLAG.force]: SWITCH,
    [BOOLEAN_FLAG.dryRun]: SWITCH,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.setup]: {
    [VALUE_FLAG.set]: REPEATED,
    [BOOLEAN_FLAG.skipChecks]: SWITCH,
    [BOOLEAN_FLAG.yes]: YES,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.add]: {
    [VALUE_FLAG.answer]: REPEATED,
    [BOOLEAN_FLAG.yes]: YES,
    [BOOLEAN_FLAG.force]: SWITCH,
    [BOOLEAN_FLAG.dryRun]: SWITCH,
    [BOOLEAN_FLAG.noBump]: SWITCH,
    [PIN_FLAGS.pin]: REPEATED,
    [PIN_FLAGS.unpin]: REPEATED,
    [VALUE_FLAG.dependency]: REPEATED,
    [VALUE_FLAG.detail]: VALUE,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.remove]: {
    [BOOLEAN_FLAG.yes]: YES,
    [BOOLEAN_FLAG.dryRun]: SWITCH,
    [VALUE_FLAG.seeded]: VALUE,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.upgrade]: {
    [BOOLEAN_FLAG.apply]: SWITCH,
    [VALUE_FLAG.adopt]: REPEATED,
    [VALUE_FLAG.keep]: REPEATED,
    [VALUE_FLAG.take]: REPEATED,
    [VALUE_FLAG.answer]: REPEATED,
    [VALUE_FLAG.scope]: VALUE,
    [BOOLEAN_FLAG.assumeDefaults]: SWITCH,
    [BOOLEAN_FLAG.noWiring]: SWITCH,
    [BOOLEAN_FLAG.noBump]: SWITCH,
    [PIN_FLAGS.pin]: REPEATED,
    [PIN_FLAGS.unpin]: REPEATED,
    [VALUE_FLAG.detail]: VALUE,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.ownership]: {
    [BOOLEAN_FLAG.apply]: SWITCH,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.component]: {
    [BOOLEAN_FLAG.force]: SWITCH,
    [BOOLEAN_FLAG.dryRun]: SWITCH,
    [VALUE_FLAG.cwd]: VALUE,
    [VALUE_FLAG.targetDir]: VALUE,
    [BOOLEAN_FLAG.noManifest]: SWITCH,
    [BOOLEAN_FLAG.skipFormat]: SWITCH,
    [BOOLEAN_FLAG.noInstall]: SWITCH,
    [VALUE_FLAG.dependency]: REPEATED,
    [VALUE_FLAG.namespace]: VALUE,
    [VALUE_FLAG.name]: VALUE,
    [VALUE_FLAG.homepage]: VALUE,
    [VALUE_FLAG.url]: VALUE,
    [VALUE_FLAG.out]: VALUE,
  },
  [CLI_COMMAND.generate]: {
    [VALUE_FLAG.description]: VALUE,
    [VALUE_FLAG.answer]: REPEATED,
    [BOOLEAN_FLAG.dryRun]: SWITCH,
    [VALUE_FLAG.detail]: VALUE,
    [BOOLEAN_FLAG.yes]: YES,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.eject]: {
    [EJECT_FLAG.source]: VALUE,
    [EJECT_FLAG.repo]: VALUE,
    [EJECT_FLAG.dir]: VALUE,
    [EJECT_FLAG.exports]: VALUE,
    [EJECT_FLAG.link]: VALUE,
    [EJECT_FLAG.manager]: VALUE,
    [BOOLEAN_FLAG.noPin]: SWITCH,
    [BOOLEAN_FLAG.noInstall]: SWITCH,
    [BOOLEAN_FLAG.dryRun]: SWITCH,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.upstream]: {
    [EJECT_FLAG.delivery]: VALUE,
    [EJECT_FLAG.upstreamRepo]: VALUE,
    [EJECT_FLAG.pushRepo]: VALUE,
    [EJECT_FLAG.baseBranch]: VALUE,
    [EJECT_FLAG.branch]: VALUE,
    [EJECT_FLAG.title]: VALUE,
    [EJECT_FLAG.body]: VALUE,
    [EJECT_FLAG.patchDir]: VALUE,
    [EJECT_FLAG.patchFile]: VALUE,
    [EJECT_FLAG.githubHost]: VALUE,
    [VALUE_FLAG.detail]: VALUE,
    [BOOLEAN_FLAG.dryRun]: SWITCH,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.reattach]: {
    [EJECT_FLAG.to]: VALUE,
    [EJECT_FLAG.range]: VALUE,
    [BOOLEAN_FLAG.force]: SWITCH,
    [VALUE_FLAG.detail]: VALUE,
    [BOOLEAN_FLAG.dryRun]: SWITCH,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.list]: {
    [VALUE_FLAG.fields]: VALUE,
    [VALUE_FLAG.limit]: VALUE,
    [VALUE_FLAG.cursor]: VALUE,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.doctor]: {
    [EJECT_FLAG.failBehind]: VALUE,
    [VALUE_FLAG.fields]: VALUE,
    [VALUE_FLAG.cwd]: VALUE,
  },
  [CLI_COMMAND.mcp]: {
    [VALUE_FLAG.cwd]: VALUE,
    [BOOLEAN_FLAG.readOnly]: SWITCH,
  },
  [META_COMMAND.help]: {},
} as const satisfies Record<FlagCommand, FlagTable>;

/** The command a command word runs; no word runs `init`. */
export function flagCommandOf(
  word: string | undefined,
): FlagCommand | undefined {
  if (word === META_COMMAND.help) return META_COMMAND.help;
  return resolveCommand(word);
}

/** The command's own flag names, in table order; the global ones are not listed. */
export function acceptedFlags(command: FlagCommand): string[] {
  return Object.keys(COMMAND_FLAGS[command]);
}

/** The command's flags with the global ones, as parseArgs options. */
export function parserOptions(command: FlagCommand): FlagTable {
  return { ...COMMAND_FLAGS[command], ...GLOBAL_FLAG_TABLE };
}
