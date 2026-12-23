#!/usr/bin/env bun
import { fileURLToPath } from "node:url";
import { checkChangesets, type Violation } from "./check";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const violations = runCheck();

function runCheck(): Violation[] {
  try {
    return checkChangesets(repoRoot);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`changesets: ${reason}`);
    process.exit(1);
  }
}

if (!violations.length) {
  console.log(
    "changesets: ignore list, peer ranges and bun.lock versions match, 0 violations",
  );
  process.exit(0);
}

console.error(`changesets: ${violations.length} violations`);
for (const violation of violations) {
  console.error(`  [${violation.kind}] ${violation.detail}`);
  console.error(`    fix: ${violation.fix}`);
}
process.exit(1);
