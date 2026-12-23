#!/usr/bin/env bun
import { fileURLToPath } from "node:url";
import { DEFAULT_SCOPE } from "../publish-drift/drift";
import { checkSideEffects, type Violation } from "./check";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const packagesDir = fileURLToPath(new URL("../../packages/", import.meta.url));
const violations = runCheck();

function runCheck(): Violation[] {
  try {
    return checkSideEffects({ repoRoot, packagesDir, scope: DEFAULT_SCOPE });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`side-effects: ${reason}`);
    process.exit(1);
  }
}

if (!violations.length) {
  console.log(
    `side-effects: every ${DEFAULT_SCOPE} package declares sideEffects, 0 violations`,
  );
  process.exit(0);
}

console.error(`side-effects: ${violations.length} violations`);
for (const violation of violations) {
  console.error(`  [${violation.kind}] ${violation.detail}`);
  console.error(`    fix: ${violation.fix}`);
}
process.exit(1);
