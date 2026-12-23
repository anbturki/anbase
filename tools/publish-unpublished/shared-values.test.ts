import { expect, test } from "bun:test";
import { releaseTag as ejectReleaseTag } from "../../packages/cli/src/eject/names";
import { DEPENDENCY_FIELDS as SCAFFOLD_FIELDS } from "../../packages/scaffold/src/upgrade-installs";
import { DEPENDENCY_FIELDS } from "./graph";
import { releaseTag } from "./release-tag";

// The publish tools run before any package is built, so they keep their own
// copy of the dependency groups; it must name the same groups as the CLI's.
test("the publish order reads the same dependency groups as the CLI", () => {
  expect([...DEPENDENCY_FIELDS].sort()).toEqual([...SCAFFOLD_FIELDS].sort());
});

test("anbase eject reads the release tags this tool writes", () => {
  const release = { name: "@anbase/errors", version: "0.3.2" };
  expect(ejectReleaseTag(release.name, release.version)).toBe(
    releaseTag(release),
  );
});
