import { INVITATION_LINK_KEY, sentLinksSpecifier } from "./sent-links";

// The id is better-auth's generated invitation id; anything else is refused
// before it reaches the actions.
export function invitationPageSource(scope: string): string {
  return `import { SENT_LINKS } from "${sentLinksSpecifier(scope)}";
import { InvitationActions } from "@/components/auth/invitation-actions";

// Organization invitations link here, at SENT_LINKS.${INVITATION_LINK_KEY}.published:
// move this file with it. Copy comes from the auth config's messages.
const INVITATION_ID = /^[A-Za-z0-9_-]{1,128}$/;

type SearchParams = Record<string, string | string[] | undefined>;

function invitationId(value: SearchParams[string]): string | null {
  if (typeof value !== "string" || !INVITATION_ID.test(value)) return null;
  return value;
}

export default async function InvitationPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const query = SENT_LINKS.${INVITATION_LINK_KEY}.query;
  const id = invitationId((await searchParams)[query]);
  return <InvitationActions invitationId={id} />;
}
`;
}

export const INVITATION_ACTIONS = `"use client";

import {
  type OrganizationPort,
  useAuthConfig,
  useAuthElements,
  useOrganizationPort,
} from "@anbase/auth-ui";
import Link from "next/link";
import { useState } from "react";

const OUTCOMES = ["accepted", "declined"] as const;
type Outcome = (typeof OUTCOMES)[number];
const OUTCOME = {
  accepted: "accepted",
  declined: "declined",
} as const satisfies Record<Outcome, Outcome>;

const RESPONSES = {
  accepted: "acceptInvitation",
  declined: "rejectInvitation",
} as const satisfies Record<Outcome, keyof OrganizationPort>;

export function InvitationActions({
  invitationId,
}: {
  invitationId: string | null;
}) {
  const organization = useOrganizationPort();
  const { messages, errorMessage, redirect } = useAuthConfig();
  const elements = useAuthElements("invitation");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const outcomeMessages = {
    accepted: messages.invitationAccepted,
    declined: messages.invitationDeclined,
  } satisfies Record<Outcome, string>;

  async function respond(next: Outcome) {
    if (invitationId === null) return;
    setPending(true);
    setError(null);
    try {
      const result = await organization[RESPONSES[next]]({ invitationId });
      if (result.error) {
        setError(errorMessage(result.error));
        return;
      }
      setOutcome(next);
    } finally {
      setPending(false);
    }
  }

  const status = outcome === null ? "" : outcomeMessages[outcome];

  return (
    <main className={elements.root}>
      <h1 className={elements.title}>{messages.invitationTitle}</h1>
      <p role="status" className={elements.status}>
        {status}
      </p>
      <p role="alert" className={elements.error}>
        {error ?? ""}
      </p>
      {invitationId === null ? (
        <p className={elements.text}>{messages.invitationInvalid}</p>
      ) : null}
      {invitationId !== null && outcome === null ? (
        <>
          <p className={elements.text}>{messages.invitationPrompt}</p>
          <div className={elements.actions}>
            <button
              type="button"
              className={elements.primaryButton}
              disabled={pending}
              onClick={() => respond(OUTCOME.accepted)}
            >
              {messages.invitationAccept}
            </button>
            <button
              type="button"
              className={elements.secondaryButton}
              disabled={pending}
              onClick={() => respond(OUTCOME.declined)}
            >
              {messages.invitationDecline}
            </button>
          </div>
        </>
      ) : null}
      {outcome === null ? null : (
        <Link href={redirect.fallback} className={elements.link}>
          {messages.invitationContinue}
        </Link>
      )}
    </main>
  );
}
`;
