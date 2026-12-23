import type { Ctx } from "../ctx";
import type { FileTouch } from "../ledger";
import type { Manifest } from "../manifest";
import type { Module } from "../module";
import type { FileDefaults, FileOptionsByPath } from "../patch";
import type { SeededPaths } from "../seeded-removal";
import type { OwnershipMode } from "./modes";

export interface SeededLookup {
  readonly cwd: string;
  readonly manifest: Manifest;
  readonly moduleId: string;
  /** Definitions of every module the manifest records. */
  readonly modules: readonly Module[];
  readonly files?: FileOptionsByPath;
  readonly fileDefaults?: FileDefaults;
}

/** Everything that differs between ownership modes, selected once from the manifest. */
export interface OwnershipPolicy {
  readonly mode: OwnershipMode;
  /** Records in the manifest what one module's apply, sibling hook or revert wrote. */
  record(
    manifest: Manifest,
    moduleId: string,
    touches: readonly FileTouch[],
  ): void;
  /** Brings `.anbase/base` in step with every touch of one run. */
  syncBases(ctx: Ctx, touches: readonly FileTouch[]): Promise<void>;
  /** The module's seeded files, which `anbase remove` keeps or offers to delete. */
  seededPaths(lookup: SeededLookup): Promise<SeededPaths>;
}
