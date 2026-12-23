#!/usr/bin/env bun
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  flagValue,
  PUBLISH_TOOL_DEFAULTS,
  registryUrlFrom,
} from "../publish-unpublished/cli-args";
import { checkDrift } from "./drift";
import { createBunPack } from "./pack";
import { createHttpRegistry } from "./registry";

const VALUE_WIDTH = 160;

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const argv = process.argv.slice(2);
const registryUrl = registryUrlFrom(argv);

const result = await checkDrift({
  packagesDir: join(repoRoot, PUBLISH_TOOL_DEFAULTS.packagesDir),
  scope: flagValue(argv, "scope") ?? PUBLISH_TOOL_DEFAULTS.scope,
  registry: createHttpRegistry({
    url: registryUrl,
    token: process.env.ANBASE_REGISTRY_TOKEN,
  }),
  pack: createBunPack(),
  only: flagValue(argv, "package"),
}).catch((error: unknown) => {
  console.error(`publish drift: cannot reach ${registryUrl}`);
  console.error(`       ${error instanceof Error ? error.message : error}`);
  console.error("       Pass --registry=<url> to check a different one.");
  process.exit(1);
});

const summary = `${result.checked.length} packages, ${result.unpublished.length} unpublished, ${result.inertOnly.length} dev-only, ${result.drifted.length} drifted, ${result.unresolved.length} unresolved`;

const failures = result.drifted.length + result.unresolved.length;

if (failures === 0) {
  console.log(`publish drift: ${summary} (${registryUrl})`);
  reportUnpublished(console.log);
  reportInertOnly(console.log);
  process.exit(0);
}

console.error(`publish drift: ${summary} (${registryUrl})`);
reportUnpublished(console.error);
reportInertOnly(console.error);
for (const entry of result.unresolved) {
  for (const missing of entry.missing) {
    console.error(
      `  ${entry.name}@${entry.version}: imports ${missing.name} from ${missing.dependency}, which its published build does not export`,
    );
  }
}
for (const entry of result.drifted) {
  for (const diff of entry.diffs) {
    console.error(`  ${entry.name}@${entry.version}: ${diff.key} differs`);
    console.error(`    published: ${clip(diff.published)}`);
    console.error(`    local:     ${clip(diff.local)}`);
  }
}
if (result.unresolved.length > 0) {
  console.error(
    "  An unresolved import means the version pin is satisfied but the symbol is not there,\n" +
      "  so a consumer installs successfully and then fails to build. Publish the dependency\n" +
      "  first, at a version whose build actually exports the name.",
  );
}
if (result.drifted.length > 0) {
  console.error(
    "  If `local` is the newer side, the published artifact is stale: bump the version\n" +
      "  and republish (a same-version republish will not fix it). If `published` is newer,\n" +
      "  the registry is fine and this tree's bun.lock is stale: rm bun.lock && bun install.",
  );
}
process.exit(1);

function reportInertOnly(write: (line: string) => void): void {
  if (result.inertOnly.length === 0) {
    return;
  }
  const names = result.inertOnly.map(
    (entry) => `${entry.name}@${entry.version}`,
  );
  write(
    `  dev-only drift (not installed downstream, safe to leave): ${names.join(", ")}`,
  );
}

function reportUnpublished(write: (line: string) => void): void {
  if (result.unpublished.length === 0) {
    return;
  }
  write(`  not yet published: ${result.unpublished.join(", ")}`);
}

function clip(value: string): string {
  return value.length > VALUE_WIDTH
    ? `${value.slice(0, VALUE_WIDTH)}...`
    : value;
}
