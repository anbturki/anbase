/**
 * The consent screen. The MCP authorization spec asks it to show where the
 * answer goes (the redirect URI's host, or the app's own scheme) and to warn
 * when that is a loopback address, since any local process can claim one.
 * The app's name is its own claim, so its client id is shown beside it.
 */
export const OAUTH_CONSENT = `"use client";

import { LOOPBACK_HOSTS } from "@anbase/auth";
import { useAuthConfig, useAuthElements } from "@anbase/auth-ui";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";

// A native app's private-use scheme (com.example.app:/callback) has no host.
function destinationOf(uri: string): string | null {
  if (!URL.canParse(uri)) return null;
  const url = new URL(uri);
  return url.hostname === "" ? url.protocol : url.hostname;
}

function clientName(data: unknown): string | null {
  if (typeof data !== "object" || data === null || !("client_name" in data)) {
    return null;
  }
  return typeof data.client_name === "string" ? data.client_name : null;
}

export function OAuthConsent({
  clientId,
  scope,
  redirectUri,
  refused,
}: {
  clientId: string;
  scope: string;
  redirectUri: string;
  refused: boolean;
}) {
  const { messages } = useAuthConfig();
  const elements = useAuthElements("oauthConsent");
  const [name, setName] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const destination = destinationOf(redirectUri);
  const scopes = scope.split(" ").filter((entry) => entry !== "");

  useEffect(() => {
    if (refused || clientId === "") return;
    authClient.oauth2.publicClient({ query: { client_id: clientId } }).then(
      ({ data }) => setName(clientName(data)),
      () => setName(null),
    );
  }, [refused, clientId]);

  async function answer(accept: boolean) {
    setPending(true);
    const { error } = await authClient.oauth2.consent({ accept });
    if (error === null) return;
    setPending(false);
    setFailed(true);
  }

  if (refused || destination === null || clientId === "") {
    return (
      <main className={elements.root}>
        <p role="alert" className={elements.error}>
          {messages.oauthRequestInvalid}
        </p>
      </main>
    );
  }

  return (
    <main className={elements.root}>
      <h1 className={elements.title}>
        {messages.oauthConsentTitle.replace("{client}", name ?? clientId)}
      </h1>
      <p className={elements.text}>
        {messages.oauthConsentClientId.replace("{clientId}", clientId)}
      </p>
      <p className={elements.text}>{messages.oauthConsentScopes}</p>
      <ul className={elements.text}>
        {scopes.map((entry) => (
          <li key={entry}>{messages.oauthScopeLabels[entry] ?? entry}</li>
        ))}
      </ul>
      <p className={elements.text}>
        {messages.oauthConsentReturn.replace("{host}", destination)}
      </p>
      {LOOPBACK_HOSTS.includes(destination) ? (
        <p role="note" className={elements.status}>
          {messages.oauthConsentLocal}
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className={elements.error}>
          {messages.oauthRequestInvalid}
        </p>
      ) : null}
      <div className={elements.actions}>
        <button
          type="button"
          disabled={pending}
          onClick={() => answer(true)}
          className={elements.primaryButton}
        >
          {messages.oauthConsentAllow}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => answer(false)}
          className={elements.secondaryButton}
        >
          {messages.oauthConsentDeny}
        </button>
      </div>
    </main>
  );
}
`;
