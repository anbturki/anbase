import type { StateBackendAdapter } from "./state-backend-port";

/** State in each root's own terraform.tfstate, which the generated .gitignore keeps out of git. */
export const localStateBackend: StateBackendAdapter = {
  summary: "a terraform.tfstate next to each root",
  ownBuckets: false,
  providers: {},
  regionValues: undefined,
  backendBlock: () => undefined,
  bootstrap: () => undefined,
  released: () => undefined,
  stateKeys: () => undefined,
  tfEnvironment: () => [],
};
