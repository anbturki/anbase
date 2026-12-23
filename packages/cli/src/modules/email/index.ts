import type {
  Answers,
  Ctx,
  ModuleRevertContext,
  SiblingEvent,
} from "@anbase/scaffold";
import type { RenderCheck } from "../../answers";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { externalSpecs, modulePackages } from "../external-packages";
import { replaceGenerated } from "../generated";
import { BACKEND_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { BACKEND_WORKERS_MODULE_ID } from "../workers";
import { EMAIL_CHANGES } from "./changes";
import { EMAIL_ENV, EMAIL_KEYS } from "./env";
import {
  checkEmailExtension,
  EMAIL_PATH,
  type EmailExtensionAnswers,
  type EmailExtensionFile,
  emailExtensionAnswerSpecs,
  extensionAnswered,
  recordedEmailExtension,
  resolveEmailExtension,
  syncEmailExtension,
  warnKeptExtension,
} from "./extension-file";
import { EMAIL_MODULE_ID } from "./module-id";
import { emailClientV010 } from "./previous";
import {
  checkSendEmailAnswers,
  namesSendEmailBinding,
  sendEmailAnswerSpecs,
} from "./send-email-answers";
import {
  emailClient,
  extendedEmailClient,
  extendedWorkerEmailClient,
  workerEmailClient,
} from "./sources";
import { dropRecordedBinding, sendsThroughBinding } from "./worker";

const MODULE_VERSION = "0.4.0";

export const EMAIL_EXTERNAL_PACKAGES = modulePackages(["zod"]);

export interface EmailAnswers
  extends Record<string, unknown>,
    EmailExtensionAnswers {
  sendEmailBinding?: string;
  allowedSenderAddresses?: string;
  allowedDestinationAddresses?: string;
  sendEmailRemote?: string | boolean;
}

function recordedAnswers(ctx: Ctx): Answers {
  return ctx.manifest.modules[EMAIL_MODULE_ID]?.answers ?? {};
}

function clientSource(
  scope: string,
  perRequest: boolean,
  extension: EmailExtensionFile | undefined,
): string {
  if (extension === undefined) {
    return perRequest ? workerEmailClient(scope) : emailClient(scope);
  }
  if (perRequest) return extendedWorkerEmailClient(scope, extension);
  return extendedEmailClient(scope, extension);
}

// Every shape anbase has written, so an unedited email.ts follows the answers.
function knownClients(
  scope: string,
  extensions: readonly (EmailExtensionFile | undefined)[],
): string[] {
  const shapes = extensions.flatMap((extension) => [
    clientSource(scope, false, extension),
    clientSource(scope, true, extension),
  ]);
  return [emailClientV010(scope), ...shapes];
}

async function writeClient(
  ctx: Ctx,
  extension: EmailExtensionFile | undefined,
  perRequest: boolean,
): Promise<void> {
  const previous = recordedEmailExtension(ctx.manifest);
  await checkEmailExtension(ctx, extension, previous);
  await syncEmailExtension(ctx, extension, previous);
  const wanted = clientSource(ctx.scope, perRequest, extension);
  if (!(await ctx.exists(EMAIL_PATH))) {
    await ctx.write(EMAIL_PATH, wanted);
    return;
  }
  const generated = knownClients(ctx.scope, [undefined, previous, extension]);
  await replaceGenerated(ctx, EMAIL_PATH, generated, wanted);
}

const emailModule: BuiltInModule<EmailAnswers> = {
  id: EMAIL_MODULE_ID,
  name: "Transactional email on @anbase/email",
  description:
    "Transactional email in apps/backend behind @anbase/email's provider-agnostic port: the Cloudflare Email Service REST adapter (with a request timeout), a send_email binding on the backend Worker (sendEmailBinding, with backend-workers) that needs no API token, and a logging adapter that never sends. EMAIL_PROVIDER picks one at startup and requires only that provider's settings. Defaults to logging, so a fresh project delivers nothing until a provider is chosen.",
  category: "email",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "shared", "backend"],
  observes: [BACKEND_WORKERS_MODULE_ID],
  defaultEnabled: false,
  answerSpecs: { ...sendEmailAnswerSpecs, ...emailExtensionAnswerSpecs },
  changes: EMAIL_CHANGES,

  async checkRender({ before, after }: RenderCheck) {
    const answers = after.manifest.modules[EMAIL_MODULE_ID]?.answers;
    if (answers === undefined) return;
    await checkEmailExtension(
      after,
      resolveEmailExtension(answers),
      recordedEmailExtension(before.manifest),
    );
  },

  // `project.manifest` already holds the upgraded answers: what the project
  // has on disk follows `recorded`, the answers from before the upgrade.
  upgrade: {
    async plan(project, answers, recorded) {
      const next = resolveEmailExtension(answers);
      await checkEmailExtension(project, next, extensionAnswered(recorded));
      return [];
    },
    async apply(ctx, answers, recorded) {
      const next = resolveEmailExtension(answers);
      await syncEmailExtension(ctx, next, extensionAnswered(recorded));
    },
  },

  async apply(ctx: Ctx, answers: EmailAnswers) {
    checkSendEmailAnswers(ctx, answers);
    await dropRecordedBinding(ctx, recordedAnswers(ctx), answers);
    await ctx.bunAdd(BACKEND_DIR, [
      anbaseSpec("@anbase/email"),
      anbaseSpec("@anbase/env"),
      anbaseSpec("@anbase/logger"),
      ...(await externalSpecs(ctx, BACKEND_DIR, EMAIL_EXTERNAL_PACKAGES)),
    ]);
    await writeClient(
      ctx,
      resolveEmailExtension(answers),
      sendsThroughBinding(ctx, answers),
    );
    await ctx.addEnv(EMAIL_ENV);
    if (namesSendEmailBinding(answers) && !sendsThroughBinding(ctx, answers)) {
      warn(
        ctx,
        MODULE_WARNING_CODE.ANSWER_INACTIVE,
        "email: sendEmailBinding takes effect once backend-workers is applied; until then the backend has no Worker to bind it to.",
      );
    }
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id !== BACKEND_WORKERS_MODULE_ID) return;
    const answers = recordedAnswers(ctx);
    checkSendEmailAnswers(ctx, answers);
    await writeClient(
      ctx,
      recordedEmailExtension(ctx.manifest),
      sendsThroughBinding(ctx, answers),
    );
  },

  async onSiblingReverted(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id !== BACKEND_WORKERS_MODULE_ID) return;
    await writeClient(ctx, recordedEmailExtension(ctx.manifest), false);
  },

  async revert(ctx: Ctx, answers: EmailAnswers, removal?: ModuleRevertContext) {
    await dropRecordedBinding(ctx, answers);
    await ctx.bunRemove(BACKEND_DIR, ["@anbase/email"]);
    await ctx.deleteFile(EMAIL_PATH);
    await ctx.removeEnv(EMAIL_KEYS);
    await warnKeptExtension(ctx, resolveEmailExtension(answers), removal);
  },
};

export default emailModule;
