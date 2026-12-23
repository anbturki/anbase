import type { Ctx } from "@anbase/scaffold";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { CLIENT_AUTH_CONFIG_PATH } from "./client-config-source";
import { resolveEmailSignIn } from "./email-sign-in";
import { AUTH_CONFIG_PATH } from "./files";
import { enabledMethods } from "./methods";
import { type AuthAnswers, recordedAnswers } from "./module-answers";

interface CodeLengthFile {
  readonly path: string;
  readonly expected: string;
  readonly edit: (codeLength: number) => string;
}

function codeLengthFiles(rendered: {
  readonly server: string;
  readonly client: string;
}): readonly CodeLengthFile[] {
  return [
    {
      path: AUTH_CONFIG_PATH,
      expected: rendered.server,
      edit: (codeLength) => `otpLength: ${codeLength} in its emailOTP({ ... })`,
    },
    {
      path: CLIENT_AUTH_CONFIG_PATH,
      expected: rendered.client,
      edit: (codeLength) =>
        `emailCode: { length: ${codeLength} } in its resolveAuthConfig({ ... })`,
    },
  ];
}

/**
 * A changed auth.codeLength reaches neither file on a re-apply, which keeps
 * the project's files; the server and client would then disagree.
 */
export async function warnCodeLengthDrift(
  ctx: Ctx,
  codeLength: number,
  rendered: { readonly server: string; readonly client: string },
): Promise<void> {
  if (ctx.manifest.modules.auth === undefined) return;
  const recorded: AuthAnswers = recordedAnswers(ctx);
  const before = resolveEmailSignIn(recorded, enabledMethods(recorded));
  if (before.codeLength === codeLength) return;
  for (const file of codeLengthFiles(rendered)) {
    if (!(await ctx.exists(file.path))) continue;
    if ((await ctx.read(file.path)) === file.expected) continue;
    warn(
      ctx,
      MODULE_WARNING_CODE.AUTH_CODE_LENGTH_DRIFT,
      `auth: ${file.path} was left as it is, so codeLength ${codeLength} is not in it; set ${file.edit(codeLength)} by hand, so the server and the client agree on the code length.`,
    );
  }
}
