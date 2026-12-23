import { EJECT_SOURCE, type EjectSource } from "@anbase/scaffold";
import type { CommandRunner } from "../run";
import { gitRefSource } from "./adapters/git-ref";
import { localCheckoutSource } from "./adapters/local-checkout";
import type { PackageSourcePort } from "./port";

export { packageSubpath } from "./adapters/git-ref";
export type { PackageSourcePort, SourceCheckout } from "./port";

export function createPackageSource(
  kind: EjectSource,
  repo: string,
  run: CommandRunner,
): PackageSourcePort {
  switch (kind) {
    case EJECT_SOURCE.gitRef:
      return gitRefSource(run, repo);
    case EJECT_SOURCE.localCheckout:
      return localCheckoutSource(run, repo);
  }
}
