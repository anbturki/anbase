import { resolve } from "node:path";
import type { CliNextStep } from "./cli-error";

/** A next step run where the command ran: `cwd` resolved to an absolute directory; absent when unknown. */
export function nextStepIn(
  cwd: string | undefined,
  step: Omit<CliNextStep, "cwd">,
): CliNextStep {
  if (cwd === undefined) return step;
  return { command: step.command, cwd: resolve(cwd), when: step.when };
}
