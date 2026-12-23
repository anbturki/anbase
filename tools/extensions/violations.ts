export const CHECK_COMMAND = "check:extensions";

export const VIOLATION_KINDS = [
  "missing-declaration",
  "wrong-package",
  "invalid-declaration",
  "missing-export",
  "registry-shape",
  "hook-name",
  "unknown-operation",
  "missing-on-error",
  "duplicate-point",
  "points-mismatch",
  "missing-plugins",
  "missing-contract-test",
  "untested-point",
  "undocumented-point",
  "legacy-missing",
  "unknown-enforced",
] as const;
export type ViolationKind = (typeof VIOLATION_KINDS)[number];

export interface Violation {
  readonly package: string;
  readonly kind: ViolationKind;
  readonly detail: string;
  readonly fix: string;
}

export function formatViolations(violations: readonly Violation[]): string[] {
  return violations.flatMap((violation) => [
    `  [${violation.kind}] ${violation.package}: ${violation.detail}`,
    `    fix: ${violation.fix}`,
  ]);
}
