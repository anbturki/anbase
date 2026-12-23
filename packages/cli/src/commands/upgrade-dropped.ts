import type {
  DroppedDeleteError,
  DroppedFile,
  DroppedStatus,
  UpgradePlan,
} from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { colors } from "../colors";
import { CLI_COMMAND } from "../contract/commands";
import {
  cliLine,
  ERROR_LABEL,
  flagSpelling,
  WARN_LABEL,
} from "../contract/spelling";

const DROPPED_STATUS_COLOR: Record<DroppedStatus, (text: string) => string> = {
  delete: colors.magenta,
  edited: colors.yellow,
  missing: colors.dim,
  kept: colors.cyan,
  renamed: colors.dim,
};

const DROPPED_NOTE: Record<DroppedStatus, string> = {
  delete: "unedited, so --apply deletes them",
  edited:
    "changed since anbase wrote them, or no stored copy to compare with, so they stay; delete each by hand once unused, or pass --keep <path> to make it yours",
  missing: "already deleted, so --apply stops tracking them",
  kept: "--keep names them, so --apply leaves them on disk as your own files and stops tracking them",
  renamed:
    "the same file as a path the render writes under another spelling, so --apply only stops tracking the old one",
};

export function printDropped(plan: UpgradePlan, width: number): void {
  const { dropped, droppedOutsideFilter } = plan;
  if (dropped.length) {
    console.log("");
    console.log(
      colors.dim(`Owned files no longer generated (${dropped.length}):`),
    );
    for (const file of dropped) console.log(droppedLine(file, width));
    const statuses = new Set(dropped.map((file) => file.status));
    for (const status of statuses) {
      console.log(colors.dim(`  ${status}: ${DROPPED_NOTE[status]}.`));
    }
  }
  if (droppedOutsideFilter.length) {
    const paths = droppedOutsideFilter.map((file) => file.path).join(", ");
    console.log(
      colors.dim(
        `Outside the module filter, ${droppedOutsideFilter.length} owned file(s) are no longer generated and were left alone: ${paths}. A full ${cliLine(CLI_COMMAND.upgrade)} lists and settles them.`,
      ),
    );
  }
  for (const path of plan.keepNoops) {
    console.log(
      colors.dim(`--keep ${path}: nothing to do, anbase does not delete it.`),
    );
  }
}

const SEMVER = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

/**
 * A CLI older than the one that last wrote the manifest renders older
 * templates. Only a warning: pinning an older CLI back after a bad release
 * is legitimate, and each module already refuses to delete what a newer
 * version of itself wrote.
 */
export function warnOlderCli(running: string, recorded?: string): void {
  if (recorded === undefined) return;
  if (!SEMVER.test(running) || !SEMVER.test(recorded)) return;
  if (Bun.semver.order(running, recorded) >= 0) return;
  console.log(
    colors.yellow(WARN_LABEL),
    `This project was last upgraded by anbase ${recorded}; this is ${running}, which renders older templates. Files a newer template added are left in place, not deleted.`,
  );
}

function droppedLine(file: DroppedFile, width: number): string {
  const label = DROPPED_STATUS_COLOR[file.status](file.status.padEnd(width));
  return `  ${label}  ${file.path} ${colors.dim(`(${file.module})`)}`;
}

export function printDroppedFailure(err: DroppedDeleteError): void {
  console.error(colors.red(ERROR_LABEL), err.message);
  console.error(
    `       Every other file is written and the manifest still tracks these; fix the cause (a permission, a lock), then re-run \`${cliLine(CLI_COMMAND.upgrade, flagSpelling(BOOLEAN_FLAG.apply))}\`.`,
  );
}
