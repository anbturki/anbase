import { relative } from "node:path";
import {
  DRY_RUN_CHANGE,
  DRY_RUN_CHANGES,
  INSTALL_COMMAND,
  isBunRemove,
  normalizePath,
  type RecordedCommand,
  removedPackages,
  SEEDED_REMOVAL,
  SEEDED_REMOVALS,
  type SeededPaths,
  type SeededRemoval,
  uninstallArgs,
} from "@anbase/scaffold";
import { colors } from "../colors";
import { VALUE_FLAG } from "../commands/flags";
import { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import { flagSpelling } from "../contract/spelling";
import { DRY_RUN_CHANGE_STYLE } from "./dry-run";
import { countEach, type WarningData } from "./plan-parts";
import type { TreeChange } from "./tree-snapshot";

/** What a removal does to a file: the dry-run changes, or `keep` for a seeded file it leaves in place. */
export const REMOVE_FILE_CHANGES = [...DRY_RUN_CHANGES, "keep"] as const;
export type RemoveFileChange = (typeof REMOVE_FILE_CHANGES)[number];
export const REMOVE_FILE_CHANGE = {
  ...DRY_RUN_CHANGE,
  keep: "keep",
} as const satisfies Record<RemoveFileChange, RemoveFileChange>;

export type RemoveFileData = {
  path: string;
  change: RemoveFileChange;
  /** Written once for the project's own code. */
  seeded?: boolean;
};

export type RemoveUninstallData = {
  workspace: string;
  packages: readonly string[];
};

export type RemoveCounts = Record<RemoveFileChange, number> & {
  files: number;
  uninstalls: number;
};

/** `remove`: the module, and every file it changes or keeps and every package it uninstalls. */
export type RemoveData = {
  /** Absent only when no module id was given. */
  module?: string;
  dependents?: readonly string[];
  seeded?: SeededRemoval;
  files?: RemoveFileData[];
  uninstalls?: RemoveUninstallData[];
  counts?: RemoveCounts;
  dryRun?: boolean;
  /** What the revert and its observers warned about; a dry run lists what the real run would. */
  warnings?: readonly WarningData[];
};

const SEEDED_FLAG = flagSpelling(VALUE_FLAG.seeded);

/** `--seeded keep|delete`; `undefined` when not given, so the prompt still decides. */
export function seededRemovalOf(
  raw: string | undefined,
): SeededRemoval | undefined {
  if (raw === undefined) return undefined;
  const removal = SEEDED_REMOVALS.find((choice) => choice === raw);
  if (removal !== undefined) return removal;
  throw new CliError({
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message: `${SEEDED_FLAG} takes one of ${SEEDED_REMOVALS.join(", ")}, not "${raw}".`,
    param: SEEDED_FLAG,
    missing: [{ flag: SEEDED_FLAG, choices: SEEDED_REMOVALS }],
  });
}

/** Each `bun remove` a revert ran (or a render recorded), by workspace. */
export function uninstallsOf(
  root: string,
  commands: readonly RecordedCommand[],
): RemoveUninstallData[] {
  return commands.filter(isBunRemove).map((command) => ({
    workspace: normalizePath(relative(root, command.cwd) || "."),
    packages: removedPackages(command),
  }));
}

function seededChange(removal: SeededRemoval): RemoveFileChange {
  if (removal === SEEDED_REMOVAL.delete) return REMOVE_FILE_CHANGE.delete;
  return REMOVE_FILE_CHANGE.keep;
}

/** The tree's changes, with every seeded file the removal leaves in place listed as kept. */
export function removeFiles(
  changes: readonly TreeChange[],
  seeded: SeededPaths,
  removal: SeededRemoval,
): RemoveFileData[] {
  const seededPaths = new Set([...seeded.deletable, ...seeded.kept]);
  const files: RemoveFileData[] = changes.map((change) => ({
    path: change.path,
    change: change.change,
    seeded: seededPaths.has(change.path),
  }));
  const listed = new Set(files.map((file) => file.path));
  const planned = [
    ...seeded.deletable.map((path) => ({
      path,
      change: seededChange(removal),
    })),
    ...seeded.kept.map((path) => ({ path, change: REMOVE_FILE_CHANGE.keep })),
  ];
  for (const entry of planned) {
    if (listed.has(entry.path)) continue;
    files.push({ ...entry, seeded: true });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

export function removeCounts(
  files: readonly RemoveFileData[],
  uninstalls: readonly RemoveUninstallData[],
): RemoveCounts {
  return {
    ...countEach(
      REMOVE_FILE_CHANGES,
      files.map((file) => file.change),
    ),
    files: files.length,
    uninstalls: uninstalls.length,
  };
}

const CHANGE_STYLE: Readonly<
  Record<RemoveFileChange, (text: string) => string>
> = { ...DRY_RUN_CHANGE_STYLE, keep: colors.dim };
const CHANGE_WIDTH = Math.max(...REMOVE_FILE_CHANGES.map((c) => c.length));
const SEEDED_NOTE = "(seeded: your code)";

/** The dry run's note: each file with its change, then each uninstall. */
export function formatRemoveDryRun(
  files: readonly RemoveFileData[],
  uninstalls: readonly RemoveUninstallData[],
): string {
  const lines = [`Files (${files.length}):`];
  for (const file of files) {
    const label = CHANGE_STYLE[file.change](file.change.padEnd(CHANGE_WIDTH));
    const note = file.seeded ? ` ${colors.dim(SEEDED_NOTE)}` : "";
    lines.push(`  ${label}  ${file.path}${note}`);
  }
  if (uninstalls.length) {
    lines.push("", `Uninstalls (${uninstalls.length}):`);
    for (const uninstall of uninstalls) {
      const command = [INSTALL_COMMAND, ...uninstallArgs(uninstall.packages)];
      lines.push(`  ${uninstall.workspace}: ${command.join(" ")}`);
    }
  }
  return lines.join("\n");
}
