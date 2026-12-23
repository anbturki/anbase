#!/usr/bin/env bun
import { fileURLToPath } from "node:url";
import { createHttpRegistry } from "../publish-drift/registry";
import {
  applyBackfill,
  BACKFILL_STATUS,
  type BackfillEntry,
  createGitHistory,
  planBackfill,
} from "./backfill";
import {
  flagValue,
  hasFlag,
  PUBLISH_TOOL_DEFAULTS,
  registryUrlFrom,
  rejectUnknownFlags,
} from "./cli-args";
import { createGitReleaseTags } from "./release-tag";

const FLAGS = ["registry", "scope", "ref", "apply", "current"] as const;
const STATUS_WIDTH = Math.max(
  ...Object.values(BACKFILL_STATUS).map((status) => status.length),
);

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const argv = process.argv.slice(2);

try {
  rejectUnknownFlags(argv, FLAGS);
  const registryUrl = registryUrlFrom(argv);
  const scope = flagValue(argv, "scope") ?? PUBLISH_TOOL_DEFAULTS.scope;
  const ref = flagValue(argv, "ref") ?? PUBLISH_TOOL_DEFAULTS.ref;
  const current = hasFlag(argv, "current");
  if (current && ref !== PUBLISH_TOOL_DEFAULTS.ref) {
    throw new Error(
      "--current reads versions from the working tree, so it tags HEAD only; drop --ref",
    );
  }
  const tags = createGitReleaseTags(repoRoot);
  const entries = await planBackfill({
    repoRoot,
    packagesDir: PUBLISH_TOOL_DEFAULTS.packagesDir,
    scope,
    ref,
    registry: createHttpRegistry({
      url: registryUrl,
      token: process.env.ANBASE_REGISTRY_TOKEN,
    }),
    git: createGitHistory(repoRoot),
    tags,
    current,
  });

  report(entries, registryUrl, ref, current);
  if (!hasFlag(argv, "apply")) {
    console.log(
      "Dry run: nothing was tagged. Re-run with --apply to create the tags.",
    );
    process.exit(0);
  }
  const created = await applyBackfill(entries, tags);
  console.log(`Created ${created.length} tag(s). Push them with:`);
  console.log(`  git push origin 'refs/tags/${scope}/*'`);
} catch (error) {
  console.error(`backfill: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

function report(
  entries: readonly BackfillEntry[],
  registryUrl: string,
  ref: string,
  current: boolean,
): void {
  const where = current
    ? `the versions ${ref} carries, tagged at ${ref}`
    : `tagged at their first commit on ${ref}'s first-parent line`;
  console.log(`Published versions on ${registryUrl}, ${where}:`);
  for (const entry of entries) {
    console.log(
      `  ${entry.status.padEnd(STATUS_WIDTH)} ${entry.tag} ${entry.commit ?? ""}`,
    );
  }
  const missing = entries.filter(
    (entry) => entry.status === BACKFILL_STATUS.notInHistory,
  );
  if (missing.length) {
    console.log(
      `${missing.length} published version(s) never appear on ${ref}'s first-parent line (published from a branch); tag them by hand if their source is known.`,
    );
  }
}
