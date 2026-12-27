import { MODULE_CHANGE_KIND, type ModuleChange } from "@anbase/scaffold";
import { SETUP_SCRIPT } from "../paths";
import { CLI_PACKAGE, SETUP_CLI_MINIMUM, SETUP_COMMAND } from "./setup-script";

export const ANBASE_CHANGES: readonly ModuleChange[] = [
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.3.0",
    summary: `bun run ${SETUP_SCRIPT} readies a clone for its first run: .env, Postgres and migrations`,
    steps: [
      `At the project root, run bun add -d '${CLI_PACKAGE}@^${SETUP_CLI_MINIMUM}' unless package.json already lists ${SETUP_CLI_MINIMUM} or later: an older CLI has no setup command`,
      `In the root package.json, set scripts.${SETUP_SCRIPT} to "${SETUP_COMMAND}"`,
    ],
  },
];
