#!/usr/bin/env bun
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ENVELOPE_VERSION } from "../../packages/cli/src/contract/envelope";
import { exitOnUsageError, SCRIPT_EXIT } from "../lib/script-usage";
import { DEFAULT_SCOPE } from "../publish-drift/drift";
import { checkExtensions } from "./check";
import { CHECK_COMMAND, formatViolations } from "./violations";

const USAGE = `Usage: bun run ${CHECK_COMMAND} [--json]`;

function parseFlags() {
  try {
    return parseArgs({
      args: process.argv.slice(2),
      options: { json: { type: "boolean", default: false } },
      strict: true,
    }).values;
  } catch (error) {
    exitOnUsageError(CHECK_COMMAND, USAGE, error);
  }
}

const flags = parseFlags();
const result = await checkExtensions({
  repoRoot: fileURLToPath(new URL("../../", import.meta.url)),
  packagesDir: fileURLToPath(new URL("../../packages/", import.meta.url)),
  scope: DEFAULT_SCOPE,
});
const ok = !result.violations.length;

if (flags.json) {
  console.log(
    JSON.stringify({
      v: ENVELOPE_VERSION,
      ok,
      command: CHECK_COMMAND,
      data: result,
    }),
  );
  process.exit(ok ? SCRIPT_EXIT.ok : SCRIPT_EXIT.failed);
}

const pending = result.pending
  .map((entry) => `${entry.package}: ${entry.kind}`)
  .join(", ");
const ready = result.ready.length
  ? `; ready to enforce: ${result.ready.join(", ")}`
  : "";
const summary = `${result.enforced.length} enforced (${result.enforced.join(", ")}), ${result.pending.length} pending (${pending})${ready}`;

if (ok) {
  console.log(`extensions: ${summary}, 0 violations`);
  process.exit(SCRIPT_EXIT.ok);
}

console.error(`extensions: ${summary}, ${result.violations.length} violations`);
for (const line of formatViolations(result.violations)) console.error(line);
process.exit(SCRIPT_EXIT.failed);
