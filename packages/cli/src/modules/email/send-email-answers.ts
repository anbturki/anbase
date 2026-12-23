import type { Answers, Ctx } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import {
  BINDING_NAME_FORMAT,
  BINDING_NAME_SOURCE,
  backendWorkerEnvironments,
  checkKnownEnvironments,
  type PerEnvironment,
  parsePerEnvironment,
  perEnvironmentPattern,
} from "../workers";
import { type AddressLists, isNone, parseAddressLists } from "./address-lists";
import { EMAIL_MODULE_ID } from "./module-id";

const REMOTE = { on: "true", off: "false" } as const;

export const SEND_EMAIL_DEFAULTS = {
  sendEmailBinding: "",
  allowedSenderAddresses: "",
  allowedDestinationAddresses: "",
  sendEmailRemote: REMOTE.off,
} as const;
const REMOTE_PATTERN = perEnvironmentPattern(
  `(?:${Object.values(REMOTE).join("|")})`,
);
const REMOTE_FORMAT = `a comma-separated list of <env>:<remote>, plus at most one bare <remote> for the top-level Worker, each true or false, or empty for the default (${SEND_EMAIL_DEFAULTS.sendEmailRemote})`;

// A deliberately loose address shape: Cloudflare checks the address itself;
// this only keeps separators out of it.
const ADDRESS = "[^\\s,:@]+@[^\\s,:@]+";
const ADDRESSES_PATTERN = perEnvironmentPattern(ADDRESS);
const ADDRESSES_FORMAT =
  "a comma-separated list of <address> and <env>:<address> entries: bare ones restrict the top-level Worker and every environment without entries of its own, or empty for no restriction";

const BINDING_PATTERN = new RegExp(`^(?:${BINDING_NAME_SOURCE})?$`);

export const sendEmailAnswerSpecs: AnswerSpecs = {
  sendEmailBinding: {
    kind: "text",
    pattern: BINDING_PATTERN,
    format: `empty, or ${BINDING_NAME_FORMAT}`,
    description:
      "Name of a send_email binding on the backend Worker; with backend-workers, EMAIL_PROVIDER=cloudflare-binding then sends through it with no API token (default: empty, no binding).",
    default: SEND_EMAIL_DEFAULTS.sendEmailBinding,
  },
  allowedSenderAddresses: {
    kind: "text",
    pattern: ADDRESSES_PATTERN,
    format: ADDRESSES_FORMAT,
    description:
      "The binding's allowed_sender_addresses: the only From addresses it may send as (default: none, any address on a domain onboarded to Email Service).",
    default: SEND_EMAIL_DEFAULTS.allowedSenderAddresses,
  },
  allowedDestinationAddresses: {
    kind: "text",
    pattern: ADDRESSES_PATTERN,
    format: ADDRESSES_FORMAT,
    description:
      "The binding's allowed_destination_addresses: the only recipients it may send to, e.g. for an alerts-only Worker (default: none).",
    default: SEND_EMAIL_DEFAULTS.allowedDestinationAddresses,
  },
  sendEmailRemote: {
    kind: "text",
    pattern: REMOTE_PATTERN,
    format: REMOTE_FORMAT,
    description:
      "Writes remote: true on the binding, so wrangler dev sends real mail instead of the local simulator: a bare true or false for the top-level Worker, which environments inherit, plus <env>:true|false to override one environment, e.g. false,stg:true (default: false).",
    default: SEND_EMAIL_DEFAULTS.sendEmailRemote,
  },
};

export interface SendEmailPlan {
  readonly binding: string;
  readonly senders: AddressLists;
  readonly destinations: AddressLists;
  readonly remote: PerEnvironment;
}

const LABEL = EMAIL_MODULE_ID;

// Projects recorded before the answer took environments hold a boolean.
function recordedRemote(value: unknown): unknown {
  return typeof value === "boolean" ? String(value) : value;
}

/** Whether a target's binding writes remote: true; an environment inherits the bare value. */
export function remoteFor(
  plan: SendEmailPlan,
  environment: string | undefined,
): boolean {
  const own =
    environment === undefined
      ? undefined
      : plan.remote.environments.get(environment);
  const value =
    own ?? plan.remote.topLevel ?? SEND_EMAIL_DEFAULTS.sendEmailRemote;
  return value === REMOTE.on;
}

function anyRemote(remote: PerEnvironment): boolean {
  const values = [remote.topLevel, ...remote.environments.values()];
  return values.includes(REMOTE.on);
}

export function resolveSendEmail(answers: Answers): SendEmailPlan {
  const binding =
    answers.sendEmailBinding ?? SEND_EMAIL_DEFAULTS.sendEmailBinding;
  if (typeof binding !== "string" || !BINDING_PATTERN.test(binding)) {
    throw new Error(
      `${LABEL}: sendEmailBinding must be empty, or ${BINDING_NAME_FORMAT}, not ${String(binding)}.`,
    );
  }
  const plan = {
    binding,
    senders: parseAddressLists(
      `${LABEL}: allowedSenderAddresses`,
      answers.allowedSenderAddresses,
      ADDRESSES_PATTERN,
      ADDRESSES_FORMAT,
    ),
    destinations: parseAddressLists(
      `${LABEL}: allowedDestinationAddresses`,
      answers.allowedDestinationAddresses,
      ADDRESSES_PATTERN,
      ADDRESSES_FORMAT,
    ),
    remote: parsePerEnvironment(
      `${LABEL}: sendEmailRemote`,
      recordedRemote(answers.sendEmailRemote),
      REMOTE_PATTERN,
      REMOTE_FORMAT,
    ),
  };
  const restricted = !isNone(plan.senders) || !isNone(plan.destinations);
  const unnamed = binding === SEND_EMAIL_DEFAULTS.sendEmailBinding;
  if (unnamed && (restricted || anyRemote(plan.remote))) {
    throw new Error(
      `${LABEL}: allowedSenderAddresses, allowedDestinationAddresses and sendEmailRemote configure the send_email binding; name it with --answer email.sendEmailBinding=<name> first.`,
    );
  }
  return plan;
}

/** Throws on an invalid answer, and on an environment backend-workers does not generate. */
export function checkSendEmailAnswers(
  ctx: Ctx,
  answers: Answers,
): SendEmailPlan {
  const plan = resolveSendEmail(answers);
  const environments = backendWorkerEnvironments(ctx);
  if (environments !== undefined) {
    for (const [label, perTarget] of [
      ["allowedSenderAddresses", plan.senders],
      ["allowedDestinationAddresses", plan.destinations],
      ["sendEmailRemote", plan.remote],
    ] as const) {
      checkKnownEnvironments(
        `${LABEL}: ${label}`,
        perTarget.environments.keys(),
        environments,
      );
    }
  }
  return plan;
}

export function namesSendEmailBinding(answers: Answers): boolean {
  const { binding } = resolveSendEmail(answers);
  return binding !== SEND_EMAIL_DEFAULTS.sendEmailBinding;
}
