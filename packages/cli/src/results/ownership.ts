import type { CreateOnceConversion, FileKind } from "@anbase/scaffold";
import type { OwnershipTarget } from "../contract/commands";

/** `anbase ownership --json`: what the conversion hands over, by count; it never lists file bodies. */
export type OwnershipData = {
  target: OwnershipTarget;
  /** `--apply` converted the project. */
  applied: boolean;
  /** The project is already create-once with nothing left to delete. */
  noop?: boolean;
  /** Recorded files by kind, each of which becomes the project's own. */
  files: Readonly<Record<FileKind, number>>;
  /** Stored bases under `.anbase/base` the conversion deletes. */
  bases: number;
  /** Files still holding an upgrade's inline conflict markers; the conversion refuses while any do. */
  conflicted: readonly string[];
};

export function ownershipData(
  target: OwnershipTarget,
  plan: CreateOnceConversion,
  applied: boolean,
): OwnershipData {
  return {
    target,
    applied,
    noop: plan.done,
    files: plan.files,
    bases: plan.bases,
    conflicted: plan.conflicted,
  };
}
