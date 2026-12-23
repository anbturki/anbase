import { join } from "node:path";
import {
  RESOURCE_OPERATION,
  type ResourceOperation,
  ROUTE_GUARD,
  ROUTE_GUARDS,
  type RouteGuard,
} from "@anbase/resource/constants";
import { DRY_RUN_CHANGE } from "@anbase/scaffold";
import { colors } from "../colors";
import { DETAIL_LEVEL } from "../commands/flags";
import type { CliNextStep } from "../contract/cli-error";
import { nextStepIn } from "../contract/next-step";
import { WARN_LABEL } from "../contract/spelling";
import { BIOME_FILE_MODES, BIOME_PACKAGE } from "../formatter";
import {
  RESOURCE_ANSWER_KEYS,
  RESOURCE_GENERATOR_ID,
} from "../generators/resource/answers";
import { BACKEND_TEST_SCRIPT } from "../generators/resource/apply";
import type { ResourcePlan } from "../generators/resource/plan";
import {
  BACKEND_DIR,
  DB_DIR,
  DB_GENERATE_SCRIPT,
  DB_MIGRATE_SCRIPT,
} from "../modules/paths";
import { detailLevelOf } from "./detail";
import type { DryRunFileData } from "./dry-run";
import type { ResourceGenerateData } from "./generate";
import type { WarningData } from "./plan-parts";

const DB_GENERATE = `bun run ${DB_GENERATE_SCRIPT}`;
const DB_MIGRATE = `bun run ${DB_MIGRATE_SCRIPT}`;
const BACKEND_TEST = `bun run ${BACKEND_TEST_SCRIPT.name}`;
const CHANGE_WIDTH = Math.max(
  DRY_RUN_CHANGE.create.length,
  DRY_RUN_CHANGE.update.length,
);

function created(plan: ResourcePlan) {
  return [...plan.files, ...plan.shared];
}

function fileData(plan: ResourcePlan): DryRunFileData[] {
  const writes = created(plan).map((file) => ({
    path: file.path,
    change: DRY_RUN_CHANGE.create,
  }));
  const edits = plan.edits.map((edit) => ({
    path: edit.path,
    change: DRY_RUN_CHANGE.update,
  }));
  return [...writes, ...edits];
}

/** Every path a write formats: the files it creates and the barrels it edits. */
export function formattedPaths(plan: ResourcePlan): string[] {
  return fileData(plan).map((file) => file.path);
}

/** The plan as --json returns it; file bodies only with `--detail full`. */
export function resourcePlanData(
  plan: ResourcePlan,
  detail: string | undefined,
): ResourceGenerateData {
  const full = detailLevelOf(detail) === DETAIL_LEVEL.full;
  const contents = full
    ? created(plan).map(({ path, content }) => ({ path, content }))
    : undefined;
  const installs = plan.installs.length
    ? [{ workspace: BACKEND_DIR, specs: plan.installs }]
    : [];
  return {
    resource: plan.context.resource.name,
    files: fileData(plan),
    installs,
    commands: [
      {
        workspace: ".",
        cmd: "bunx",
        args: [
          BIOME_PACKAGE,
          BIOME_FILE_MODES.check,
          "--write",
          ...formattedPaths(plan),
        ],
      },
    ],
    answers: { ...plan.context.resource.answers },
    contents,
    warnings: resourceWarnings(plan),
  };
}

/** The code of the warning an unscoped resource with session-guarded writes carries. */
export const RESOURCE_SHARED_ROWS = "RESOURCE_SHARED_ROWS";

const WRITES: readonly ResourceOperation[] = [
  RESOURCE_OPERATION.update,
  RESOURCE_OPERATION.delete,
];

const CALLERS = {
  [ROUTE_GUARD.session]: "any signed-in caller",
  [ROUTE_GUARD.public]: "anyone, signed in or not,",
} as const satisfies Record<RouteGuard, string>;

/** Who can change every row of an unscoped resource, by the guard on each write: said before anything is written. */
export function resourceWarnings(plan: ResourcePlan): WarningData[] {
  const { resource } = plan.context;
  if (resource.scopeKey !== undefined) return [];
  const writes = WRITES.filter((op) =>
    resource.answers.operations.includes(op),
  );
  const who = ROUTE_GUARDS.flatMap((guard) => {
    const ops = writes.filter((op) => resource.guards[op] === guard);
    return ops.length ? [`${CALLERS[guard]} can ${ops.join(" and ")}`] : [];
  });
  if (!who.length) return [];
  return [
    {
      code: RESOURCE_SHARED_ROWS,
      message: `${resource.name} has no scope, so ${who.join(", and ")} every row.`,
      hint: `Give it ${RESOURCE_GENERATOR_ID}.${RESOURCE_ANSWER_KEYS.scope}=<column>, or refuse in a beforeUpdate/beforeDelete hook, when rows belong to someone.`,
    },
  ];
}

/** What to run once the files are written: the migration, then the tests. */
export function resourceNextSteps(
  cwd: string,
  plan: ResourcePlan,
): CliNextStep[] {
  const db = join(cwd, DB_DIR);
  const steps = [
    nextStepIn(db, {
      command: DB_GENERATE,
      when: "to write the table's migration",
    }),
    nextStepIn(db, { command: DB_MIGRATE, when: "to create the table" }),
  ];
  if (plan.context.resource.tests.length) {
    steps.push(
      nextStepIn(join(cwd, BACKEND_DIR), {
        command: BACKEND_TEST,
        when: "to run the generated tests",
      }),
    );
  }
  return steps;
}

export function printResourcePlan(plan: ResourcePlan, dryRun: boolean): void {
  const label = dryRun ? colors.cyan("dry run") : colors.green("Done.");
  const verb = dryRun ? "would write" : "wrote";
  console.log(label, `${verb} resource ${plan.context.resource.name}:`);
  for (const file of fileData(plan)) {
    console.log(`  ${file.change.padEnd(CHANGE_WIDTH)}  ${file.path}`);
  }
  for (const spec of plan.installs) {
    console.log(`  install ${BACKEND_DIR}: ${spec}`);
  }
  for (const warning of resourceWarnings(plan)) {
    console.log(colors.yellow(WARN_LABEL), warning.message);
  }
}
