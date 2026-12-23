import type { Manifest, Module } from "@anbase/scaffold";
import { colors } from "../colors";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, WARN_LABEL } from "../contract/spelling";
import { listUnregisteredCandidates } from "../discovery";
import { printable } from "../printable";

/**
 * Warns about applied modules with no loaded definition, which a command
 * leaves out, and names installed keyword packages that would supply one
 * once registered.
 */
export async function warnUnloaded(
  cwd: string,
  manifest: Manifest,
  modules: readonly Module[],
): Promise<void> {
  const loaded = new Set(modules.map((m) => m.id));
  const missing = Object.keys(manifest.modules).filter((id) => !loaded.has(id));
  if (!missing.length) return;
  console.log(
    colors.yellow(WARN_LABEL),
    `Applied but not loaded, so left out: ${missing.join(", ")}.`,
  );
  const unregistered = await listUnregisteredCandidates(cwd);
  if (!unregistered.length) return;
  const names = unregistered.map((c) => printable(c.name)).join(", ");
  console.log(
    `    Installed third-party modules load only once registered; review and register one with \`${cliLine(CLI_COMMAND.add, "<package>")}\`: ${names}.`,
  );
}
