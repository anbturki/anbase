import type { Answers, Ctx } from "@anbase/scaffold";
import type { BackendWorkerContribution } from "../backend-workers/contributions";
import {
  backendWorkerEnvironments,
  bindingPlacement,
  dropReleasedBinding,
  type PlacementKeys,
  SEND_EMAIL_FIELD,
  WORKER_ENV_IMPORT,
  type WorkerBindings,
  workerBinding,
} from "../workers";
import { addressesFor } from "./address-lists";
import { EMAIL_MODULE_ID } from "./module-id";
import {
  namesSendEmailBinding,
  remoteFor,
  resolveSendEmail,
  SEND_EMAIL_DEFAULTS,
} from "./send-email-answers";
import { RUN_WITH_EMAIL_BINDING } from "./sources";

const EMAIL_MODULE = "./email";
const BINDING_TYPE = "SendEmailBinding";

const SEND_EMAIL_PLACEMENT = {
  binding: "sendEmailBinding" satisfies keyof typeof SEND_EMAIL_DEFAULTS,
  defaultBinding: SEND_EMAIL_DEFAULTS.sendEmailBinding,
} as const satisfies PlacementKeys;

/**
 * Removes the send_email entry `recorded` answers named, unless `next`
 * names it too; entries under any other name are the project's and stay.
 */
export async function dropRecordedBinding(
  ctx: Ctx,
  recorded: Answers,
  next: Answers = {},
): Promise<void> {
  await dropReleasedBinding(
    ctx,
    EMAIL_MODULE_ID,
    SEND_EMAIL_FIELD,
    bindingPlacement(recorded, SEND_EMAIL_PLACEMENT),
    bindingPlacement(next, SEND_EMAIL_PLACEMENT),
  );
}

/** True when the backend Worker binds send_email, so email.ts must scope a port per request. */
export function sendsThroughBinding(ctx: Ctx, answers: Answers): boolean {
  const workerApplied = backendWorkerEnvironments(ctx) !== undefined;
  return workerApplied && namesSendEmailBinding(answers);
}

function bindings(
  answers: Answers,
  environment: string | undefined,
): WorkerBindings {
  const plan = resolveSendEmail(answers);
  if (!namesSendEmailBinding(answers)) return {};
  const entry = {
    name: plan.binding,
    allowed_sender_addresses: addressesFor(plan.senders, environment),
    allowed_destination_addresses: addressesFor(plan.destinations, environment),
    remote: remoteFor(plan, environment) || undefined,
  };
  return { send_email: [entry] };
}

export const emailWorkerContribution: BackendWorkerContribution = {
  bindings,
  bindingTypes(answers) {
    if (!namesSendEmailBinding(answers)) return { fields: {} };
    const { binding } = resolveSendEmail(answers);
    return {
      imports: [{ from: "@anbase/email", types: [BINDING_TYPE] }],
      fields: { [binding]: BINDING_TYPE },
    };
  },
  around(answers) {
    if (!namesSendEmailBinding(answers)) return undefined;
    const { binding } = resolveSendEmail(answers);
    return {
      imports: [
        { from: EMAIL_MODULE, named: [RUN_WITH_EMAIL_BINDING] },
        WORKER_ENV_IMPORT,
      ],
      layer: `(next) => ${RUN_WITH_EMAIL_BINDING}(next, ${workerBinding(binding)})`,
    };
  },
};
