import type { ToolErrorInit } from "@anbase/mcp";
import { CLI_ERROR_CODE } from "../contract/codes";
import { MCP_ENV } from "./config";
import { CONFIRMATION_REFUSAL, type ConfirmationRefusal } from "./confirm";
import { MCP_TOOL } from "./tool-names";

/** Codes only the MCP server raises; every other code is the CLI's own (`anbase --help` lists them). */
export const MCP_ERROR_CODES = [
  "CONFIRMATION_REQUIRED",
  "CONFIRMATION_INVALID",
  "PATH_OUTSIDE_ROOTS",
  "CALL_TIMED_OUT",
] as const;
export type McpErrorCode = (typeof MCP_ERROR_CODES)[number];
export const MCP_ERROR_CODE = {
  CONFIRMATION_REQUIRED: "CONFIRMATION_REQUIRED",
  CONFIRMATION_INVALID: "CONFIRMATION_INVALID",
  PATH_OUTSIDE_ROOTS: "PATH_OUTSIDE_ROOTS",
  CALL_TIMED_OUT: "CALL_TIMED_OUT",
} as const satisfies Record<McpErrorCode, McpErrorCode>;

/** A refusal the server raises; a refused confirmation also says why, from `CONFIRMATION_REFUSALS`. */
export interface McpRefusal extends ToolErrorInit {
  reason?: ConfirmationRefusal;
}

export function outsideRoots(
  argument: string,
  path: string,
  roots: readonly string[],
): ToolErrorInit {
  return {
    code: MCP_ERROR_CODE.PATH_OUTSIDE_ROOTS,
    message: `${argument} ${path} is outside the directories this server may act in: ${roots.join(", ")}.`,
    hint: `Pass a directory inside one of them, or start the server with ${MCP_ENV.roots} naming the directory.`,
  };
}

export function outsideProject(path: string, project: string): ToolErrorInit {
  return {
    code: CLI_ERROR_CODE.PATH_OUTSIDE_PROJECT,
    message: `${path} leads outside the project at ${project}.`,
    hint: "Pass a path inside the project, relative to its root.",
  };
}

export function confirmationRequired(
  tool: string,
): Omit<ToolErrorInit, "next"> {
  return {
    code: MCP_ERROR_CODE.CONFIRMATION_REQUIRED,
    message: `${tool} changes the project. data holds the plan for these arguments; nothing was changed.`,
    hint: "Review data, then call the tool in next, which carries a token bound to these exact arguments and this plan.",
  };
}

const REFUSAL_MESSAGE: Readonly<Record<ConfirmationRefusal, string>> = {
  [CONFIRMATION_REFUSAL.malformed]:
    "The confirm token is not one this server issued.",
  [CONFIRMATION_REFUSAL.expired]: "The confirm token has expired.",
  [CONFIRMATION_REFUSAL.mismatch]:
    "The confirm token was issued for other arguments, another project, a different plan or an earlier server process.",
  [CONFIRMATION_REFUSAL.reused]: "The confirm token has already been used.",
};

export function confirmationInvalid(
  refusal: ConfirmationRefusal,
): Omit<McpRefusal, "next"> {
  return {
    code: MCP_ERROR_CODE.CONFIRMATION_INVALID,
    reason: refusal,
    message: `${REFUSAL_MESSAGE[refusal]} Nothing was changed.`,
    hint: "data holds the current plan: review it, then call the tool in next with its fresh token.",
  };
}

export function callTimedOut(seconds: number): McpRefusal {
  return {
    code: MCP_ERROR_CODE.CALL_TIMED_OUT,
    message: `The call ran past ${seconds}s (waiting for its turn included); the commands it started were stopped.`,
    hint: `Check the project with ${MCP_TOOL.doctor}, then call again, or raise ${MCP_ENV.maxCallSeconds}.`,
  };
}

export function callCancelled(): McpRefusal {
  return {
    code: CLI_ERROR_CODE.CANCELLED,
    message:
      "The client cancelled the call; the commands it started were stopped.",
  };
}

/** A module operation asked for something the server does not let module tools do. */
export function moduleRefused(message: string): McpRefusal {
  return { code: CLI_ERROR_CODE.MODULE_INVALID, message };
}
