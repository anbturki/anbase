import {
  DRY_RUN_CHANGES,
  type DryRun,
  type DryRunChange,
  type Module,
  prompts,
} from "@anbase/scaffold";
import { answerText } from "../answers";
import { installLine } from "../bumps";
import { colors } from "../colors";
import { countEach, type WarningData, warningData } from "./plan-parts";

/** How a change is coloured wherever a dry run lists one. */
export const DRY_RUN_CHANGE_STYLE: Readonly<
  Record<DryRunChange, (text: string) => string>
> = {
  create: colors.green,
  update: colors.cyan,
  delete: colors.yellow,
};
const DRY_RUN_WIDTH = Math.max(...DRY_RUN_CHANGES.map((c) => c.length));
const SEEDED_NOTE = "seeded: your code goes here";

export const DRY_RUN_TITLE = "Dry run";
export const DRY_RUN_OUTRO =
  "Dry run: nothing written. Re-run without --dry-run to apply.";

export type DryRunFileData = {
  path: string;
  change: DryRunChange;
  seeded?: boolean;
};

export type DryRunInstallData = {
  workspace: string;
  dev?: boolean;
  specs: readonly string[];
};

export type DryRunCommandData = {
  workspace: string;
  cmd: string;
  args: readonly string[];
};

export type DryRunCounts = Record<DryRunChange, number> & {
  files: number;
  installs: number;
  commands: number;
};

/** A dry run as --json returns it: paths and changes, never file bodies. */
export type DryRunData = {
  files: DryRunFileData[];
  installs: DryRunInstallData[];
  commands: DryRunCommandData[];
  counts: DryRunCounts;
  /** What the modules would warn about. */
  warnings: readonly WarningData[];
};

export function dryRunData(preview: DryRun): DryRunData {
  return {
    files: preview.files.map((file) => ({
      path: file.path,
      change: file.change,
      seeded: file.seeded,
    })),
    installs: preview.installs.map((install) => ({
      workspace: install.workspace,
      dev: install.dev,
      specs: install.specs,
    })),
    commands: preview.commands.map((command) => ({
      workspace: command.workspace,
      cmd: command.cmd,
      args: command.args,
    })),
    counts: {
      ...countEach(
        DRY_RUN_CHANGES,
        preview.files.map((file) => file.change),
      ),
      files: preview.files.length,
      installs: preview.installs.length,
      commands: preview.commands.length,
    },
    warnings: warningData(preview.warnings),
  };
}

function fileLine(file: DryRun["files"][number]): string {
  const label = DRY_RUN_CHANGE_STYLE[file.change](
    file.change.padEnd(DRY_RUN_WIDTH),
  );
  const seeded = file.seeded ? `, ${SEEDED_NOTE}` : "";
  const owners = colors.dim(`(${file.modules.join(", ")}${seeded})`);
  return `  ${label}  ${file.path} ${owners}`;
}

function answerLines(preview: DryRun, applied: readonly Module[]): string[] {
  const lines: string[] = [];
  for (const module of applied) {
    const recorded = preview.manifest.modules[module.id]?.answers ?? {};
    const entries = Object.entries(recorded);
    if (!entries.length) lines.push(`  ${module.id}: ${colors.dim("(none)")}`);
    for (const [key, value] of entries) {
      lines.push(`  ${module.id}.${key}=${answerText(value)}`);
    }
  }
  return lines;
}

/**
 * The note `add --dry-run` and `init --dry-run` print: files, installs,
 * commands and the answers the run records, after an optional leading line.
 */
export function formatDryRun(
  preview: DryRun,
  applied: readonly Module[],
  leading?: string,
): string {
  const lines = leading === undefined ? [] : [leading, ""];
  lines.push(
    `Files (${preview.files.length}):`,
    ...preview.files.map(fileLine),
  );
  if (preview.installs.length) {
    lines.push("", `Installs (${preview.installs.length}):`);
    lines.push(...preview.installs.map(installLine));
  }
  if (preview.commands.length) {
    lines.push("", `Commands (${preview.commands.length}):`);
    for (const command of preview.commands) {
      lines.push(
        `  ${command.workspace}: ${[command.cmd, ...command.args].join(" ")}`,
      );
    }
  }
  lines.push("", "Answers recorded:", ...answerLines(preview, applied));
  return lines.join("\n");
}

/** The dry run's note and closing line, as `add` and `init` print them. */
export function printDryRun(
  preview: DryRun,
  applied: readonly Module[],
  leading?: string,
): void {
  prompts.note(formatDryRun(preview, applied, leading), DRY_RUN_TITLE);
  prompts.outro(colors.dim(DRY_RUN_OUTRO));
}
