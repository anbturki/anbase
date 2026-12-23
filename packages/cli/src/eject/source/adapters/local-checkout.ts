import { join } from "node:path";
import { EJECT_SOURCE } from "@anbase/scaffold";
import { git, tagExists } from "../../git";
import { releaseTag } from "../../names";
import type { CommandRunner } from "../../run";
import { overlayTree } from "../../tree";
import type { PackageSourcePort, SourceCheckout } from "../port";
import { gitRefSource } from "./git-ref";

/**
 * A local anbase clone. At the release tag it reads exactly that commit; a
 * clone without the tag gives the package as its working tree has it, on top
 * of the clone's HEAD, with a warning.
 */
export function localCheckoutSource(
  run: CommandRunner,
  path: string,
): PackageSourcePort {
  const tagged = gitRefSource(run, path);
  return {
    ...tagged,
    kind: EJECT_SOURCE.localCheckout,
    async release(packageName, version) {
      const tag = releaseTag(packageName, version);
      if (await tagExists(run, path, tag))
        return tagged.release(packageName, version);
      const head = await git(
        run,
        `Reading HEAD of ${path}`,
        ["rev-parse", "HEAD"],
        path,
      );
      const checkout: SourceCheckout = await tagged.atCommit(
        packageName,
        head.trim(),
      );
      await overlayTree(
        join(path, checkout.subpath),
        join(checkout.root, checkout.subpath),
      );
      const warning = `${path} has no tag ${tag}: the copy is its working tree on top of commit ${checkout.commit}, which may differ from the published ${version}.`;
      return { ...checkout, warnings: [warning] };
    },
  };
}
