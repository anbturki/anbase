import type { Answers } from "@anbase/scaffold";
import { text } from "./answer-text";
import { parseR2Buckets, type R2BucketSettings } from "./bucket-answers";
import { neonNames } from "./neon-names";
import type { TerraformSettings } from "./settings";

export function neonNameSettings(
  answers: Answers,
  environments: readonly string[],
): Pick<
  TerraformSettings,
  "neonProjectName" | "neonDatabaseName" | "neonBranchName"
> {
  const names = neonNames(
    {
      neonProjectName: text(answers, "neonProjectName"),
      neonDatabaseName: text(answers, "neonDatabaseName"),
      neonBranchName: text(answers, "neonBranchName"),
    },
    environments,
  );
  return {
    neonProjectName: names.project,
    neonDatabaseName: names.database,
    neonBranchName: names.branch,
  };
}

export function r2Settings(
  answers: Answers,
  environments: readonly string[],
): R2BucketSettings {
  return parseR2Buckets(
    {
      r2Buckets: text(answers, "r2Buckets"),
      r2Cors: text(answers, "r2Cors"),
      r2CorsHeaders: text(answers, "r2CorsHeaders"),
      r2CorsExposeHeaders: text(answers, "r2CorsExposeHeaders"),
      r2CorsMaxAge: text(answers, "r2CorsMaxAge"),
      r2Lifecycle: text(answers, "r2Lifecycle"),
      r2MultipartAbortDays: text(answers, "r2MultipartAbortDays"),
    },
    environments,
  );
}
