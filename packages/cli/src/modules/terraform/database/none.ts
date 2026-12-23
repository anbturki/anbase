import { NO_PARTS } from "../parts";
import type { DatabaseAdapter } from "./database-port";

/** The database lives outside this tree: no project, no role, nothing for a pooler to reach. */
export const noDatabase: DatabaseAdapter = {
  summary: "no database",
  parts: [],
  providers: {},
  regionTargets: {},
  moduleOf: (part) => part,
  destroyable: () => false,
  retained: () => NO_PARTS,
  tfEnvironment: () => [],
  importTarget: (_plan, _environment, part) => {
    throw new Error(`terraform: no part ${part} to import.`);
  },
  environmentRoot: () => ({
    parts: NO_PARTS,
    rendered: [],
    origin: undefined,
    warnings: [],
  }),
  modules: () => new Map(),
};
