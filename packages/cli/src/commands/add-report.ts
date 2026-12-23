import { type Module, type PendingBump, prompts } from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { bumpSections } from "../bumps";
import { colors } from "../colors";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, flagSpelling } from "../contract/spelling";

export interface PlanInput {
  target: Module;
  newcomers: readonly Module[];
  outdated: readonly Module[];
  forced: readonly Module[];
  bumps: readonly PendingBump[];
  skipBumps: boolean;
  manifest: { modules: Record<string, { version: string }> };
  cwd: string;
}

/** A heading over its entries, or nothing when there are none. */
function section(heading: string, entries: readonly string[]): string[][] {
  if (!entries.length) return [];
  return [[heading, ...entries]];
}

function formatPlan(input: PlanInput): string {
  const { target, newcomers, outdated, forced, manifest, cwd } = input;
  const header = [
    `Target:  ${colors.cyan(target.id)} ${colors.dim(`v${target.version}`)}`,
    `Cwd:     ${colors.dim(cwd)}`,
  ];
  const sections = [
    ...section(
      `New (${newcomers.length}):`,
      newcomers.map(
        (m) =>
          `  ${colors.green("+")} ${colors.cyan(m.id)} ${colors.dim(`v${m.version}`)}`,
      ),
    ),
    ...section(
      `Forced (${forced.length}):`,
      forced.map(
        (m) =>
          `  ${colors.magenta("!")} ${colors.cyan(m.id)} ${colors.dim(`v${m.version} (re-apply)`)}`,
      ),
    ),
    ...section(
      `Behind this CLI, left as they are (${outdated.length}); \`${cliLine(CLI_COMMAND.upgrade, flagSpelling(BOOLEAN_FLAG.apply))}\` updates them:`,
      outdated.map((m) => {
        const prev = manifest.modules[m.id]?.version ?? "?";
        return `  ${colors.yellow("~")} ${colors.cyan(m.id)} ${colors.dim(`v${prev}, this CLI renders v${m.version}`)}`;
      }),
    ),
    ...bumpSections(input.bumps, input.skipBumps),
  ];
  return [header, ...sections].map((lines) => lines.join("\n")).join("\n\n");
}

/** The intro and the plan note, as `add` prints them before it renders anything. */
export function printPlan(input: PlanInput): void {
  prompts.intro(colors.bgCyan(colors.black(` ${cliLine(CLI_COMMAND.add)} `)));
  prompts.note(formatPlan(input), "Plan");
}

export function alreadyApplied(target: Module, recorded: string): string {
  const upgrade = `\`${cliLine(CLI_COMMAND.upgrade, target.id, flagSpelling(BOOLEAN_FLAG.apply))}\``;
  if (recorded === target.version) {
    return `Module "${target.id}" is already at version ${target.version}; nothing to do. Pass --force to re-apply.`;
  }
  return `Module "${target.id}" is already applied (recorded v${recorded}, this CLI renders v${target.version}); add does not re-render an applied module. Run ${upgrade} to update it, or pass --force to re-apply.`;
}
