import { BOOLEAN_FLAG } from "../../argv";
import { MCP_ERROR_CODE } from "../errors";

/** The switch that makes a command a preview. */
export const DRY_RUN = [BOOLEAN_FLAG.dryRun] as const;

/** A tool that always needs a confirm token. */
export const ALWAYS = (): boolean => true;

/** How a confirm-gated tool is used, in each such tool's description. */
export const PLAN_FIRST = `Call it without confirm first: it returns the plan with code ${MCP_ERROR_CODE.CONFIRMATION_REQUIRED} and a next step carrying the token; call it again with that token to apply.`;
