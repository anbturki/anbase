import type { Module } from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { colors } from "../colors";
import { VALUE_FLAG } from "../commands/flags";
import type { CliNextStep } from "../contract/cli-error";
import { CLI_COMMAND } from "../contract/commands";
import { nextStepIn } from "../contract/next-step";
import { YES_FLAG } from "../contract/prompt-mode";
import { cliLine, flagSpelling } from "../contract/spelling";
import type { Preset, PresetId } from "../presets";
import type { DryRunData } from "./dry-run";
import type { WarningData } from "./plan-parts";

/** What `init` scaffolds: the project, where it goes, and the modules it applies. */
export type InitProjectData = {
  app: string;
  scope: string;
  preset: PresetId;
  /** Absolute path of the project directory. */
  target: string;
  modules: readonly string[];
  /** What the modules warned about, also on a failure partway. */
  warnings?: readonly WarningData[];
};

/** `init --dry-run`: the project and every file, install and command the run would make. */
export type InitDryRunData = InitProjectData & DryRunData & { dryRun: true };

/** `init`, applied: the project, and the commands to run next. */
export type InitAppliedData = InitProjectData & {
  next: readonly CliNextStep[];
};

/** A refusal before the preset is known carries what was read so far. */
export type InitRefusedData = Pick<
  InitProjectData,
  "app" | "scope" | "target"
> &
  Partial<InitProjectData>;

export type InitData = InitDryRunData | InitAppliedData | InitRefusedData;

/** The positional init names its project by, as usage lines spell it. */
export const APP_NAME_ARGUMENT = "<app-name>";

const PRESET_PLACEHOLDER = "<id>";

/**
 * `anbase init <app-name> --preset <id> --yes`: init with nothing left to ask.
 * Fill in only an app name or preset that passed validation, never raw argv.
 */
export function unattendedInitLine(
  appName: string = APP_NAME_ARGUMENT,
  presetId: string = PRESET_PLACEHOLDER,
): string {
  return cliLine(
    CLI_COMMAND.init,
    appName,
    flagSpelling(VALUE_FLAG.preset),
    presetId,
    YES_FLAG,
  );
}

/** What to run in the new project, in order; the one list both outputs read. */
const INIT_NEXT_COMMANDS = [
  { command: "bun install", when: "to install dependencies" },
  { command: "bun run check", when: "to lint and format the project" },
] as const;

/** The steps after a scaffold: fixed commands, each run in the project directory, so nothing needs a shell `cd`. */
export function initNextSteps(target: string): CliNextStep[] {
  return INIT_NEXT_COMMANDS.map((step) => ({ ...step, cwd: target }));
}

const HUMAN_STEP_INDENT = "  ";

const README_POINTER = "README.md has the steps to start it.";

/** The same steps as a person reads them after `Done.`: into the project, then each command. */
export function formatInitNextSteps(app: string): string {
  const lines = [
    `cd ${app}`,
    ...INIT_NEXT_COMMANDS.map((step) => step.command),
  ];
  const commands = lines.map((line) => `${HUMAN_STEP_INDENT}${line}`);
  return [...commands, README_POINTER].join("\n");
}

/** Resumes a failed init from where it ran; the app name is validated before any step is built. */
export function initResumeStep(app: string, cwd: string): CliNextStep {
  return nextStepIn(cwd, {
    command: cliLine(CLI_COMMAND.init, app, flagSpelling(BOOLEAN_FLAG.force)),
    when: "after fixing the cause, to resume from the failed module",
  });
}

export interface InitSummaryInput {
  appName: string;
  scope: string;
  preset: Preset;
  modules: readonly Module[];
  targetDir: string;
}

/** The box init shows before it asks to proceed. */
export function formatInitSummary(input: InitSummaryInput): string {
  const { appName, scope, preset, modules, targetDir } = input;
  const presetLine = preset.estDuration
    ? `${colors.cyan(preset.id)} ${colors.dim(`(${preset.estDuration})`)}`
    : colors.cyan(preset.id);

  // Pad module ids to a consistent width so taglines line up. Capped at 18
  // cols so narrow terminals don't blow up; longer ids overflow gracefully.
  const idWidth = Math.min(18, Math.max(...modules.map((m) => m.id.length)));
  // Module.description is a full sentence (used in `anbase list`). For the
  // pre-apply summary we want a one-liner; truncate at the first ". " and
  // cap the result so it fits within typical terminal widths even after
  // clack's box decoration eats ~6 chars per side.
  const moduleLines = modules.map((m) => {
    const tagline = shortTagline(m.description);
    return `  ${colors.cyan(m.id.padEnd(idWidth))}  ${colors.dim(tagline)}`;
  });

  return [
    `App:     ${colors.cyan(appName)}`,
    `Scope:   ${colors.cyan(scope)}`,
    `Preset:  ${presetLine}`,
    `Target:  ${colors.dim(targetDir)}`,
    "",
    `Modules (${modules.length}):`,
    ...moduleLines,
  ].join("\n");
}

const TAGLINE_MAX = 50;

function shortTagline(description: string): string {
  // Take the first sentence (the rest is usually scope/footnote detail).
  const firstStop = description.indexOf(". ");
  const head = firstStop === -1 ? description : description.slice(0, firstStop);
  if (head.length <= TAGLINE_MAX) return head;
  // Cut on the last word boundary before the limit so we don't end mid-word.
  const sliced = head.slice(0, TAGLINE_MAX);
  const lastSpace = sliced.lastIndexOf(" ");
  return `${(lastSpace > 20 ? sliced.slice(0, lastSpace) : sliced).trimEnd()}...`;
}
