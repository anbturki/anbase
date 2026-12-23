import { WORKSPACE_MANAGER, type WorkspaceManager } from "@anbase/scaffold";
import type { CommandRunner } from "../run";
import { bunWorkspaceManager } from "./adapters/bun";
import type { WorkspaceManagerPort } from "./port";

export type {
  Declaration,
  Dependent,
  DetachRequest,
  InstalledPackage,
  WorkspaceManagerPort,
} from "./port";
export { RESOLUTION_STATUS, RESOLUTION_STATUSES } from "./port";

export function createWorkspaceManager(
  kind: WorkspaceManager,
  cwd: string,
  run: CommandRunner,
): WorkspaceManagerPort {
  switch (kind) {
    case WORKSPACE_MANAGER.bun:
      return bunWorkspaceManager(cwd, run);
  }
}
