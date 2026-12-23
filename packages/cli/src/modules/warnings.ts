import type { Ctx } from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, flagSpelling } from "../contract/spelling";
import {
  AGENT_RULES_MARKERS,
  AGENTS_FILE,
  AGENTS_IMPORT,
  CLAUDE_FILE,
} from "./anbase/agent-rules";
import { LINT_FIX_SCRIPT } from "./biome";
import { CLIENT_DIR, CLIENT_NEXT_CONFIG, DB_MIGRATE_SCRIPT } from "./paths";

/**
 * The codes built-in modules warn with. A third-party module calls
 * `ctx.warn` with codes of its own; these are only anbase's.
 */
export const MODULE_WARNING_CODES = [
  "EDIT_KEPT",
  "REMOVED_FILE_KEPT",
  "FILE_IN_USE",
  "FILE_NOT_COMPARED",
  "FILE_UNFORMATTED",
  "MANUAL_STEP",
  "CONFIG_LEFT_ALONE",
  "COMMENTS_DROPPED",
  "DATA_KEPT",
  "MIGRATION_REVIEW",
  "NULL_ROWS_BLOCK_MIGRATION",
  "NO_CONNECTION_POOLING",
  "NO_WORKER_BUCKET",
  "SIGNER_BUCKET_PER_ENVIRONMENT",
  "TAILWIND_SOURCE_UNRESOLVED",
  "UNSUPPORTED_VERSION",
  "ANSWER_INACTIVE",
  "PUBLIC_ROUTE",
  "FRAMING_HEADERS_REQUIRED",
  "FRAMING_PACKAGE_OUTDATED",
  "FRAMING_OWN_CSP",
  "FRAMING_SETTINGS_REVIEW",
  "PASSKEY_UNVERIFIED_EMAIL",
  "AUTH_CODE_LENGTH_DRIFT",
  "AUTH_PLUGIN_OUT_OF_RANGE",
  "AUTH_PLUGIN_VERSION_MISMATCH",
  "AUTH_CLI_OUT_OF_RANGE",
  "AUTH_CLI_FALLBACK",
  "SIGN_UP_ADMINS_ONLY",
  "TERRAFORM_IMPORT_REQUIRED",
  "TERRAFORM_REVIEW",
  "TERRAFORM_OWNER_STEP",
  "TERRAFORM_STATE_PENDING",
  "WORKFLOW_REVIEW",
  "RATE_LIMIT_PER_ISOLATE",
  "GUIDELINE_SKIPPED",
  "AGENTS_MD_LINKED",
  "AGENTS_MD_LINK_LOOP",
  "AGENTS_MD_LINK_OUTSIDE",
  "AGENTS_MD_LINK_NO_DIRECTORY",
  "AGENTS_MD_BROKEN_MARKER",
] as const;
export type ModuleWarningCode = (typeof MODULE_WARNING_CODES)[number];
export const MODULE_WARNING_CODE = {
  EDIT_KEPT: "EDIT_KEPT",
  REMOVED_FILE_KEPT: "REMOVED_FILE_KEPT",
  FILE_IN_USE: "FILE_IN_USE",
  FILE_NOT_COMPARED: "FILE_NOT_COMPARED",
  FILE_UNFORMATTED: "FILE_UNFORMATTED",
  MANUAL_STEP: "MANUAL_STEP",
  CONFIG_LEFT_ALONE: "CONFIG_LEFT_ALONE",
  COMMENTS_DROPPED: "COMMENTS_DROPPED",
  DATA_KEPT: "DATA_KEPT",
  MIGRATION_REVIEW: "MIGRATION_REVIEW",
  NULL_ROWS_BLOCK_MIGRATION: "NULL_ROWS_BLOCK_MIGRATION",
  NO_CONNECTION_POOLING: "NO_CONNECTION_POOLING",
  NO_WORKER_BUCKET: "NO_WORKER_BUCKET",
  SIGNER_BUCKET_PER_ENVIRONMENT: "SIGNER_BUCKET_PER_ENVIRONMENT",
  TAILWIND_SOURCE_UNRESOLVED: "TAILWIND_SOURCE_UNRESOLVED",
  UNSUPPORTED_VERSION: "UNSUPPORTED_VERSION",
  ANSWER_INACTIVE: "ANSWER_INACTIVE",
  PUBLIC_ROUTE: "PUBLIC_ROUTE",
  FRAMING_HEADERS_REQUIRED: "FRAMING_HEADERS_REQUIRED",
  FRAMING_PACKAGE_OUTDATED: "FRAMING_PACKAGE_OUTDATED",
  FRAMING_OWN_CSP: "FRAMING_OWN_CSP",
  FRAMING_SETTINGS_REVIEW: "FRAMING_SETTINGS_REVIEW",
  PASSKEY_UNVERIFIED_EMAIL: "PASSKEY_UNVERIFIED_EMAIL",
  AUTH_CODE_LENGTH_DRIFT: "AUTH_CODE_LENGTH_DRIFT",
  AUTH_PLUGIN_OUT_OF_RANGE: "AUTH_PLUGIN_OUT_OF_RANGE",
  AUTH_PLUGIN_VERSION_MISMATCH: "AUTH_PLUGIN_VERSION_MISMATCH",
  AUTH_CLI_OUT_OF_RANGE: "AUTH_CLI_OUT_OF_RANGE",
  AUTH_CLI_FALLBACK: "AUTH_CLI_FALLBACK",
  SIGN_UP_ADMINS_ONLY: "SIGN_UP_ADMINS_ONLY",
  TERRAFORM_IMPORT_REQUIRED: "TERRAFORM_IMPORT_REQUIRED",
  TERRAFORM_REVIEW: "TERRAFORM_REVIEW",
  TERRAFORM_OWNER_STEP: "TERRAFORM_OWNER_STEP",
  TERRAFORM_STATE_PENDING: "TERRAFORM_STATE_PENDING",
  WORKFLOW_REVIEW: "WORKFLOW_REVIEW",
  RATE_LIMIT_PER_ISOLATE: "RATE_LIMIT_PER_ISOLATE",
  GUIDELINE_SKIPPED: "GUIDELINE_SKIPPED",
  AGENTS_MD_LINKED: "AGENTS_MD_LINKED",
  AGENTS_MD_LINK_LOOP: "AGENTS_MD_LINK_LOOP",
  AGENTS_MD_LINK_OUTSIDE: "AGENTS_MD_LINK_OUTSIDE",
  AGENTS_MD_LINK_NO_DIRECTORY: "AGENTS_MD_LINK_NO_DIRECTORY",
  AGENTS_MD_BROKEN_MARKER: "AGENTS_MD_BROKEN_MARKER",
} as const satisfies { readonly [K in ModuleWarningCode]: K };

/** Built when asked, from the command, flag, script and path constants, like the error hints. */
function hintTable(): Record<ModuleWarningCode, string> {
  const forceAdd = cliLine(
    CLI_COMMAND.add,
    "<module>",
    flagSpelling(BOOLEAN_FLAG.force),
  );
  const migrate = `bun run ${DB_MIGRATE_SCRIPT}`;
  return {
    EDIT_KEPT: `Make the change the message names by hand, or move your edits aside and run ${forceAdd} to write the generated version.`,
    REMOVED_FILE_KEPT:
      "Delete the file by hand once nothing uses it; it is no longer generated.",
    FILE_IN_USE:
      "Remove what still uses the file (the message names it), then re-run the command.",
    FILE_NOT_COMPARED:
      "Fix the cause the message names, then re-run the command.",
    FILE_UNFORMATTED: `Run the project's formatter on the file, e.g. bun run ${LINT_FIX_SCRIPT}.`,
    MANUAL_STEP: "Make the change the message describes by hand.",
    CONFIG_LEFT_ALONE: `Edit the file as the message says, then re-apply with ${forceAdd}.`,
    COMMENTS_DROPPED:
      "Restore any comment you still need from version control.",
    DATA_KEPT:
      "Drop the tables or resources with a migration or terraform destroy once nothing needs them.",
    MIGRATION_REVIEW: `Review the migration the message names before ${migrate}.`,
    NULL_ROWS_BLOCK_MIGRATION: `Count and backfill the rows with a null scope before ${migrate}.`,
    NO_CONNECTION_POOLING:
      "Bind a Hyperdrive to each backend Worker environment.",
    NO_WORKER_BUCKET:
      "Name an existing R2 bucket for each backend Worker environment.",
    SIGNER_BUCKET_PER_ENVIRONMENT:
      "Set S3_BUCKET in each Worker environment to the bucket its R2 binding names.",
    TAILWIND_SOURCE_UNRESOLVED:
      "Check that the package installed (bun install), then re-run the command.",
    UNSUPPORTED_VERSION:
      "Move the dependency into the supported range the message names.",
    ANSWER_INACTIVE: `Apply the module the message names (${cliLine(CLI_COMMAND.add, "<module>")}), or clear the answer.`,
    PUBLIC_ROUTE:
      "Write canConnect in the object's class, or set durableObjectRouteAuth to an authenticated mode.",
    FRAMING_HEADERS_REQUIRED: `Send X-Frame-Options: DENY and Content-Security-Policy: frame-ancestors 'none' for the paths the message names, from ${CLIENT_NEXT_CONFIG}.`,
    FRAMING_PACKAGE_OUTDATED: `Raise the package that sends the frame headers in ${CLIENT_DIR} to the release the message names.`,
    FRAMING_OWN_CSP: `Add frame-ancestors 'none' to the Content-Security-Policy ${CLIENT_NEXT_CONFIG} sets.`,
    FRAMING_SETTINGS_REVIEW: `Check that the framing settings in ${CLIENT_NEXT_CONFIG} still deny framing for the paths the message names.`,
    AUTH_CODE_LENGTH_DRIFT:
      "Set the code length the message names in each file it names, so the server and the client agree.",
    AUTH_PLUGIN_OUT_OF_RANGE:
      "Move better-auth into the range the message names with the bun add it gives.",
    AUTH_PLUGIN_VERSION_MISMATCH:
      "Run the bun add the message gives, so better-auth and its plugins are one version.",
    AUTH_CLI_OUT_OF_RANGE:
      "Move better-auth into the range the message names with the bun add it gives, then regenerate the auth schema.",
    AUTH_CLI_FALLBACK:
      "Review the generated auth schema; once the registry serves the auth CLI at the installed better-auth version (bun info names it), regenerate the schema with it.",
    PASSKEY_UNVERIFIED_EMAIL:
      "Keep a verified email required for passkeys, or require email verification for password sign-up.",
    SIGN_UP_ADMINS_ONLY:
      "Turn on organization invitations, or add allowSignUp to the auth extension file, if anyone but admins should sign up.",
    TERRAFORM_IMPORT_REQUIRED:
      "Import the resources the message names before the next terraform apply.",
    TERRAFORM_REVIEW: "Read each root's terraform plan before applying it.",
    TERRAFORM_OWNER_STEP:
      "Take the step the message names before the next terraform apply.",
    TERRAFORM_STATE_PENDING:
      "Run each root's terraform apply before removing the module.",
    WORKFLOW_REVIEW:
      "Review the generated workflows and the setup script before the next push.",
    RATE_LIMIT_PER_ISOLATE: `Keep the counts in the database: ${cliLine(CLI_COMMAND.upgrade, "rate-limit", "--answer", "rate-limit.storage=database", "--apply")}.`,
    GUIDELINE_SKIPPED: `Fix the guideline file the message names: remove its ${AGENT_RULES_MARKERS.begin} or ${AGENT_RULES_MARKERS.end} marker, or replace a link that leads outside the guidelines directory with the file itself.`,
    AGENTS_MD_LINKED: `Nothing to do while the link stays: ${CLAUDE_FILE} and ${AGENTS_FILE} are linked together, and only the real file behind them is refreshed, with no ${AGENTS_IMPORT} import (the file would import itself). To keep two files, with ${CLAUDE_FILE} importing ${AGENTS_FILE}, replace the link with a file.`,
    AGENTS_MD_LINK_LOOP: `Replace the link loop the message names with a plain ${AGENTS_FILE} or ${CLAUDE_FILE}, then re-run the command.`,
    AGENTS_MD_LINK_OUTSIDE:
      "Replace the link the message names with a file inside the project, then re-run the command. Keeping the link means keeping anbase's block in the file it leads to by hand, and the module cannot be removed while it stays.",
    AGENTS_MD_LINK_NO_DIRECTORY:
      "Create the directory the link leads into, or replace the link with a file, then re-run the command.",
    AGENTS_MD_BROKEN_MARKER: `Restore ${AGENT_RULES_MARKERS.end} after ${AGENT_RULES_MARKERS.begin} in the file the message names, or delete the begin marker, then re-run the command.`,
  };
}

/** The next action for a built-in warning, carried in the JSON result. */
export function moduleWarningHint(code: ModuleWarningCode): string {
  return hintTable()[code];
}

/** Every built-in warning hint, for the check that each names only commands and flags that exist. */
export function moduleWarningHints(): Readonly<
  Record<ModuleWarningCode, string>
> {
  return hintTable();
}

/**
 * Records a built-in warning: logged as before, and listed in the command's
 * JSON result. `hint` replaces the code's own when the site knows the exact
 * command.
 */
export function warn(
  target: Pick<Ctx, "warn">,
  code: ModuleWarningCode,
  message: string,
  hint: string = moduleWarningHint(code),
): void {
  target.warn({ code, message, hint });
}
