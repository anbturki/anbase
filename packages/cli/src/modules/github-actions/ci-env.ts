import { AnswerError } from "../../answers";
import { auditCiTestValues } from "../audit/ci-test-values";
import type { CiTestValues } from "../ci-test-values";
import { TURBO_TASK } from "../turborepo/contributions";
import { resolveTurboSettings } from "../turborepo/settings";
import type { CiDatabase } from "./plan-types";
import { label } from "./refs";
import type { ActionsSettings } from "./settings";
import { isObserved, type SiblingAnswers } from "./siblings";

/** Each module that has ci test values; github-actions observes every one. */
export const CI_TEST_VALUE_SOURCES: readonly CiTestValues[] = [
  auditCiTestValues,
];

function moduleTestValues(siblings: SiblingAnswers): Record<string, string> {
  const values: Record<string, string> = {};
  for (const source of CI_TEST_VALUE_SOURCES) {
    const answers = isObserved(source.moduleId)
      ? siblings[source.moduleId]
      : undefined;
    if (answers !== undefined) Object.assign(values, source.values(answers));
  }
  return values;
}

const CHECK_TASKS: readonly string[] = [TURBO_TASK.test, TURBO_TASK.build];
const WILDCARD = /[*!]/;
// A runner sets these itself
// (docs.github.com/en/actions/reference/workflows-and-actions/variables).
const RUNNER_SET = /^(?:CI|GITHUB_\w*|RUNNER_\w*)$/;

// turbo passes a task only the variables turbo.json declares; these are the
// project's own, as turborepo reads its answers, which only the project can give a value.
function projectVariables(siblings: SiblingAnswers): string[] {
  const turborepo = siblings.turborepo;
  if (turborepo === undefined) return [];
  const settings = resolveTurboSettings(turborepo);
  const checked = settings.projectEnv
    .filter((declaration) =>
      declaration.tasks.some((task) => CHECK_TASKS.includes(task)),
    )
    .map((declaration) => declaration.name);
  const names = [
    ...settings.globalEnv,
    ...settings.globalPassThroughEnv,
    ...checked,
  ];
  const own = names.filter(
    (name) => !WILDCARD.test(name) && !RUNNER_SET.test(name),
  );
  return [...new Set(own)];
}

export interface CiEnv {
  readonly env: Readonly<Record<string, string>>;
  readonly warnings: readonly string[];
}

/** The checks job's environment: the database's, the modules' test values, then the ciEnv answer. */
export function ciEnv(
  settings: ActionsSettings,
  siblings: SiblingAnswers,
  database: CiDatabase | undefined,
): CiEnv {
  const databaseEnv = database?.env ?? {};
  const taken = [...settings.ciEnv.keys()].find((name) => name in databaseEnv);
  if (taken !== undefined) {
    throw new AnswerError(
      `${label("ciEnv")} sets ${taken}, which ci sets itself to reach its Postgres service; drop it.`,
    );
  }
  const env: Record<string, string> = {
    ...databaseEnv,
    ...moduleTestValues(siblings),
    ...Object.fromEntries(settings.ciEnv),
  };
  const unset = projectVariables(siblings).filter((name) => !(name in env));
  const warnings = unset.map(
    (name) =>
      `${label("ciEnv")} gives ${name} no value, which turborepo passes to test or build; ci runs them with it unset. Give it a test value with --answer github-actions.ciEnv=${name}:<value>.`,
  );
  return { env, warnings };
}
