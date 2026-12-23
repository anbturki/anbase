import type { Answers } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import type { OrganizationAuditPlan } from "../auth/organization-audit";
import {
  ORGANIZATION_AUDIT_ACTION_IDS,
  ORGANIZATION_AUDIT_FAILURES,
  ORGANIZATION_AUDIT_TARGET_IDS,
  type OrganizationAuditActionId,
  type OrganizationAuditFailure,
  type OrganizationAuditTargetId,
} from "../auth/organization-audit-actions";
import { AUDIT_DEFAULTS, resolveAudit } from "./answers";
import { AUDIT_SET_SOURCE } from "./sets";

const WORD_SOURCE = "[a-z][a-z0-9_.-]{0,62}";
const WORD = new RegExp(`^${WORD_SOURCE}$`);
const WORD_FORMAT = "a lowercase word (letters, digits, . _ -)";
const ACTOR_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const ACTOR_ID_FORMAT = "1-64 letters, digits, . _ : -";
const NAME_ENTRY = `${WORD_SOURCE}=${WORD_SOURCE}`;
const NAME_MAP = new RegExp(`^(?:${NAME_ENTRY}(?:,${NAME_ENTRY})*)?$`);
const ACTION_LIST = new RegExp(`^(?:${WORD_SOURCE}(?:,${WORD_SOURCE})*)?$`);
const ACTION_LIST_FORMAT = `empty or a comma-separated list of actions, each one of ${ORGANIZATION_AUDIT_ACTION_IDS.join(", ")}`;

interface NamedOverridesSpec<Id extends string> {
  readonly answer: "organizationActions" | "organizationTargets";
  readonly noun: string;
  readonly ids: readonly Id[];
}

function nameMapFormat(noun: string, ids: readonly string[]): string {
  return `empty or a comma-separated list of <${noun}>=<name>, each ${noun} one of ${ids.join(", ")}`;
}

const ACTIONS_SPEC: NamedOverridesSpec<OrganizationAuditActionId> = {
  answer: "organizationActions",
  noun: "action",
  ids: ORGANIZATION_AUDIT_ACTION_IDS,
};
const TARGETS_SPEC: NamedOverridesSpec<OrganizationAuditTargetId> = {
  answer: "organizationTargets",
  noun: "target",
  ids: ORGANIZATION_AUDIT_TARGET_IDS,
};

export const AUTH_EVENT_ANSWER_SPECS: AnswerSpecs = {
  recordOrganizations: {
    kind: "boolean",
    description:
      "With auth.organizations, write an audit row for every organization change made through better-auth: its endpoints, the server-only auth.api.addMember and the personal organization made at sign-up (default: true).",
    default: AUDIT_DEFAULTS.recordOrganizations,
  },
  organizationActions: {
    kind: "text",
    pattern: NAME_MAP,
    format: nameMapFormat(ACTIONS_SPEC.noun, ACTIONS_SPEC.ids),
    description:
      "The action names organization changes are recorded under, as <action>=<name> overrides such as member.invited=invite.sent; an action left out keeps its own name (default: empty).",
    default: AUDIT_DEFAULTS.organizationActions,
  },
  organizationTargets: {
    kind: "text",
    pattern: NAME_MAP,
    format: nameMapFormat(TARGETS_SPEC.noun, TARGETS_SPEC.ids),
    description:
      "The target-kind names organization changes are recorded under (the audited row's kind: organization, member or invitation), as <target>=<name> overrides; a target left out keeps its own name (default: empty).",
    default: AUDIT_DEFAULTS.organizationTargets,
  },
  organizationActionsOff: {
    kind: "text",
    pattern: ACTION_LIST,
    format: ACTION_LIST_FORMAT,
    description:
      "Actions excluded from the audit log, as a comma-separated list of action ids; an excluded action's endpoint still runs, it is just never recorded (default: empty, every action recorded).",
    default: AUDIT_DEFAULTS.organizationActionsOff,
  },
  organizationAuditFailure: {
    kind: "choice",
    values: ORGANIZATION_AUDIT_FAILURES,
    description: `What a failed audit write does after better-auth stored the organization change: log (keep the caller's success, log the failure) or fail (answer 500) (default: ${AUDIT_DEFAULTS.organizationAuditFailure}).`,
    default: AUDIT_DEFAULTS.organizationAuditFailure,
  },
  serverActorKind: {
    kind: "text",
    pattern: WORD,
    format: WORD_FORMAT,
    description: `Actor kind of organization changes made server-side without a session; one of actorKinds, or with setsFrom one of the project's, which TypeScript checks (default: ${AUDIT_DEFAULTS.serverActorKind}).`,
    default: AUDIT_DEFAULTS.serverActorKind,
  },
  serverActorId: {
    kind: "text",
    pattern: ACTOR_ID,
    format: ACTOR_ID_FORMAT,
    description: `Actor id of organization changes made server-side without a session (default: ${AUDIT_DEFAULTS.serverActorId}).`,
    default: AUDIT_DEFAULTS.serverActorId,
  },
  authSurface: {
    kind: "text",
    pattern: WORD,
    format: WORD_FORMAT,
    description:
      "Surface organization changes made through better-auth are recorded under; one of surfaces, or with setsFrom one of the project's, which TypeScript checks (default: the first of surfaces; required with setsFrom).",
  },
};

function checked(
  key: string,
  value: unknown,
  pattern: RegExp,
  format: string,
): string {
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`audit: ${key} must be ${format}, not ${String(value)}.`);
  }
  return value;
}

function member(
  key: string,
  value: string,
  set: readonly string[],
  setKey: string,
): void {
  if (set.includes(value)) return;
  throw new Error(
    `audit: ${key} must be one of ${setKey} (${set.join(", ")}), not ${value}.`,
  );
}

function isFailure(value: unknown): value is OrganizationAuditFailure {
  return ORGANIZATION_AUDIT_FAILURES.some((mode) => mode === value);
}

function isOneOf<Id extends string>(
  ids: readonly Id[],
  value: string,
): value is Id {
  return ids.some((known) => known === value);
}

function namedOverrides<Id extends string>(
  spec: NamedOverridesSpec<Id>,
  value: unknown,
): ReadonlyMap<Id, string> {
  const format = nameMapFormat(spec.noun, spec.ids);
  const text = checked(
    spec.answer,
    value ?? AUDIT_DEFAULTS[spec.answer],
    NAME_MAP,
    format,
  );
  const overrides = new Map<Id, string>();
  if (text !== "") {
    for (const entry of text.split(",")) {
      const [id = "", name = ""] = entry.split("=");
      if (!isOneOf(spec.ids, id)) {
        throw new Error(
          `audit: ${spec.answer} names ${id}, which is not one of ${spec.ids.join(", ")}.`,
        );
      }
      overrides.set(id, name);
    }
  }
  const names = new Map(spec.ids.map((id) => [id, overrides.get(id) ?? id]));
  const values = [...names.values()];
  const repeated = values.filter(
    (name, index) => values.indexOf(name) !== index,
  );
  if (repeated.length) {
    throw new Error(
      `audit: ${spec.answer} gives ${repeated.join(", ")} to more than one ${spec.noun}.`,
    );
  }
  return names;
}

function actionNames(
  value: unknown,
): ReadonlyMap<OrganizationAuditActionId, string> {
  return namedOverrides(ACTIONS_SPEC, value);
}

function targetNames(
  value: unknown,
): ReadonlyMap<OrganizationAuditTargetId, string> {
  return namedOverrides(TARGETS_SPEC, value);
}

function offSet(value: unknown): ReadonlySet<OrganizationAuditActionId> {
  const text = checked(
    "organizationActionsOff",
    value ?? AUDIT_DEFAULTS.organizationActionsOff,
    ACTION_LIST,
    ACTION_LIST_FORMAT,
  );
  const ids = new Set<OrganizationAuditActionId>();
  if (text === "") return ids;
  for (const id of text.split(",")) {
    if (!isOneOf(ORGANIZATION_AUDIT_ACTION_IDS, id)) {
      throw new Error(
        `audit: organizationActionsOff names ${id}, which is not one of ${ORGANIZATION_AUDIT_ACTION_IDS.join(", ")}.`,
      );
    }
    ids.add(id);
  }
  return ids;
}

function failureOf(value: unknown): OrganizationAuditFailure {
  const mode = value ?? AUDIT_DEFAULTS.organizationAuditFailure;
  if (!isFailure(mode)) {
    throw new Error(
      `audit: organizationAuditFailure must be one of ${ORGANIZATION_AUDIT_FAILURES.join(", ")}, not ${String(value)}.`,
    );
  }
  return mode;
}

function recordsOrganizations(value: unknown): boolean {
  const record = value ?? AUDIT_DEFAULTS.recordOrganizations;
  if (typeof record !== "boolean")
    throw new Error(
      `audit: recordOrganizations must be true or false, not ${String(value)}.`,
    );
  return record;
}

/**
 * How the auth module records organization changes, from the audit module's
 * answers; null when recordOrganizations is off.
 */
export function resolveOrganizationAudit(
  answers: Answers,
): OrganizationAuditPlan | null {
  const plan = resolveAudit(answers);
  const common = {
    sessionActorKind: plan.sessionActorKind,
    serverActorKind: checked(
      "serverActorKind",
      answers.serverActorKind ?? AUDIT_DEFAULTS.serverActorKind,
      WORD,
      WORD_FORMAT,
    ),
    serverActorId: checked(
      "serverActorId",
      answers.serverActorId ?? AUDIT_DEFAULTS.serverActorId,
      ACTOR_ID,
      ACTOR_ID_FORMAT,
    ),
    actions: actionNames(answers.organizationActions),
    targets: targetNames(answers.organizationTargets),
    off: offSet(answers.organizationActionsOff),
    failure: failureOf(answers.organizationAuditFailure),
  };
  if (!recordsOrganizations(answers.recordOrganizations)) return null;
  if (plan.sets.source === AUDIT_SET_SOURCE.imported) {
    if (answers.authSurface === undefined) {
      throw new Error(
        "audit: authSurface has no default with setsFrom; name one of your surfaces with --answer audit.authSurface=<surface>.",
      );
    }
    return {
      ...common,
      surface: checked("authSurface", answers.authSurface, WORD, WORD_FORMAT),
      checkedByTypes: true,
    };
  }
  const surface = checked(
    "authSurface",
    answers.authSurface ?? plan.sets.surfaces[0],
    WORD,
    WORD_FORMAT,
  );
  member("authSurface", surface, plan.sets.surfaces, "surfaces");
  member(
    "serverActorKind",
    common.serverActorKind,
    plan.sets.actorKinds,
    "actorKinds",
  );
  return { ...common, surface, checkedByTypes: false };
}
