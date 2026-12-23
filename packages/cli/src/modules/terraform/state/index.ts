import type { StateBackend } from "../constants";
import { localStateBackend } from "./local";
import { r2StateBackend } from "./r2";
import { s3StateBackend } from "./s3";
import type { StateBackendAdapter } from "./state-backend-port";

export type { StateBackendAdapter } from "./state-backend-port";

export const STATE_BACKEND_ADAPTERS: Readonly<
  Record<StateBackend, StateBackendAdapter>
> = {
  r2: r2StateBackend,
  s3: s3StateBackend,
  local: localStateBackend,
};
