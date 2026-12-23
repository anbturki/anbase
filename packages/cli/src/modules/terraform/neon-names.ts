import { label, list } from "./answer-text";
import { type PerEnvironment, parsePerEnvironment } from "./per-environment";

/** The names of each environment's Neon project, its database and default branch; undefined derives one. */
export interface NeonNames {
  readonly project: PerEnvironment<string | undefined>;
  readonly database: PerEnvironment<string | undefined>;
  readonly branch: PerEnvironment<string | undefined>;
}

export interface NeonNameAnswers {
  readonly neonProjectName: string;
  readonly neonDatabaseName: string;
  readonly neonBranchName: string;
}

function named(
  key: string,
  value: string,
  environments: readonly string[],
): PerEnvironment<string | undefined> {
  return parsePerEnvironment<string | undefined>(
    label(key),
    list(value),
    undefined,
    environments,
    (name) => name,
  );
}

export function neonNames(
  answers: NeonNameAnswers,
  environments: readonly string[],
): NeonNames {
  return {
    project: named("neonProjectName", answers.neonProjectName, environments),
    database: named("neonDatabaseName", answers.neonDatabaseName, environments),
    branch: named("neonBranchName", answers.neonBranchName, environments),
  };
}
