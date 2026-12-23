import type { Answers } from "@anbase/scaffold";
import type { BuiltInModuleId } from "../module-ids";

/**
 * Values a CI job sets for variables a module's generated code refuses to
 * load without. They are written into a workflow, so each is a public test
 * value, never a secret.
 */
export interface CiTestValues {
  readonly moduleId: BuiltInModuleId;
  values(answers: Answers): Readonly<Record<string, string>>;
}
