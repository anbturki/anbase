import { createGitMerger } from "./git";
import type { MergerKind, TemplateMerger } from "./port";

export { createGitMerger, hasConflictMarkers } from "./git";
export type {
  MergeInput,
  MergeResult,
  MergerKind,
  TemplateMerger,
} from "./port";
export { MERGER_KINDS, MergeError } from "./port";

export function createMerger(kind: MergerKind): TemplateMerger {
  switch (kind) {
    case "git":
      return createGitMerger();
  }
}
