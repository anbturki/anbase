import { EJECT_SOURCE } from "@anbase/scaffold";
import { checkoutRef } from "../../git";
import { assertCommit, releaseTag, shortName } from "../../names";
import type { CommandRunner } from "../../run";
import type { PackageSourcePort, SourceCheckout } from "../port";

export function packageSubpath(packageName: string): string {
  return `packages/${shortName(packageName)}`;
}

async function checkout(
  run: CommandRunner,
  repo: string,
  packageName: string,
  ref: string,
  isTag: boolean,
): Promise<SourceCheckout> {
  const subpath = packageSubpath(packageName);
  const result = await checkoutRef(run, { repo, ref, subpath }, { isTag });
  return { ...result, subpath, warnings: [] };
}

/** The anbase repository at the release tag `<package>@<version>`, fetched with the user's own git. */
export function gitRefSource(
  run: CommandRunner,
  repo: string,
): PackageSourcePort {
  return {
    kind: EJECT_SOURCE.gitRef,
    repo,
    release: (packageName, version) =>
      checkout(run, repo, packageName, releaseTag(packageName, version), true),
    atCommit: (packageName, commit) => {
      assertCommit(commit);
      return checkout(run, repo, packageName, commit, false);
    },
  };
}
