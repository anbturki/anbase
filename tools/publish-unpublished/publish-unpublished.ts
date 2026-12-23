#!/usr/bin/env bun
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHttpRegistry } from "../publish-drift/registry";
import {
  flagValue,
  hasFlag,
  PUBLISH_TOOL_DEFAULTS,
  registryUrlFrom,
  rejectUnknownFlags,
} from "./cli-args";
import { createScriptPublisher, planPublish, publishPlan } from "./publish";
import { createGitReleaseTags, releaseTag } from "./release-tag";

const FLAGS = ["registry", "scope", "dry-run", "no-tags"] as const;

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const argv = process.argv.slice(2);

try {
  rejectUnknownFlags(argv, FLAGS);
  const registryUrl = registryUrlFrom(argv);
  const plan = await planPublish({
    packagesDir: join(repoRoot, PUBLISH_TOOL_DEFAULTS.packagesDir),
    scope: flagValue(argv, "scope") ?? PUBLISH_TOOL_DEFAULTS.scope,
    registry: createHttpRegistry({
      url: registryUrl,
      token: process.env.ANBASE_REGISTRY_TOKEN,
    }),
  });

  if (!plan.length) {
    console.error(`publish: every package is already on ${registryUrl}`);
    process.exit(0);
  }

  if (hasFlag(argv, "dry-run")) {
    console.error(
      `publish: ${plan.length} to publish to ${registryUrl}, in this order:`,
    );
    for (const entry of plan) {
      console.log(releaseTag(entry));
    }
    process.exit(0);
  }

  const commit = (await Bun.$`git rev-parse HEAD`.cwd(repoRoot).text()).trim();
  const result = await publishPlan(plan, {
    publish: createScriptPublisher({
      script: join(repoRoot, PUBLISH_TOOL_DEFAULTS.publishScript),
      registryUrl,
      cwd: repoRoot,
    }),
    tags: hasFlag(argv, "no-tags") ? undefined : createGitReleaseTags(repoRoot),
    commit,
  });
  console.error(`publish: published ${result.published.join(", ")}`);
  if (result.tagged.length) {
    console.error(`publish: tagged ${commit}: ${result.tagged.join(", ")}`);
  }
} catch (error) {
  console.error(`publish: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
