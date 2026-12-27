import { MODULE_CHANGE_KIND, type ModuleChange } from "@anbase/scaffold";
import { LINT_AND_TYPES_CHECK } from "../check-script";

export const TURBOREPO_CHANGES: readonly ModuleChange[] = [
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.4.0",
    summary:
      "The root check script runs the typecheck after the lint, so a type error fails bun run check",
    steps: [
      `In the root package.json, set scripts.check to "${LINT_AND_TYPES_CHECK}"`,
    ],
  },
];
