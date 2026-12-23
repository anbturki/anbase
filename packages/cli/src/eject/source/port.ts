import type { EjectSource } from "@anbase/scaffold";
import type { Checkout } from "../git";

/** The anbase source of one package, checked out in a throwaway repository. */
export interface SourceCheckout extends Checkout {
  /** `packages/<name>`, relative to `root`. */
  subpath: string;
  /** Said once to the user, e.g. that a local clone had no tag for the version. */
  warnings: string[];
}

export interface PackageSourcePort {
  readonly kind: EjectSource;
  /** Where the source is read from: a git URL or a local clone's path. */
  readonly repo: string;
  /** The source the project's installed version was released from. */
  release(packageName: string, version: string): Promise<SourceCheckout>;
  /** The source at a commit recorded earlier: the base `upstream` and `reattach` diff against. */
  atCommit(packageName: string, commit: string): Promise<SourceCheckout>;
}
