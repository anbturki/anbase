export const MERGER_KINDS = ["git"] as const;
export type MergerKind = (typeof MERGER_KINDS)[number];

/** `local` is the user's copy, `base` the stored snapshot, `other` a fresh render. */
export interface MergeInput {
  local: string;
  base: string;
  other: string;
}

export interface MergeResult {
  /** Merged text; carries inline conflict markers when `conflicts > 0`. */
  content: string;
  conflicts: number;
}

export interface TemplateMerger {
  readonly kind: MergerKind;
  merge(input: MergeInput): Promise<MergeResult>;
  /** A unified diff from `local` to `other`, labelled with `path`; empty when equal. */
  diff(local: string, other: string, path: string): Promise<string>;
}

export class MergeError extends Error {
  constructor(
    readonly kind: MergerKind,
    readonly exitCode: number,
    readonly stderr: string,
  ) {
    super(`${kind} merge failed (exit ${exitCode}): ${stderr.trim()}`);
    this.name = "MergeError";
  }
}
