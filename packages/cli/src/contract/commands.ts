import { OWNERSHIP_MODE } from "@anbase/scaffold";

export const CLI_COMMAND = {
  init: "init",
  setup: "setup",
  add: "add",
  remove: "remove",
  upgrade: "upgrade",
  ownership: "ownership",
  component: "component",
  generate: "generate",
  eject: "eject",
  upstream: "upstream",
  reattach: "reattach",
  list: "list",
  doctor: "doctor",
  mcp: "mcp",
} as const;
export type CliCommand = (typeof CLI_COMMAND)[keyof typeof CLI_COMMAND];
export const CLI_COMMANDS: readonly CliCommand[] = Object.values(CLI_COMMAND);

export const COMPONENT_ACTION = { add: "add", registry: "registry" } as const;
export type ComponentAction =
  (typeof COMPONENT_ACTION)[keyof typeof COMPONENT_ACTION];

/** The modes `anbase ownership` converts to: back to managed would need the stored bases it deleted. */
export const OWNERSHIP_TARGETS = [OWNERSHIP_MODE.createOnce] as const;
export type OwnershipTarget = (typeof OWNERSHIP_TARGETS)[number];

/** What `anbase generate` can generate. */
export const GENERATE_TARGET = {
  package: "package",
  resource: "resource",
} as const;
export type GenerateTarget =
  (typeof GENERATE_TARGET)[keyof typeof GENERATE_TARGET];

/** What `--help` and `--version` report as the envelope's command. */
export const META_COMMAND = { help: "help", version: "version" } as const;
export type MetaCommand = (typeof META_COMMAND)[keyof typeof META_COMMAND];

/** The command an envelope names; absent when the command line names none anbase knows. */
export type EnvelopeCommand = CliCommand | MetaCommand;

/** No command word runs `init`, as it always has. */
export function resolveCommand(
  word: string | undefined,
): CliCommand | undefined {
  if (word === undefined) return CLI_COMMAND.init;
  return CLI_COMMANDS.find((command) => command === word);
}
