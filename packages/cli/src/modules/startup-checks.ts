import { dirname, posix } from "node:path";
import type { Answers, ProjectView } from "@anbase/scaffold";
import { BACKEND_ENTRY } from "./paths";
import { ASSERT_STORAGE_CONFIGURED } from "./storage/sources";
import { STORAGE_MODULE_ID, STORAGE_PATH } from "./storage/worker";

/** A function the Bun entry imports from a module's file and calls before it serves. */
export interface StartupCheck {
  readonly name: string;
  /** The project path of the file that exports it. */
  readonly path: string;
}

const TS_EXTENSION = ".ts";

/** The specifier the entry imports `path` with: relative, without the extension. */
export function entryImportSpecifier(path: string): string {
  const relative = posix.relative(dirname(BACKEND_ENTRY), path);
  return `./${relative.slice(0, -TS_EXTENSION.length)}`;
}

export const STORAGE_STARTUP_CHECK: StartupCheck = {
  name: ASSERT_STORAGE_CONFIGURED,
  path: STORAGE_PATH,
};

export const CHECK_AT_STARTUP_ANSWER = "checkAtStartup";

export const CHECK_AT_STARTUP_DEFAULT = true;

/** Every check a generated entry may carry, so a file with any of them still reads as generated. */
export const KNOWN_STARTUP_CHECKS: readonly StartupCheck[] = [
  STORAGE_STARTUP_CHECK,
];

export function resolveCheckAtStartup(answers: Answers): boolean {
  const value = answers[CHECK_AT_STARTUP_ANSWER] ?? CHECK_AT_STARTUP_DEFAULT;
  if (typeof value !== "boolean") {
    throw new Error(
      `${STORAGE_MODULE_ID}: ${CHECK_AT_STARTUP_ANSWER} must be true or false, not ${String(value)}.`,
    );
  }
  return value;
}

/** The checks storage's answers ask for. */
export function storageStartupChecks(answers: Answers): StartupCheck[] {
  if (!resolveCheckAtStartup(answers)) return [];
  return [STORAGE_STARTUP_CHECK];
}

function recordedStartupChecks(project: ProjectView): StartupCheck[] {
  const storage = project.manifest.modules[STORAGE_MODULE_ID];
  if (storage === undefined) return [];
  return storageStartupChecks(storage.answers ?? {});
}

async function exportsCheck(
  project: ProjectView,
  check: StartupCheck,
): Promise<boolean> {
  if (!(await project.exists(check.path))) return false;
  return (await project.read(check.path)).includes(`function ${check.name}(`);
}

/**
 * The checks an entry anbase writes calls: those asked for (by default, the
 * recorded manifest's) whose module file exports the function, so an entry
 * never imports what a file from before the check, or an edited one, lacks.
 */
export async function wiredStartupChecks(
  project: ProjectView,
  requested: readonly StartupCheck[] = recordedStartupChecks(project),
): Promise<StartupCheck[]> {
  const wired: StartupCheck[] = [];
  for (const check of requested) {
    if (await exportsCheck(project, check)) wired.push(check);
  }
  return wired;
}
