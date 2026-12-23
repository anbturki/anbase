/**
 * Something a module wants the person or agent running it to know, that does
 * not stop the run: a file left untouched, a step to take by hand. `code` is
 * stable, so a caller branches on it, never on `message`.
 */
export interface ModuleWarning {
  readonly code: string;
  readonly message: string;
  /** The next action, for a caller reading the structured result. */
  readonly hint?: string;
}

/** Receives each warning as a module records it. */
export type ModuleWarningSink = (warning: ModuleWarning) => void;

/** A warning code: a capital, then capitals, digits and underscores (`FILE_KEPT`). */
export const WARNING_CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/;

/** Warnings the scaffold itself records, next to any code a module uses. */
export const SCAFFOLD_WARNING_CODES = [
  "LAYOUT_NOT_APPLIED",
  "FORMAT_FAILED",
  "REFRESH_FAILED",
  "FLOOR_UNCHECKED",
  "FLOOR_WORKSPACES_UNLISTED",
] as const;
export type ScaffoldWarningCode = (typeof SCAFFOLD_WARNING_CODES)[number];
export const SCAFFOLD_WARNING_CODE = {
  LAYOUT_NOT_APPLIED: "LAYOUT_NOT_APPLIED",
  FORMAT_FAILED: "FORMAT_FAILED",
  REFRESH_FAILED: "REFRESH_FAILED",
  FLOOR_UNCHECKED: "FLOOR_UNCHECKED",
  FLOOR_WORKSPACES_UNLISTED: "FLOOR_WORKSPACES_UNLISTED",
} as const satisfies { readonly [K in ScaffoldWarningCode]: K };

/** The next action for each warning the scaffold records. */
export const SCAFFOLD_WARNING_HINTS: Readonly<
  Record<ScaffoldWarningCode, string>
> = {
  LAYOUT_NOT_APPLIED:
    "Make the file parse as its format, or change its upgrade.files layout in anbase.config.ts.",
  FORMAT_FAILED:
    "Fix the formatter error the message names, then run the project's formatter on the written files.",
  REFRESH_FAILED:
    "Fix what the message names, then run anbase upgrade --apply to bring the managed content current.",
  FLOOR_UNCHECKED:
    "Declare the package at a plain range at or above the floor (bun add '<package>@^<minimum>' in that workspace), or confirm the installed version reaches it with bun why <package>.",
  FLOOR_WORKSPACES_UNLISTED:
    "Fix the root package.json's workspaces so they can be listed; until then only the root is checked against module floors.",
};

export class InvalidWarningCodeError extends Error {
  constructor(readonly warningCode: string) {
    super(
      `Warning code ${JSON.stringify(warningCode)} must match ${WARNING_CODE_PATTERN.source}: a capital, then capitals, digits and underscores.`,
    );
    this.name = "InvalidWarningCodeError";
  }
}

export function assertWarningCode(code: string): void {
  if (!WARNING_CODE_PATTERN.test(code)) throw new InvalidWarningCodeError(code);
}

/** Whether `warnings` already holds `warning`'s code and message. */
export function includesWarning(
  warnings: readonly ModuleWarning[],
  warning: ModuleWarning,
): boolean {
  return warnings.some(
    (seen) => seen.code === warning.code && seen.message === warning.message,
  );
}

/** `warnings` with each code and message once, in first-seen order. */
export function distinctWarnings(
  warnings: readonly ModuleWarning[],
): ModuleWarning[] {
  const kept: ModuleWarning[] = [];
  for (const warning of warnings) {
    if (!includesWarning(kept, warning)) kept.push(warning);
  }
  return kept;
}
