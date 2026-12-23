import {
  ORGANIZATION_ENDPOINT,
  ORGANIZATION_OPERATION,
} from "./organization-endpoints";

/** The organization changes the auth module records. */
export const ORGANIZATION_AUDIT_ACTION_IDS = [
  "organization.created",
  "organization.updated",
  "organization.deleted",
  "member.invited",
  "member.joined",
  "member.added",
  "member.removed",
  "member.role_changed",
  "member.left",
  "invitation.rejected",
  "invitation.cancelled",
] as const;
export type OrganizationAuditActionId =
  (typeof ORGANIZATION_AUDIT_ACTION_IDS)[number];

/** What an audited change's row represents, recorded as the event's `targets[].kind`. */
export const ORGANIZATION_AUDIT_TARGET_IDS = [
  "organization",
  "member",
  "invitation",
] as const;
export type OrganizationAuditTargetId =
  (typeof ORGANIZATION_AUDIT_TARGET_IDS)[number];

/** What a failed audit write does once better-auth has stored the change. */
export const ORGANIZATION_AUDIT_FAILURES = ["log", "fail"] as const;
export type OrganizationAuditFailure =
  (typeof ORGANIZATION_AUDIT_FAILURES)[number];
export const ORGANIZATION_AUDIT_FAILURE = {
  log: "log",
  fail: "fail",
} as const satisfies Record<OrganizationAuditFailure, OrganizationAuditFailure>;

const TARGET = {
  organization: "TARGET_KIND.organization",
  member: "TARGET_KIND.member",
  invitation: "TARGET_KIND.invitation",
} as const satisfies Record<OrganizationAuditTargetId, string>;

// Where the changed row sits in the endpoint's JSON response
// (routes/crud-org.mjs, crud-invites.mjs, crud-members.mjs).
const ROW = {
  response: "ROW_AT.response",
  member: "ROW_AT.member",
  invitation: "ROW_AT.invitation",
} as const;

interface AuditedRow {
  readonly action: OrganizationAuditActionId;
  readonly target: (typeof TARGET)[keyof typeof TARGET];
  readonly rowAt: (typeof ROW)[keyof typeof ROW];
}

interface AuditedEndpoint extends AuditedRow {
  readonly path: string;
}

interface AuditedOperation extends AuditedRow {
  readonly operationIds: readonly string[];
}

/** Server-only endpoints, recorded by the operation id an auth.api call carries. */
export const AUDITED_OPERATIONS: readonly AuditedOperation[] = [
  {
    operationIds: ORGANIZATION_OPERATION.addMember,
    action: "member.added",
    target: TARGET.member,
    rowAt: ROW.response,
  },
];

export const AUDITED_ENDPOINTS: readonly AuditedEndpoint[] = [
  {
    path: ORGANIZATION_ENDPOINT.create,
    action: "organization.created",
    target: TARGET.organization,
    rowAt: ROW.response,
  },
  {
    path: ORGANIZATION_ENDPOINT.update,
    action: "organization.updated",
    target: TARGET.organization,
    rowAt: ROW.response,
  },
  {
    path: ORGANIZATION_ENDPOINT.delete,
    action: "organization.deleted",
    target: TARGET.organization,
    rowAt: ROW.response,
  },
  {
    path: ORGANIZATION_ENDPOINT.inviteMember,
    action: "member.invited",
    target: TARGET.invitation,
    rowAt: ROW.response,
  },
  {
    path: ORGANIZATION_ENDPOINT.acceptInvitation,
    action: "member.joined",
    target: TARGET.member,
    rowAt: ROW.member,
  },
  {
    path: ORGANIZATION_ENDPOINT.rejectInvitation,
    action: "invitation.rejected",
    target: TARGET.invitation,
    rowAt: ROW.invitation,
  },
  {
    path: ORGANIZATION_ENDPOINT.cancelInvitation,
    action: "invitation.cancelled",
    target: TARGET.invitation,
    rowAt: ROW.response,
  },
  {
    path: ORGANIZATION_ENDPOINT.removeMember,
    action: "member.removed",
    target: TARGET.member,
    rowAt: ROW.member,
  },
  {
    path: ORGANIZATION_ENDPOINT.updateMemberRole,
    action: "member.role_changed",
    target: TARGET.member,
    rowAt: ROW.response,
  },
  {
    path: ORGANIZATION_ENDPOINT.leave,
    action: "member.left",
    target: TARGET.member,
    rowAt: ROW.response,
  },
];
