import { dirname, join } from "node:path";
import {
  type Answers,
  type Ctx,
  exists,
  type Module,
  type ProjectView,
  read,
  readBase,
  type SiblingEvent,
} from "@anbase/scaffold";
import type { AnswerSpecs, RenderCheck } from "../../answers";
import type { BuiltInModuleId } from "../../module-ids";
import {
  LINT_AND_TYPES_CHECK,
  LINT_ONLY_CHECK,
  swapCheckScript,
} from "../check-script";
import { externalSpecs, modulePackages } from "../external-packages";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { TURBOREPO_CHANGES } from "./changes";
import {
  freshConfig,
  type GeneratedConfig,
  generatedConfig,
  mergedConfig,
  type ProjectTurbo,
  parseConfig,
  serializeConfig,
  TURBO_CONFIG_PATH,
  TURBO_DEFAULT_INPUT,
  type TurboSettings,
} from "./config";
import type { TaskEnvSource, TaskEnvVar } from "./contributions";
import { TURBOREPO_MODULE_ID } from "./module-id";
import {
  resolveTurboSettings,
  type TurborepoAnswers,
  turborepoAnswerSpecs,
} from "./settings";

export {
  type ModuleTaskEnv,
  type TaskEnvSource,
  type TaskEnvVar,
  TURBO_TASK,
  taskEnvSources,
} from "./contributions";
export { TURBOREPO_MODULE_ID } from "./module-id";

const MODULE_VERSION = "0.4.0";

export const TURBOREPO_EXTERNAL_PACKAGES = modulePackages(["turbo"]);

export const ROOT_SCRIPTS: Readonly<Record<string, string>> = {
  build: "turbo run build",
  dev: "turbo run dev",
  typecheck: "turbo run typecheck",
  test: "turbo run test",
};

export type TurborepoModule = Module<TurborepoAnswers> & {
  readonly answerSpecs: AnswerSpecs;
  readonly requires: readonly BuiltInModuleId[];
  readonly checkRender: (check: RenderCheck) => void | Promise<void>;
};

function sourceOf(
  sources: readonly TaskEnvSource[],
  id: string,
): TaskEnvSource | undefined {
  return sources.find((source) => source.id === id);
}

function moduleVars(
  ctx: ProjectView,
  sources: readonly TaskEnvSource[],
  settings: TurboSettings,
  excluding?: string,
): TaskEnvVar[] {
  if (!settings.taskEnv) return [];
  const vars: TaskEnvVar[] = [];
  for (const source of sources) {
    const recorded = ctx.manifest.modules[source.id];
    if (!recorded || source.id === excluding) continue;
    vars.push(...source.taskEnv(recorded.answers ?? {}, ctx));
  }
  return vars;
}

function rendered(
  ctx: ProjectView,
  sources: readonly TaskEnvSource[],
  settings: TurboSettings,
): GeneratedConfig {
  return generatedConfig(settings, moduleVars(ctx, sources, settings));
}

function previousRender(
  ctx: Ctx,
  sources: readonly TaskEnvSource[],
): GeneratedConfig | undefined {
  const recorded = ctx.manifest.modules[TURBOREPO_MODULE_ID]?.answers;
  if (recorded === undefined) return undefined;
  return rendered(ctx, sources, resolveTurboSettings(recorded));
}

// What anbase generated before `source` was re-applied with new answers, so
// names the new answers no longer need leave the file; unknown on a first apply.
function renderedBefore(
  ctx: Ctx,
  sources: readonly TaskEnvSource[],
  settings: TurboSettings,
  source: TaskEnvSource,
  previousAnswers: Answers | undefined,
): GeneratedConfig | undefined {
  if (previousAnswers === undefined) return undefined;
  const others = moduleVars(ctx, sources, settings, source.id);
  const before = source.taskEnv(previousAnswers, ctx);
  return generatedConfig(settings, [...others, ...before]);
}

const NODE_MODULES = "node_modules";

// `anbase upgrade` renders into an empty dir, and a render ctx resolves only
// paths under node_modules in the real project (@anbase/scaffold ctx.ts,
// `located`), so the project root is the parent of that resolved directory.
// On disk it is the ctx's own cwd.
function projectRoot(ctx: Ctx): string {
  return dirname(ctx.resolve(NODE_MODULES));
}

async function projectTurbo(ctx: Ctx): Promise<ProjectTurbo | undefined> {
  const root = projectRoot(ctx);
  const file = join(root, TURBO_CONFIG_PATH);
  if (!(await exists(file))) return undefined;
  const current = parseConfig(await read(file));
  if (current === undefined) return undefined;
  const stored = await readBase(root, TURBO_CONFIG_PATH);
  const base = stored === null ? undefined : parseConfig(stored);
  return { current, base };
}

function warnMissingTasks(ctx: Ctx, tasks: readonly string[]): void {
  for (const task of tasks) {
    warn(
      ctx,
      MODULE_WARNING_CODE.CONFIG_LEFT_ALONE,
      `${TURBOREPO_MODULE_ID}: ${TURBO_CONFIG_PATH} has no tasks.${task}, so anbase did not declare its variables or .env* inputs there; add the task and re-apply to get them.`,
    );
  }
}

/**
 * Writes turbo.json fresh, or merges anbase's managed entries into the
 * project's file. `previous` is what anbase generated before this change, so
 * the entries it no longer generates leave the file.
 */
async function writeTurboConfig(
  ctx: Ctx,
  generated: GeneratedConfig,
  previous?: GeneratedConfig,
): Promise<void> {
  if (!(await ctx.exists(TURBO_CONFIG_PATH))) {
    const fresh = freshConfig(generated, await projectTurbo(ctx));
    warnMissingTasks(ctx, fresh.missingTasks);
    await ctx.write(TURBO_CONFIG_PATH, serializeConfig(fresh.config));
    return;
  }
  const current = parseConfig(await ctx.read(TURBO_CONFIG_PATH));
  if (current === undefined) {
    warn(
      ctx,
      MODULE_WARNING_CODE.CONFIG_LEFT_ALONE,
      `${TURBOREPO_MODULE_ID}: ${TURBO_CONFIG_PATH} is not plain JSON, so its task env and inputs were left alone.`,
    );
    return;
  }
  const { config, narrowedTasks, missingTasks } = mergedConfig(
    current,
    generated,
    previous,
  );
  for (const task of narrowedTasks) {
    warn(
      ctx,
      MODULE_WARNING_CODE.CONFIG_LEFT_ALONE,
      `${TURBOREPO_MODULE_ID}: tasks.${task}.inputs in ${TURBO_CONFIG_PATH} leaves out ${TURBO_DEFAULT_INPUT}, so anbase did not add its .env* inputs; add them to that list if the task reads .env.`,
    );
  }
  warnMissingTasks(ctx, missingTasks);
  if (JSON.stringify(config) === JSON.stringify(current)) return;
  await ctx.write(TURBO_CONFIG_PATH, serializeConfig(config), {
    overwrite: true,
  });
}

/**
 * Throws what rendering turbo.json would throw for the answers `ctx.manifest`
 * records (turborepo's own and every source's); nothing when turborepo is
 * not recorded.
 */
function checkTurboRender(
  ctx: ProjectView,
  sources: readonly TaskEnvSource[],
): void {
  if (ctx.manifest.modules[TURBOREPO_MODULE_ID] === undefined) return;
  rendered(ctx, sources, recordedSettings(ctx));
}

function recordedSettings(ctx: ProjectView): TurboSettings {
  return resolveTurboSettings(
    ctx.manifest.modules[TURBOREPO_MODULE_ID]?.answers ?? {},
  );
}

/**
 * The `turborepo` module, declaring in turbo.json the variables `sources`
 * read. It observes exactly those modules, so their names follow them in
 * either apply order.
 */
export function createTurborepoModule(
  sources: readonly TaskEnvSource[],
): TurborepoModule {
  return {
    id: TURBOREPO_MODULE_ID,
    name: "Turborepo",
    description:
      "Adds turbo at the workspace root with build/dev/typecheck/test tasks and the matching root scripts. The variables other applied modules read (each module's taskEnv) are declared on the tasks that need them (taskEnv), next to the project's own (globalEnv, env, passThroughEnv), so turbo's strict env mode passes them through in CI, and the .env files are inputs of build and test (envInputs, envInputTasks). In a turbo.json the project already has, only those managed entries change: its tasks, $schema and every other key stay as they are. Biome's own root scripts are left alone - they already run over the whole repo in one pass and gain nothing from orchestration.",
    category: "devops",
    version: MODULE_VERSION,
    changes: TURBOREPO_CHANGES,
    requires: ["base"],
    observes: sources.map((source) => source.id),
    defaultEnabled: false,
    answerSpecs: turborepoAnswerSpecs,

    // The apply and hooks render both what anbase wrote before and the new
    // file, so either failing to render fails the command.
    checkRender({ before, after }: RenderCheck) {
      checkTurboRender(before, sources);
      checkTurboRender(after, sources);
    },

    async apply(ctx: Ctx, answers: TurborepoAnswers) {
      const settings = resolveTurboSettings(answers);
      await writeTurboConfig(
        ctx,
        rendered(ctx, sources, settings),
        previousRender(ctx, sources),
      );

      await ctx.patchPkg(".", (pkg) => {
        pkg.scripts ??= {};
        for (const [name, command] of Object.entries(ROOT_SCRIPTS)) {
          pkg.scripts[name] ??= command;
        }
        swapCheckScript(pkg, LINT_ONLY_CHECK, LINT_AND_TYPES_CHECK);
      });

      await ctx.bunAddDev(
        ".",
        await externalSpecs(ctx, ".", TURBOREPO_EXTERNAL_PACKAGES),
      );
    },

    async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
      const source = sourceOf(sources, sibling.id);
      if (!source) return;
      const settings = recordedSettings(ctx);
      if (!settings.taskEnv) return;
      await writeTurboConfig(
        ctx,
        rendered(ctx, sources, settings),
        renderedBefore(ctx, sources, settings, source, sibling.previousAnswers),
      );
    },

    async onSiblingReverted(ctx: Ctx, sibling: SiblingEvent) {
      const source = sourceOf(sources, sibling.id);
      if (!source) return;
      const settings = recordedSettings(ctx);
      if (!settings.taskEnv) return;
      const remaining = moduleVars(ctx, sources, settings, source.id);
      const retiring = source.taskEnv(sibling.answers, ctx);
      await writeTurboConfig(
        ctx,
        generatedConfig(settings, remaining),
        generatedConfig(settings, [...remaining, ...retiring]),
      );
    },

    async revert(ctx: Ctx) {
      await ctx.deleteFile(TURBO_CONFIG_PATH);
      await ctx.bunRemove(".", ["turbo"]);

      // Only scripts still holding the exact command this module wrote: a
      // changed one is the project's own and stays.
      await ctx.patchPkg(".", (pkg) => {
        if (!pkg.scripts) return;
        for (const [name, command] of Object.entries(ROOT_SCRIPTS)) {
          if (pkg.scripts[name] === command) delete pkg.scripts[name];
        }
        swapCheckScript(pkg, LINT_AND_TYPES_CHECK, LINT_ONLY_CHECK);
      });
    },
  };
}
