import type { ModuleWarningCode } from "../warnings";

/** Removing the anbase module needs AGENTS.md and CLAUDE.md reachable, or its block could stay behind with nothing left to remove it. */
export class AgentFilesUnreachableError extends Error {
  constructor(
    readonly code: ModuleWarningCode,
    message: string,
  ) {
    super(message);
    this.name = "AgentFilesUnreachableError";
  }
}
