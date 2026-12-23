import { initOutcome } from "../commands/init";
import { CLI_COMMAND } from "../contract/commands";
import { unknownPresetError } from "../contract/usage-errors";
import { PRESETS, type PresetId } from "../presets";
import { type CommandHandler, cwdOf, readFlags } from "./types";

function isPresetId(value: string): value is PresetId {
  return value in PRESETS;
}

function presetOf(preset: string | undefined): PresetId | undefined {
  if (preset === undefined || preset === "") return undefined;
  if (!isPresetId(preset)) throw unknownPresetError(preset);
  return preset;
}

export const initHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.init);
  const {
    preset,
    scope,
    answer,
    dependency,
    yes,
    force,
    "dry-run": dryRun,
    cwd,
    ...unread
  } = values;
  unread satisfies Record<string, never>;
  return await initOutcome(
    {
      appName: positional[0],
      preset: presetOf(preset),
      scope,
      yes: yes === true,
      force: force === true,
      dryRun: dryRun === true,
      cwd: cwdOf(cwd),
      answers: answer ?? [],
      dependencies: dependency ?? [],
    },
    io,
  );
};
