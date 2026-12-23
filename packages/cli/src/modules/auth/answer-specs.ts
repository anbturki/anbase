import type { Ctx } from "@anbase/scaffold";
import { type AnswerSpecs, recordedBeforeFills } from "../../answers";
import { ACCESS_ANSWER_SPECS } from "./access-answers";
import { OPTION_ANSWER_SPECS } from "./answers";
import { EMAIL_LIMIT_ANSWER_SPECS } from "./email-limit";
import { EMAIL_SIGN_IN_ANSWER_SPECS } from "./email-sign-in-answers";
import { EXTENSION_ANSWER_SPECS } from "./extension-files";
import { AUTH_MODULE_ID } from "./files";
import { MCP_OAUTH_ANSWER_SPECS } from "./mcp-oauth-answers";
import { MCP_CORS_ANSWER_SPECS } from "./mcp-oauth-cors";
import { AUTH_METHODS } from "./methods";
import type { AuthAnswers } from "./module-answers";
import { PASSKEY_ANSWER_SPECS } from "./passkey-answers";
import { SCHEMA_NAME_ANSWER_SPECS } from "./schema-names";
import { SECURITY_ANSWER_SPECS } from "./security-answers";
import {
  DEFAULT_PUBLISHED_PREFIX,
  PUBLISHED_PREFIX_PATTERN,
} from "./sent-links";
import { SIGN_IN_SECRETS_ANSWER_SPECS } from "./sign-in-secrets";

export const AUTH_ANSWER_SPECS: AnswerSpecs = {
  methods: {
    kind: "choices",
    values: AUTH_METHODS,
    description: "Sign-in methods to generate (default: all).",
    default: AUTH_METHODS,
  },
  publishedPrefix: {
    kind: "text",
    pattern: PUBLISHED_PREFIX_PATTERN,
    format: "a lowercase path such as /auth",
    description: `Path prefix the web app publishes sent links under when client.sameOriginApiProxy is on (default: ${DEFAULT_PUBLISHED_PREFIX}).`,
    default: DEFAULT_PUBLISHED_PREFIX,
  },
  ...OPTION_ANSWER_SPECS,
  ...SECURITY_ANSWER_SPECS,
  ...EMAIL_SIGN_IN_ANSWER_SPECS,
  ...EMAIL_LIMIT_ANSWER_SPECS,
  ...SIGN_IN_SECRETS_ANSWER_SPECS,
  ...SCHEMA_NAME_ANSWER_SPECS,
  ...MCP_OAUTH_ANSWER_SPECS,
  ...MCP_CORS_ANSWER_SPECS,
  ...ACCESS_ANSWER_SPECS,
  ...PASSKEY_ANSWER_SPECS,
  ...EXTENSION_ANSWER_SPECS,
};

/**
 * auth's recorded answers as its recorded version rendered them: an answer
 * added since that version takes its `recordedBefore` value, not today's
 * default. Sibling hooks re-render auth files without `add`/`upgrade` filling
 * them first.
 */
export function renderedAnswers(ctx: Pick<Ctx, "manifest">): AuthAnswers {
  const recorded = ctx.manifest.modules[AUTH_MODULE_ID]?.answers ?? {};
  const fills = recordedBeforeFills(
    [{ id: AUTH_MODULE_ID, answerSpecs: AUTH_ANSWER_SPECS }],
    ctx.manifest,
  );
  const filled: AuthAnswers = { ...recorded };
  for (const fill of fills) filled[fill.key] = fill.value;
  return filled;
}
