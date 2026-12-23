import { GUARDED_OUTCOME, GUARDED_OUTCOMES } from "../run-guarded";

/** How one tool call ended, as `onCall` reports it. */
export const MCP_CALL_OUTCOMES = [...GUARDED_OUTCOMES, "too_large"] as const;
export type McpCallOutcome = (typeof MCP_CALL_OUTCOMES)[number];
export const MCP_CALL_OUTCOME = {
  ...GUARDED_OUTCOME,
  too_large: "too_large",
} as const satisfies Record<McpCallOutcome, McpCallOutcome>;

/** The code a caller sees when a result is over `maxResultBytes`. */
export const RESULT_TOO_LARGE_CODE = "RESULT_TOO_LARGE";
