"use client";

import { type AuthResult, useAuthPort } from "./auth-port";

export interface ActiveOrganization {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly logo?: string | null;
}

export interface ActiveOrganizationState {
  /** Null when the session has no active organization. */
  readonly organization: ActiveOrganization | null;
  readonly isPending: boolean;
}

/**
 * Organization membership behind the auth library. `useActive` is a React
 * hook the adapter supplies (better-auth's `useActiveOrganization`, say):
 * call it only through `useActiveOrganization`.
 */
export interface OrganizationPort {
  useActive(): ActiveOrganizationState;
  /** Null clears the active organization. */
  setActive(input: { organizationId: string | null }): AuthResult;
  acceptInvitation(input: { invitationId: string }): AuthResult;
  rejectInvitation(input: { invitationId: string }): AuthResult;
}

/** The port's organization group; throws when the port has none, which is a wiring mistake. */
export function useOrganizationPort(): OrganizationPort {
  const { organization } = useAuthPort();
  if (!organization) {
    throw new Error(
      "useOrganizationPort: the AuthPort has no organization group; turn organizations on in the auth wiring.",
    );
  }
  return organization;
}

/** The signed-in user's active organization, re-rendering when it changes. */
export function useActiveOrganization(): ActiveOrganizationState {
  return useOrganizationPort().useActive();
}
