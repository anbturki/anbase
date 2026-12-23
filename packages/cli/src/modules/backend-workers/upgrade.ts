import type { ModuleUpgrade } from "@anbase/scaffold";
import { BACKEND_DIR } from "../paths";
import { type AnsweredPackage, uninstallDropped } from "../unused-package";
import { resolveWorkerSettings } from "../workers";
import { planDurableObjectUpgrade } from "./durable-object-upgrade";
import { MODULE_ID, TARGET } from "./plan";
import { DURABLE_PACKAGE } from "./workflow-sources";
import { parseWorkflows } from "./workflows";

const DURABLE: AnsweredPackage = {
  workspace: BACKEND_DIR,
  name: DURABLE_PACKAGE,
  installs(answers, appName) {
    const { environments } = resolveWorkerSettings(TARGET, appName, answers);
    const workflows = parseWorkflows(MODULE_ID, answers, environments);
    return workflows.topLevel.length > 0;
  },
};

const droppedPackages = uninstallDropped([DURABLE]);

/** Refuses a dropped Durable Object class, and uninstalls what dropped Workflows installed. */
export const BACKEND_WORKERS_UPGRADE: ModuleUpgrade = {
  async plan(project, answers, recorded) {
    return [
      ...(await planDurableObjectUpgrade(project, answers)),
      ...(await droppedPackages.plan(project, answers, recorded)),
    ];
  },
  apply: droppedPackages.apply,
};
