/**
 * better-auth's organization plugin endpoints the generated code hooks, as
 * paths under the auth mount (plugins/organization/routes/*.mjs).
 */
export const ORGANIZATION_ENDPOINT = {
  create: "/organization/create",
  update: "/organization/update",
  delete: "/organization/delete",
  checkSlug: "/organization/check-slug",
  inviteMember: "/organization/invite-member",
  acceptInvitation: "/organization/accept-invitation",
  rejectInvitation: "/organization/reject-invitation",
  cancelInvitation: "/organization/cancel-invitation",
  removeMember: "/organization/remove-member",
  updateMemberRole: "/organization/update-member-role",
  leave: "/organization/leave",
} as const;

/**
 * Server-only organization endpoints, which better-auth creates without a path
 * (plugins/organization/routes/crud-members.mjs addMember), so no HTTP route
 * reaches them and a hook sees no context.path. An auth.api call names them
 * by operation id instead: the endpoint's openapi operationId, else its
 * auth.api key (api/dispatch.mjs getOperationId).
 */
export const ORGANIZATION_OPERATION = {
  addMember: ["addOrganizationMember", "addMember"],
} as const;

/** The invitation status better-auth stores until an invitation is answered (plugins/organization/schema.mjs). */
export const PENDING_INVITATION_STATUS = "pending";

/** What cancelInvitation sets (plugins/organization/routes/crud-invites.mjs). */
export const CANCELED_INVITATION_STATUS = "canceled";
