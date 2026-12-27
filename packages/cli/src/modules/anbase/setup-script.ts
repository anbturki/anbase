import { type Ctx, isNewerVersion, rangeFloor } from "@anbase/scaffold";
import type { AnswerableModule } from "../../answers";
import { CLI_COMMAND } from "../../contract/commands";
import { cliLine } from "../../contract/spelling";
import { declaredRange } from "../external-packages";
import { SETUP_SCRIPT } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";

export const CLI_PACKAGE = "@anbase/cli";
/** The first CLI with the `setup` command. */
export const SETUP_CLI_MINIMUM = "0.47.0";
export const SETUP_COMMAND = cliLine(CLI_COMMAND.setup);
const ROOT_WORKSPACE = ".";

/** Whether the project declares a CLI that may lack `setup`; a range with no plain lowest version counts as new enough. */
export async function declaresOlderCli(
  project: Pick<Ctx, "exists" | "read">,
): Promise<boolean> {
  const range = await declaredRange(project, ROOT_WORKSPACE, CLI_PACKAGE);
  const floor = range === undefined ? null : rangeFloor(range);
  return floor !== null && isNewerVersion(SETUP_CLI_MINIMUM, floor.version);
}

export function warnNoSetup(ctx: Ctx): void {
  warn(
    ctx,
    MODULE_WARNING_CODE.MANUAL_STEP,
    `The ${SETUP_SCRIPT} script was left out: it needs ${CLI_PACKAGE} ${SETUP_CLI_MINIMUM} or later. Raise the range in package.json, then set scripts.${SETUP_SCRIPT} to "${SETUP_COMMAND}".`,
  );
}

export async function addSetupScript(ctx: Ctx): Promise<void> {
  await ctx.patchPkg(ROOT_WORKSPACE, (pkg) => {
    pkg.scripts ??= {};
    pkg.scripts[SETUP_SCRIPT] ??= SETUP_COMMAND;
  });
}

export async function dropSetupScript(ctx: Ctx): Promise<void> {
  await ctx.patchPkg(ROOT_WORKSPACE, (pkg) => {
    if (pkg.scripts?.[SETUP_SCRIPT] === SETUP_COMMAND) {
      delete pkg.scripts[SETUP_SCRIPT];
    }
  });
}

/** The module as an upgrade renders it for a project whose CLI stays too old: a render starts from an empty package.json, so `apply` cannot see that range. */
export function withoutSetupScript(module: AnswerableModule): AnswerableModule {
  return {
    ...module,
    async apply(ctx, answers) {
      await module.apply(ctx, answers);
      await dropSetupScript(ctx);
      warnNoSetup(ctx);
    },
  };
}
