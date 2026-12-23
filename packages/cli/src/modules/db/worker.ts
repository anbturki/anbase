import type { Answers, Ctx } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import type { BuiltInModuleId } from "../../module-ids";
import { upgradeAnswerLine } from "../answer-flag";
import type { BackendWorkerContribution } from "../backend-workers/contributions";
import { replaceGenerated } from "../generated";
import {
  BACKEND_DIR,
  DATABASE_URL_ENV,
  DB_DIR,
  dbPackage,
  workspaceSpec,
} from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  BINDING_NAME_FORMAT,
  BINDING_NAME_PATTERN,
  backendWorkerEnvironments,
  bindingPlacement,
  checkEnvironments,
  dropReleasedBinding,
  HYPERDRIVE_FIELD,
  isEmpty,
  type PerEnvironment,
  type PlacementKeys,
  parsePerEnvironment,
  perEnvironmentFormat,
  perEnvironmentPattern,
  valueFor,
  WORKER_ENV_IMPORT,
  type WorkerBindings,
  workerBinding,
} from "../workers";
import type { DbAnswers } from "./index";
import { resolveNoticeLogLevel } from "./notice-answers";
import { DB_RUNTIME, type DbRuntime, switchDbIndex } from "./seeded";
import {
  dbClient,
  dbClientBeforeNotice,
  RUN_WITH_DATABASE,
  workerDbClient,
  workerDbClientBeforeNotice,
} from "./sources";

const CLIENT_PATH = `${DB_DIR}/src/client.ts`;
const INDEX_PATH = `${DB_DIR}/src/index.ts`;

const HYPERDRIVE_DEFAULTS = {
  hyperdriveBinding: "HYPERDRIVE",
  hyperdriveIds: "",
} as const;

export const DB_MODULE_ID = "db" as const satisfies BuiltInModuleId;

/** The answer naming the Hyperdrive configuration each backend Worker target binds. */
export const HYPERDRIVE_IDS_ANSWER =
  "hyperdriveIds" as const satisfies keyof typeof HYPERDRIVE_DEFAULTS;

// `wrangler hyperdrive create` prints the id as 32 lowercase hex digits.
const HYPERDRIVE_ID = "[0-9a-f]{32}";

const HYPERDRIVE_IDS_PATTERN = perEnvironmentPattern(HYPERDRIVE_ID);
const HYPERDRIVE_IDS_FORMAT = perEnvironmentFormat("32-hex Hyperdrive id");

// wrangler dev reads it from its own process env (wrangler-dist/cli.js
// applyHyperdriveEnvVars), which dev:worker's --env-file fills from the root .env.
const LOCAL_CONNECTION_PREFIX =
  "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_";

// wrangler expands .env values with dotenv-expand (loadDotEnv), so the local
// credential stays written once, in DATABASE_URL.
const LOCAL_CONNECTION_VALUE = `\${${DATABASE_URL_ENV}}`;

const CONNECTION_BINDING_TYPE = "{ readonly connectionString: string }";

export const hyperdriveAnswerSpecs: AnswerSpecs = {
  hyperdriveBinding: {
    kind: "text",
    pattern: BINDING_NAME_PATTERN,
    format: BINDING_NAME_FORMAT,
    description: `Name of the Hyperdrive binding on the backend Worker (default: ${HYPERDRIVE_DEFAULTS.hyperdriveBinding}).`,
    default: HYPERDRIVE_DEFAULTS.hyperdriveBinding,
  },
  hyperdriveIds: {
    kind: "text",
    pattern: HYPERDRIVE_IDS_PATTERN,
    format: HYPERDRIVE_IDS_FORMAT,
    description:
      "Hyperdrive configurations the backend Worker binds, <env>:<id> per backend-workers environment plus an optional bare <id> for the top-level Worker; without any, each request connects straight to DATABASE_URL (default: none).",
    default: HYPERDRIVE_DEFAULTS.hyperdriveIds,
  },
};

interface HyperdrivePlan {
  readonly binding: string;
  readonly ids: PerEnvironment;
}

function resolveHyperdrive(answers: Answers): HyperdrivePlan {
  const binding =
    answers.hyperdriveBinding ?? HYPERDRIVE_DEFAULTS.hyperdriveBinding;
  if (typeof binding !== "string" || !BINDING_NAME_PATTERN.test(binding)) {
    throw new Error(
      `db: hyperdriveBinding must be ${BINDING_NAME_FORMAT}, not ${String(binding)}.`,
    );
  }
  const ids = parsePerEnvironment(
    "db: hyperdriveIds",
    answers.hyperdriveIds,
    HYPERDRIVE_IDS_PATTERN,
    HYPERDRIVE_IDS_FORMAT,
  );
  return { binding, ids };
}

/** Throws on an invalid answer, and on ids that do not match backend-workers' environments. */
export function checkHyperdriveAnswers(ctx: Ctx, answers: Answers): void {
  const plan = resolveHyperdrive(answers);
  const environments = backendWorkerEnvironments(ctx);
  if (environments === undefined) return;
  checkEnvironments("db: hyperdriveIds", plan.ids, environments);
}

function bindings(
  answers: Answers,
  environment: string | undefined,
): WorkerBindings {
  const plan = resolveHyperdrive(answers);
  const id = valueFor("db: hyperdriveIds", plan.ids, environment);
  if (id === undefined) return {};
  return { hyperdrive: [{ binding: plan.binding, id }] };
}

const HYPERDRIVE_PLACEMENT = {
  binding: "hyperdriveBinding" satisfies keyof typeof HYPERDRIVE_DEFAULTS,
  defaultBinding: HYPERDRIVE_DEFAULTS.hyperdriveBinding,
  values: HYPERDRIVE_IDS_ANSWER,
} as const satisfies PlacementKeys;

/**
 * Removes the hyperdrive entry the `recorded` answers wrote where `next`
 * no longer writes it; entries under any other binding are the project's.
 */
export async function dropReleasedHyperdrive(
  ctx: Ctx,
  recorded: Answers,
  next: Answers = {},
): Promise<void> {
  await dropReleasedBinding(
    ctx,
    DB_MODULE_ID,
    HYPERDRIVE_FIELD,
    bindingPlacement(recorded, HYPERDRIVE_PLACEMENT),
    bindingPlacement(next, HYPERDRIVE_PLACEMENT),
  );
}

// Environments are validated to cover every Worker but the top level, which
// may run unbound and so connect to DATABASE_URL.
function bindingType(plan: HyperdrivePlan): string {
  if (plan.ids.topLevel === undefined) {
    return `${CONNECTION_BINDING_TYPE} | undefined`;
  }
  return CONNECTION_BINDING_TYPE;
}

export const dbWorkerContribution: BackendWorkerContribution = {
  bindings,
  bindingTypes(answers) {
    const plan = resolveHyperdrive(answers);
    if (isEmpty(plan.ids)) return { fields: {} };
    return { fields: { [plan.binding]: bindingType(plan) } };
  },
  around(answers, scope) {
    const plan = resolveHyperdrive(answers);
    const database = { from: dbPackage(scope), named: [RUN_WITH_DATABASE] };
    if (isEmpty(plan.ids)) {
      return {
        imports: [database],
        layer: `(next) => ${RUN_WITH_DATABASE}(next)`,
      };
    }
    return {
      imports: [database, WORKER_ENV_IMPORT],
      layer: `(next) => ${RUN_WITH_DATABASE}(next, ${workerBinding(plan.binding)})`,
    };
  },
};

function localConnectionKey(answers: Answers): string {
  return `${LOCAL_CONNECTION_PREFIX}${resolveHyperdrive(answers).binding}`;
}

type ClientPair = Readonly<Record<DbRuntime, string>>;

// Newest first. A client from before notice logging switches to that
// generation's counterpart: its project may not have the packages the
// current one imports until `anbase upgrade` installs them.
function clientGenerations(
  ctx: Ctx,
  answers: Answers,
): readonly [ClientPair, ...ClientPair[]] {
  const level = resolveNoticeLogLevel(answers);
  return [
    {
      bun: dbClient(ctx.scope, level),
      worker: workerDbClient(ctx.scope, level),
    },
    {
      bun: dbClientBeforeNotice(ctx.scope),
      worker: workerDbClientBeforeNotice(ctx.scope),
    },
  ];
}

async function switchClient(
  ctx: Ctx,
  answers: Answers,
  from: DbRuntime,
  to: DbRuntime,
): Promise<void> {
  const generations = clientGenerations(ctx, answers);
  const current = (await ctx.exists(CLIENT_PATH))
    ? await ctx.read(CLIENT_PATH)
    : undefined;
  const pair =
    generations.find(
      (each) => each[from] === current || each[to] === current,
    ) ?? generations[0];
  await replaceGenerated(ctx, CLIENT_PATH, pair[from], pair[to]);
}

/** Switches packages/db to one client per Worker request, while its files are still as generated. */
export async function wireWorker(ctx: Ctx, answers: Answers): Promise<void> {
  checkHyperdriveAnswers(ctx, answers);
  await switchClient(ctx, answers, DB_RUNTIME.bun, DB_RUNTIME.worker);
  await switchDbIndex(ctx, INDEX_PATH, answers, DB_RUNTIME.worker);
  await ctx.bunAdd(BACKEND_DIR, [workspaceSpec(dbPackage(ctx.scope))]);
  if (isEmpty(resolveHyperdrive(answers).ids)) {
    const bindsHyperdrive = upgradeAnswerLine<DbAnswers>(
      DB_MODULE_ID,
      "hyperdriveIds",
      "<env>:<id>",
    );
    warn(
      ctx,
      MODULE_WARNING_CODE.NO_CONNECTION_POOLING,
      `db: no hyperdriveIds, so every backend Worker request opens its own Postgres connection to ${DATABASE_URL_ENV}, with no pooling. Bind Hyperdrive with ${bindsHyperdrive}.`,
      `Bind Hyperdrive with ${bindsHyperdrive}.`,
    );
    return;
  }
  await ctx.addEnv({
    [localConnectionKey(answers)]: {
      description:
        "Postgres wrangler dev connects the Hyperdrive binding to, read by dev:worker",
      value: LOCAL_CONNECTION_VALUE,
    },
  });
}

// The backend keeps its dependency on the db package: another module may import it too.
export async function unwireWorker(ctx: Ctx, answers: Answers): Promise<void> {
  await switchClient(ctx, answers, DB_RUNTIME.worker, DB_RUNTIME.bun);
  await switchDbIndex(ctx, INDEX_PATH, answers, DB_RUNTIME.bun);
  await ctx.removeEnv([localConnectionKey(answers)]);
}

/** On removing db itself, drops what wireWorker added outside packages/db. */
export async function removeWorkerWiring(
  ctx: Ctx,
  answers: Answers,
): Promise<void> {
  await dropReleasedHyperdrive(ctx, answers);
  await ctx.removeEnv([localConnectionKey(answers)]);
  await ctx.bunRemove(BACKEND_DIR, [dbPackage(ctx.scope)]);
}
