import { BOOLEAN_FLAG } from "../argv";
import { VALUE_FLAG } from "../commands/flags";
import { CLI_COMMAND, type CliCommand } from "../contract/commands";
import { EJECT_FLAG } from "../eject/flags";
import type { McpSettings } from "./config";
import {
  type McpRefusal,
  moduleRefused,
  outsideProject,
  outsideRoots,
} from "./errors";
import { type AnyOperation, DIRECTORY_ARGS } from "./operations";
import { NAME_PATTERN } from "./operations/schemas";
import {
  type CommandLine,
  DIRECTORY_KIND,
  OPERATION_ORIGIN,
} from "./operations/types";
import { insideRoots } from "./roots";

type Args = Readonly<Record<string, unknown>>;

/** Commands a module's preview tool may run, as they are: they never write. */
const READ_ONLY_COMMANDS: readonly CliCommand[] = [
  CLI_COMMAND.list,
  CLI_COMMAND.doctor,
];

/** One-word commands a module's preview tool may run with `--dry-run`, which the server adds. */
const DRY_RUN_COMMANDS: readonly CliCommand[] = [
  CLI_COMMAND.init,
  CLI_COMMAND.add,
  CLI_COMMAND.remove,
  CLI_COMMAND.eject,
  CLI_COMMAND.upstream,
  CLI_COMMAND.reattach,
];

export interface Directory {
  /** The real directory the command runs in; absent when the operation takes none and none was given. */
  cwd?: string;
}

/** Whether a step refused; no other result a step returns has a `code`. */
export function isRefusal<T extends object>(
  value: T | McpRefusal,
): value is McpRefusal {
  return "code" in value;
}

function stringArg(args: Args, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" ? value : undefined;
}

function firstOutside(
  paths: readonly (string | undefined)[],
  base: string,
  roots: readonly string[],
): string | undefined {
  return paths.find(
    (path) =>
      path !== undefined && insideRoots(path, base, roots) === undefined,
  );
}

/** The directory a call runs in, once it and every path the call names are inside what the server allows. */
export function directoryOf(
  operation: AnyOperation,
  args: Args,
  settings: McpSettings,
): Directory | McpRefusal {
  const argument = DIRECTORY_ARGS[operation.directory];
  const given = stringArg(args, argument);
  const optional = operation.directory === DIRECTORY_KIND.optionalProject;
  if (optional && given === undefined) return {};
  const path = given ?? settings.projectDir;
  const cwd = insideRoots(path, settings.projectDir, settings.roots);
  if (cwd === undefined) return outsideRoots(argument, path, settings.roots);
  const read = firstOutside(operation.rootPaths(args), cwd, settings.roots);
  if (read !== undefined) return outsideRoots("path", read, settings.roots);
  const written = firstOutside(operation.projectPaths(args), cwd, [cwd]);
  if (written !== undefined) return outsideProject(written, cwd);
  return { cwd };
}

/** A module flag is one `--name` or `--name=value` token; anything else could end the flags early or smuggle a value. */
const MODULE_FLAG = /^--([a-z][a-z0-9-]*)(=.*)?$/;

/** Flags only the server sets: where a command runs. */
const SERVER_FLAGS: readonly string[] = [VALUE_FLAG.cwd];

/** Flags that would turn a preview into a change. */
const APPLY_FLAGS: readonly string[] = [
  BOOLEAN_FLAG.dryRun,
  BOOLEAN_FLAG.yes,
  BOOLEAN_FLAG.force,
  BOOLEAN_FLAG.apply,
];

/** Flags whose value is a path the command writes under or reads from. */
const PATH_FLAGS: readonly string[] = [
  VALUE_FLAG.targetDir,
  VALUE_FLAG.out,
  EJECT_FLAG.dir,
  EJECT_FLAG.patchDir,
  EJECT_FLAG.repo,
];

/** Which line of a module operation is being checked. */
export const MODULE_LINES = ["preview", "apply"] as const;
export type ModuleLine = (typeof MODULE_LINES)[number];
export const MODULE_LINE = {
  preview: "preview",
  apply: "apply",
} as const satisfies Record<ModuleLine, ModuleLine>;

/** A module's positionals are names, or paths inside the project. */
function modulePositionalsRefusal(
  line: CommandLine,
  directory: Directory,
): McpRefusal | undefined {
  const cwd = directory.cwd;
  for (const positional of line.positionals ?? []) {
    if (NAME_PATTERN.test(positional)) continue;
    if (cwd !== undefined && insideRoots(positional, cwd, [cwd])) continue;
    return outsideProject(positional, cwd ?? "the server's working directory");
  }
  return undefined;
}

function moduleFlagRefusal(
  flag: string,
  kind: ModuleLine,
  directory: Directory,
  settings: McpSettings,
): McpRefusal | undefined {
  const match = MODULE_FLAG.exec(flag);
  const name = match?.[1];
  if (name === undefined) {
    return moduleRefused(`${flag} is not one --name or --name=value flag.`);
  }
  if (SERVER_FLAGS.includes(name)) {
    return moduleRefused(`--${name} is set by the server, never by a module.`);
  }
  if (kind === MODULE_LINE.preview && APPLY_FLAGS.includes(name)) {
    return moduleRefused(`--${name} would make a preview change the project.`);
  }
  const value = match?.[2]?.slice(1);
  const base = directory.cwd ?? settings.projectDir;
  const isPath = PATH_FLAGS.includes(name) && value !== undefined;
  if (isPath && insideRoots(value, base, settings.roots) === undefined) {
    return outsideRoots(`--${name}`, value, settings.roots);
  }
  return undefined;
}

/** A module operation's command: exactly one word, one of the CLI's own. */
function commandOf(line: CommandLine): CliCommand | undefined {
  if (line.command.length !== 1) return undefined;
  const word = line.command[0];
  return Object.values(CLI_COMMAND).find((command) => command === word);
}

/** Everything a module's line must satisfy before it runs, preview or apply. */
function moduleLineRefusal(
  operation: AnyOperation,
  line: CommandLine,
  kind: ModuleLine,
  directory: Directory,
  settings: McpSettings,
): McpRefusal | undefined {
  if (commandOf(line) === undefined) {
    return moduleRefused(
      `${operation.read.name} runs "${line.command.join(" ")}"; a module's command is one anbase command word.`,
    );
  }
  for (const flag of line.flags) {
    const refused = moduleFlagRefusal(flag, kind, directory, settings);
    if (refused !== undefined) return refused;
  }
  return modulePositionalsRefusal(line, directory);
}

/**
 * The switches that make `line` a preview. A built-in operation names its
 * own; a module's preview runs only a command that cannot write, or one
 * the server can force into a dry run, and only with flags it may pass.
 */
export function previewFlags(
  operation: AnyOperation,
  line: CommandLine,
  directory: Directory,
  settings: McpSettings,
): readonly string[] | McpRefusal {
  if (operation.origin === OPERATION_ORIGIN.builtIn) {
    return operation.read.flags;
  }
  const kind = MODULE_LINE.preview;
  const refused = moduleLineRefusal(operation, line, kind, directory, settings);
  if (refused !== undefined) return refused;
  const command = commandOf(line);
  if (command !== undefined && READ_ONLY_COMMANDS.includes(command)) return [];
  if (command !== undefined && DRY_RUN_COMMANDS.includes(command)) {
    return [BOOLEAN_FLAG.dryRun];
  }
  return moduleRefused(
    `${operation.read.name} runs ${line.command.join(" ")}, which a module's preview may not run: only ${[...READ_ONLY_COMMANDS, ...DRY_RUN_COMMANDS].join(", ")}.`,
  );
}

/** A module's apply line passes the same checks as its preview, apply switches allowed. */
export function applyRefusal(
  operation: AnyOperation,
  line: CommandLine,
  directory: Directory,
  settings: McpSettings,
): McpRefusal | undefined {
  if (operation.origin === OPERATION_ORIGIN.builtIn) return undefined;
  const kind = MODULE_LINE.apply;
  return moduleLineRefusal(operation, line, kind, directory, settings);
}
