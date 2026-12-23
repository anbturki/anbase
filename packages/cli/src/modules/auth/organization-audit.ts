import { sharedConfigSpecifier } from "../paths";
import {
  AUDITED_ENDPOINTS,
  AUDITED_OPERATIONS,
  ORGANIZATION_AUDIT_ACTION_IDS,
  ORGANIZATION_AUDIT_FAILURE,
  ORGANIZATION_AUDIT_TARGET_IDS,
  type OrganizationAuditActionId,
  type OrganizationAuditFailure,
  type OrganizationAuditTargetId,
} from "./organization-audit-actions";
import { ORGANIZATION_ENDPOINT } from "./organization-endpoints";

/**
 * How organization changes are recorded, from the audit module's answers;
 * null while the audit module is absent or recordOrganizations is off.
 */
export interface OrganizationAuditPlan {
  readonly surface: string;
  readonly sessionActorKind: string;
  readonly serverActorKind: string;
  readonly serverActorId: string;
  readonly actions: ReadonlyMap<OrganizationAuditActionId, string>;
  readonly targets: ReadonlyMap<OrganizationAuditTargetId, string>;
  /** Excluded entirely: the endpoint runs, but no audit row is ever written for it. */
  readonly off: ReadonlySet<OrganizationAuditActionId>;
  readonly failure: OrganizationAuditFailure;
  /** With the project's own sets, TypeScript checks the values instead. */
  readonly checkedByTypes: boolean;
}

export const ORGANIZATION_AUDIT_FILE = {
  file: "organization-audit",
  exported: "organizationAuditPlugins",
  personal: "auditPersonalOrganization",
} as const;

const PERSONAL_AUDIT_TYPE = `export interface PersonalOrganizationAudit {
  readonly organizationId: string;
  readonly userId: string;
  readonly headers: Headers | undefined;
}
`;

const ABSENT = `import type { BetterAuthPlugin } from "better-auth";

// Organization changes are not recorded: the audit module is not applied, or
// audit.recordOrganizations is off. anbase rewrites this file when either changes.
// A tuple: spread as a plain array, it would drop the fields of every plugin
// after it from the inferred types.
export const ${ORGANIZATION_AUDIT_FILE.exported} = [] as const satisfies readonly BetterAuthPlugin[];

${PERSONAL_AUDIT_TYPE}
export const ${ORGANIZATION_AUDIT_FILE.personal} = (_change: PersonalOrganizationAudit): Promise<void> =>
  Promise.resolve();
`;

function literal(
  value: string,
  type: string,
  plan: OrganizationAuditPlan,
): string {
  const quoted = JSON.stringify(value);
  return plan.checkedByTypes ? `${quoted} satisfies ${type}` : quoted;
}

function actionName(
  plan: OrganizationAuditPlan,
  id: OrganizationAuditActionId,
): string {
  return JSON.stringify(plan.actions.get(id) ?? id);
}

function actionList(plan: OrganizationAuditPlan): string {
  return ORGANIZATION_AUDIT_ACTION_IDS.map(
    (id) => `  ${actionName(plan, id)},\n`,
  ).join("");
}

function targetName(
  plan: OrganizationAuditPlan,
  id: OrganizationAuditTargetId,
): string {
  return JSON.stringify(plan.targets.get(id) ?? id);
}

function targetNames(plan: OrganizationAuditPlan): string {
  return ORGANIZATION_AUDIT_TARGET_IDS.map(
    (id) => `  ${id}: ${targetName(plan, id)},\n`,
  ).join("");
}

function targetKindEntries(): string {
  return ORGANIZATION_AUDIT_TARGET_IDS.map(
    (id) => `  ${id}: ${JSON.stringify(id)},\n`,
  ).join("");
}

function auditedPaths(plan: OrganizationAuditPlan): string {
  return AUDITED_ENDPOINTS.filter((endpoint) => !plan.off.has(endpoint.action))
    .map(
      (endpoint) =>
        `  "${endpoint.path}": { action: ${actionName(plan, endpoint.action)}, target: ${endpoint.target}, rowAt: ${endpoint.rowAt} },\n`,
    )
    .join("");
}

function auditedOperations(plan: OrganizationAuditPlan): string {
  return AUDITED_OPERATIONS.filter(
    (operation) => !plan.off.has(operation.action),
  )
    .flatMap((operation) =>
      operation.operationIds.map(
        (operationId) =>
          `  ${JSON.stringify(operationId)}: { action: ${actionName(plan, operation.action)}, target: ${operation.target}, rowAt: ${operation.rowAt} },\n`,
      ),
    )
    .join("");
}

// The user is already committed when its personal organization is made, so a
// failed write is logged whatever organizationAuditFailure says.
function personalAudit(plan: OrganizationAuditPlan): string {
  if (plan.off.has("organization.created")) {
    return `
${PERSONAL_AUDIT_TYPE}
export const ${ORGANIZATION_AUDIT_FILE.personal} = (_change: PersonalOrganizationAudit): Promise<void> =>
  Promise.resolve();
`;
  }
  return `
${PERSONAL_AUDIT_TYPE}
// The personal organization made at sign-up, or repaired at a sign-in, is
// written straight to the tables, so no endpoint hook sees it. No session
// exists yet: the server actor makes it, naming its user.
export async function ${ORGANIZATION_AUDIT_FILE.personal}(change: PersonalOrganizationAudit): Promise<void> {
  const event: AppAuditEvent = {
    action: ${actionName(plan, "organization.created")},
    actor: { kind: SERVER_ACTOR_KIND, id: SERVER_ACTOR_ID },
    targets: [{ kind: ${targetName(plan, "organization")}, id: change.organizationId }],
    scopeId: change.organizationId,
    surface: AUTH_SURFACE,
    requestId: requestIdOf(change.headers),
    metadata: { userId: change.userId },
  };
  try {
    const { auditLog } = await import("./audit");
    await auditLog().append(event);
  } catch (error) {
    auditLogger.error(
      { err: error, action: event.action, organizationId: change.organizationId },
      "organization change not audited",
    );
  }
}
`;
}

// log keeps the caller's success, since better-auth has already stored the
// change; fail answers 500 so nothing goes unrecorded silently.
function appendCall(plan: OrganizationAuditPlan): string {
  const append = `          const { auditLog } = await import("./audit");
          await auditLog().append(event);`;
  if (plan.failure === ORGANIZATION_AUDIT_FAILURE.fail) return append;
  return `          try {
  ${append.split("\n").join("\n  ")}
          } catch (error) {
            auditLogger.error(
              { err: error, action: event.action, organizationId: row.organizationId },
              "organization change not audited",
            );
          }`;
}

// better-auth's organizationHooks see neither the caller nor /organization/leave
// (routes/crud-members.mjs leaveOrganization calls none), so the events are
// read from each endpoint's response in an after hook, which also runs for
// server-side auth.api calls (api/dispatch.mjs runAfterHooks).
function present(plan: OrganizationAuditPlan): string {
  return `
export const ORGANIZATION_AUDIT_ACTIONS = [
${actionList(plan)}] as const;
export type OrganizationAuditAction = (typeof ORGANIZATION_AUDIT_ACTIONS)[number];

const TARGET_KIND = {
${targetKindEntries()}} as const;
type TargetKind = (typeof TARGET_KIND)[keyof typeof TARGET_KIND];

// The name each target kind is recorded under; renamed through the audit
// module's organizationTargets answer, independently of TARGET_KIND, which
// drives control flow below and never renames.
const TARGET_NAMES: Readonly<Record<TargetKind, string>> = {
${targetNames(plan)}};

// Where the changed row sits in the endpoint's JSON response.
const ROW_AT = {
  response: "response",
  member: "member",
  invitation: "invitation",
} as const;
type RowAt = (typeof ROW_AT)[keyof typeof ROW_AT];

interface AuditedPath {
  readonly action: OrganizationAuditAction;
  readonly target: TargetKind;
  readonly rowAt: RowAt;
}

const AUDITED_PATHS: Readonly<Record<string, AuditedPath>> = {
${auditedPaths(plan)}};

// Server-only endpoints (auth.api.addMember) have no path; the auth.api call
// names them by operation id instead (api/dispatch.mjs getOperationId).
const AUDITED_OPERATIONS: Readonly<Record<string, AuditedPath>> = {
${auditedOperations(plan)}};

const CREATE_PATH = "${ORGANIZATION_ENDPOINT.create}";

interface ChangedRow {
  readonly id: string;
  readonly organizationId: string;
  readonly role: string | null;
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function stringField(value: unknown, key: string): string | null {
  const found = field(value, key);
  return typeof found === "string" && found !== "" ? found : null;
}

function auditedIn(
  table: Readonly<Record<string, AuditedPath>>,
  key: string,
): AuditedPath | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

// A server-only call reaches the matcher with no path and the handler with
// better-call's "virtual:" one (context.mjs), so a path miss falls back to the
// operation id, which both see.
function auditedCall(context: { path?: string }): AuditedPath | undefined {
  const byPath = context.path === undefined ? undefined : auditedIn(AUDITED_PATHS, context.path);
  if (byPath !== undefined) return byPath;
  const operationId = stringField(context, "operationId");
  return operationId === null ? undefined : auditedIn(AUDITED_OPERATIONS, operationId);
}

function changedRow(returned: unknown, audited: AuditedPath): ChangedRow | null {
  const row =
    audited.rowAt === ROW_AT.response ? returned : field(returned, audited.rowAt);
  const id = stringField(row, "id");
  const organizationId =
    audited.target === TARGET_KIND.organization ? id : stringField(row, "organizationId");
  if (id === null || organizationId === null) return null;
  return { id, organizationId, role: stringField(row, "role") };
}

// A client-sent id is constrained before it is adopted (@anbase/logger).
function requestIdOf(headers: Headers | undefined): string {
  return resolveRequestId(headers?.get(REQUEST_ID_HEADER) ?? null);
}

// A server-side createOrganization without a session names its user in the body.
function metadataOf(
  path: string | undefined,
  row: ChangedRow,
  body: unknown,
  signedIn: boolean,
): Record<string, string> | undefined {
  const onBehalfOf = path === CREATE_PATH && !signedIn ? stringField(body, "userId") : null;
  if (onBehalfOf !== null) return { userId: onBehalfOf };
  return row.role === null ? undefined : { role: row.role };
}

const organizationAudit = {
  id: "organization-audit",
  hooks: {
    after: [
      {
        matcher: (context) => auditedCall(context) !== undefined,
        handler: createAuthMiddleware(async (context) => {
          const path = context.path;
          const audited = auditedCall(context);
          if (audited === undefined) return;
          const row = changedRow(context.context.returned, audited);
          if (row === null) {
            auditLogger.warn(
              { path, action: audited.action },
              "organization change not audited: unexpected response shape",
            );
            return;
          }
          const session = await getSessionFromCtx(context);
          const actor: AppAuditEvent["actor"] = session
            ? { kind: SESSION_ACTOR_KIND, id: session.user.id }
            : { kind: SERVER_ACTOR_KIND, id: SERVER_ACTOR_ID };
          const event: AppAuditEvent = {
            action: audited.action,
            actor,
            targets: [{ kind: TARGET_NAMES[audited.target], id: row.id }],
            scopeId: row.organizationId,
            surface: AUTH_SURFACE,
            requestId: requestIdOf(context.headers),
            metadata: metadataOf(path, row, context.body, session !== null),
          };
          // Loaded here, not at the top: audit.ts reads its cursor key when it
          // loads, and better-auth's schema generator loads auth.ts without one.
${appendCall(plan)}
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

export const ${ORGANIZATION_AUDIT_FILE.exported} = [
  organizationAudit,
] as const satisfies readonly BetterAuthPlugin[];
${personalAudit(plan)}`;
}

function loggerLines(scope: string): string {
  return `import { createLogger, REQUEST_ID_HEADER, resolveRequestId } from "@anbase/logger";
import { config } from "${sharedConfigSpecifier(scope)}";
`;
}

const LOGGER_SETUP = `
const auditLogger = createLogger({ name: "organization-audit", level: config.log.level });
`;

/** The wholly generated plugin list auth-organization.ts spreads into its plugins. */
export function organizationAuditSource(
  plan: OrganizationAuditPlan | null,
  scope: string,
): string {
  if (plan === null) return ABSENT;
  const typesImport = plan.checkedByTypes
    ? "AppAuditEvent, AuditActorKind, AuditSurface"
    : "AppAuditEvent";
  return `${loggerLines(scope)}import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import type { ${typesImport} } from "./audit";

// Every organization change made through better-auth writes one audit row,
// scoped to the organization: its endpoints, the server-only addMember and the
// personal organization made at sign-up. Server-side auth.api calls without a
// session are recorded as SERVER_ACTOR_KIND.
const AUTH_SURFACE = ${literal(plan.surface, "AuditSurface", plan)};
const SESSION_ACTOR_KIND = ${literal(plan.sessionActorKind, "AuditActorKind", plan)};
const SERVER_ACTOR_KIND = ${literal(plan.serverActorKind, "AuditActorKind", plan)};
const SERVER_ACTOR_ID = ${JSON.stringify(plan.serverActorId)};
${LOGGER_SETUP}${present(plan)}`;
}
