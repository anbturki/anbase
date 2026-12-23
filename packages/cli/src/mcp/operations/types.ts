import type { ToolBehaviour } from "@anbase/mcp";
import type { z } from "zod";
import type { EnvelopeDocument } from "../execute";

/** How a tool presents itself to the model. */
export interface ToolText {
  name: string;
  title: string;
  description: string;
}

/** Which argument names the directory a command runs in, checked against the roots and passed as `--cwd`. */
export const DIRECTORY_ARGS = {
  /** The project the command acts on; the default project when omitted. */
  project: "projectDir",
  /** Where `init` creates the new project; the default project directory when omitted. */
  parent: "parentDir",
  /** Passed only when given (list reads registered modules from it). */
  optionalProject: "projectDir",
} as const;
export type DirectoryKind = keyof typeof DIRECTORY_ARGS;
export const DIRECTORY_KIND = {
  project: "project",
  parent: "parent",
  optionalProject: "optionalProject",
} as const satisfies Record<DirectoryKind, DirectoryKind>;

/** The tool that previews a command (it changes nothing). */
export interface ReadTool extends ToolText {
  /** Switches that make the command a preview (`--dry-run`), if it needs one. */
  flags: readonly string[];
  /** The preview reads a registry or a git remote. Default: false. */
  openWorld?: boolean;
}

/** The tool that runs the command for real. */
export interface WriteTool extends ToolText {
  flags: readonly string[];
  behaviour: ToolBehaviour;
  /** When true, the call needs a `confirm` token from a preview of the same arguments. */
  needsConfirmation: (args: Readonly<Record<string, unknown>>) => boolean;
}

/**
 * A command line before the server adds its own switches: the words that
 * pick the command, its flags, and its positionals, which always follow `--`
 * so no argument can pass for a flag.
 */
export interface CommandLine {
  command: readonly string[];
  flags: readonly string[];
  positionals?: readonly string[];
}

/** Where an operation comes from: anbase itself, or a module's `mcpOperations`, which the server holds to stricter rules. */
export const OPERATION_ORIGINS = ["builtIn", "module"] as const;
export type OperationOrigin = (typeof OPERATION_ORIGINS)[number];
export const OPERATION_ORIGIN = {
  builtIn: "builtIn",
  module: "module",
} as const satisfies Record<OperationOrigin, OperationOrigin>;

/** One CLI command exposed as a preview tool, and optionally as a tool that applies it. */
export interface CommandOperation<Input extends z.ZodObject = z.ZodObject> {
  input: Input;
  directory: DirectoryKind;
  /** The command line for these arguments, without `--cwd`, the preview or apply switch, or `--json`. */
  argv: (args: z.infer<Input>) => CommandLine;
  /** Arguments that name paths the command writes under; each must stay inside the project. */
  projectPaths?: (args: z.infer<Input>) => readonly (string | undefined)[];
  /** Arguments that name paths the command reads (a local clone); each must stay inside the server's roots. */
  rootPaths?: (args: z.infer<Input>) => readonly (string | undefined)[];
  /**
   * The plan to show instead of running the preview command, when the
   * command cannot preview without running code it should not (an
   * unregistered third-party module). `undefined` runs the preview.
   */
  preview?: (
    args: z.infer<Input>,
    cwd: string,
  ) => Promise<EnvelopeDocument | undefined>;
  read: ReadTool;
  write?: WriteTool;
}

type ArgsOf = Readonly<Record<string, unknown>>;
type PathsOf = (args: ArgsOf) => readonly (string | undefined)[];

/** An operation whose arguments are read back through its own schema, so operations of every shape fit one list. */
export interface AnyOperation
  extends Omit<
    CommandOperation,
    "argv" | "projectPaths" | "rootPaths" | "preview"
  > {
  argv: (args: ArgsOf) => CommandLine;
  projectPaths: PathsOf;
  rootPaths: PathsOf;
  preview: (args: ArgsOf, cwd: string) => Promise<EnvelopeDocument | undefined>;
  origin: OperationOrigin;
}

const NO_PATHS = (): readonly (string | undefined)[] => [];

/** Declares an operation with its argument type checked against its schema. */
export function operation<Input extends z.ZodObject>(
  definition: CommandOperation<Input>,
): AnyOperation {
  const { input, projectPaths, rootPaths, preview } = definition;
  const parsed = (args: ArgsOf) => input.parse(args);
  return {
    input,
    directory: definition.directory,
    read: definition.read,
    write: definition.write,
    origin: OPERATION_ORIGIN.builtIn,
    argv: (args) => definition.argv(parsed(args)),
    projectPaths: (args) => (projectPaths ?? NO_PATHS)(parsed(args)),
    rootPaths: (args) => (rootPaths ?? NO_PATHS)(parsed(args)),
    preview: async (args, cwd) => preview?.(parsed(args), cwd),
  };
}
