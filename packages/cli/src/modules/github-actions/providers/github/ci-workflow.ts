import { DB_MIGRATE_SCRIPT } from "../../../db";
import { type CheckScript, JOB } from "../../constants";
import type { CiDatabase, CiPlan } from "../../plan";
import {
  checkout,
  expression,
  installSteps,
  job,
  NO_PERMISSIONS,
  repositoryPath,
  workflowDefaults,
} from "./steps";
import { syncCheckStep } from "./sync-script";
import { map, type YamlMap, yamlDocument } from "./yaml";

const ACTIONLINT_VERSION_ENV = "ACTIONLINT_VERSION";

/** Picks the archive and checksum for the runner's architecture, or fails naming it. */
function actionlintArchCase(
  pin: NonNullable<CiPlan["checks"]["actionlint"]>,
): string {
  const cases = Object.entries(pin.archives).map(
    ([runnerArch, archive]) =>
      `  ${runnerArch}) arch=${archive.arch} sha256=${archive.sha256} ;;`,
  );
  return `if [[ "$RUNNER_OS" != Linux ]]; then
  echo "::error::actionlint is pinned for Linux runners, not $RUNNER_OS"
  exit 1
fi
case "$RUNNER_ARCH" in
${cases.join("\n")}
  *)
    echo "::error::actionlint has no pinned build for $RUNNER_ARCH"
    exit 1
    ;;
esac`;
}

function actionlintJob(plan: CiPlan): YamlMap | undefined {
  const pin = plan.checks.actionlint;
  if (pin === undefined) return undefined;
  return job(
    plan.jobs.actionlint,
    {},
    {
      env: map({ [ACTIONLINT_VERSION_ENV]: pin.version }),
      steps: [
        checkout(),
        map({
          name: "Install actionlint",
          run: `${actionlintArchCase(pin)}
archive="actionlint_\${${ACTIONLINT_VERSION_ENV}}_linux_\${arch}.tar.gz"
curl -fsSL -o "$RUNNER_TEMP/$archive" "https://github.com/rhysd/actionlint/releases/download/v\${${ACTIONLINT_VERSION_ENV}}/$archive"
echo "$sha256  $RUNNER_TEMP/$archive" | sha256sum -c -
tar -xzf "$RUNNER_TEMP/$archive" -C "$RUNNER_TEMP" actionlint
`,
        }),
        map({ name: "actionlint", run: '"$RUNNER_TEMP/actionlint" -color' }),
      ],
    },
  );
}

const HEALTH_OPTIONS = {
  interval: "2s",
  timeout: "5s",
  retries: 15,
} as const;

function postgresService(database: CiDatabase): YamlMap {
  return map({
    image: database.image,
    env: map({
      POSTGRES_USER: database.user,
      POSTGRES_PASSWORD: database.password,
      POSTGRES_DB: database.database,
    }),
    ports: [`${database.port}:${database.port}`],
    options: [
      `--health-cmd "pg_isready -U ${database.user}"`,
      `--health-interval ${HEALTH_OPTIONS.interval}`,
      `--health-timeout ${HEALTH_OPTIONS.timeout}`,
      `--health-retries ${HEALTH_OPTIONS.retries}`,
    ].join(" "),
  });
}

function checkStep(script: CheckScript): YamlMap {
  return map({ run: `bun run ${script}` });
}

const APP_ROLE_ENV = "APP_ROLE";

function databaseSteps(
  database: CiDatabase,
  projectPath: string | undefined,
): YamlMap[] {
  const steps = [
    map({
      name: "Migrate",
      "working-directory": repositoryPath(projectPath, database.dir),
      run: `bun run ${DB_MIGRATE_SCRIPT}`,
    }),
  ];
  const appRole = database.appRole;
  if (appRole === undefined) return steps;
  steps.push(
    map(
      {
        name: "Give the app role a login",
        env: map({ [APP_ROLE_ENV]: appRole.role }),
        run: `psql "$${database.ownerUrlEnv}" -v ON_ERROR_STOP=1 -v role="$${APP_ROLE_ENV}" -v password="$${appRole.passwordEnv}" <<'SQL'
ALTER ROLE :"role" LOGIN PASSWORD :'password';
SQL
`,
      },
      {
        lead: "The grant migration creates the role without a login; the tests connect as it, as the runtime does.",
      },
    ),
  );
  return steps;
}

function checksJob(plan: CiPlan): YamlMap {
  const { database, before, after } = plan.checks;
  const steps = [...installSteps(plan), ...before.map(checkStep)];
  if (database !== undefined) {
    steps.push(...databaseSteps(database, plan.settings.projectPath));
  }
  steps.push(...after.map(checkStep));
  const sync = syncCheckStep(plan);
  if (sync !== undefined) steps.push(sync);
  return job(
    plan.jobs.checks,
    {},
    {
      concurrency: map({
        group: `${plan.settings.fileNames.ci}-${JOB.checks}-${expression("github.ref")}`,
        "cancel-in-progress": expression("github.event_name == 'pull_request'"),
      }),
      services:
        database === undefined
          ? undefined
          : map({ postgres: postgresService(database) }),
      env: Object.keys(plan.checks.env).length
        ? map(plan.checks.env)
        : undefined,
      steps,
    },
  );
}

/** Called by the deploy workflow; null is a trigger with no inputs. */
function callTrigger(plan: CiPlan): null | undefined {
  return plan.deploy === undefined ? undefined : null;
}

export function ciWorkflow(plan: CiPlan): string {
  const branches = plan.ciPushBranches;
  return yamlDocument(
    map(
      {
        name: plan.settings.fileNames.ci,
        on: map({
          pull_request: null,
          push: branches.length ? map({ branches }) : undefined,
          workflow_call: callTrigger(plan),
        }),
        permissions: NO_PERMISSIONS,
        defaults: workflowDefaults(plan),
        jobs: map(
          {
            [JOB.actionlint]: actionlintJob(plan),
            [JOB.checks]: checksJob(plan),
          },
          { spaced: true },
        ),
      },
      { spaced: true },
    ),
  );
}
