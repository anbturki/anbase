import { CLIENT_DIR } from "../paths";
import { MCP_OAUTH_LINK_KEYS } from "./mcp-oauth-links";

const AUTH_COMPONENTS_DIR = `${CLIENT_DIR}/src/components/auth`;

export const OAUTH_CONTINUE_PATH = `${AUTH_COMPONENTS_DIR}/oauth-continue.tsx`;
export const OAUTH_CONSENT_PATH = `${AUTH_COMPONENTS_DIR}/oauth-consent.tsx`;
export const FRAME_GUARD_PATH = `${CLIENT_DIR}/src/lib/frame-guard.ts`;

/**
 * RFC 9700 section 4.16: the consent screen must not be framed by another
 * site. Fetch Metadata tells a framed page load apart (Sec-Fetch-Dest is
 * iframe or frame); the page's own fetch() calls carry `empty`, so only the
 * page load can be checked.
 */
export const FRAME_GUARD = `// A document loaded into a frame, embed or object is requested with this
// Sec-Fetch-Dest (w3c.github.io/webappsec-fetch-metadata); a top-level page
// load carries \`document\`.
const FRAMED_DESTINATIONS: readonly string[] = [
  "iframe",
  "frame",
  "embed",
  "object",
];

/** True when the page is being loaded inside another page's frame. */
export function isFramedRequest(headers: Pick<Headers, "get">): boolean {
  return FRAMED_DESTINATIONS.includes(headers.get("sec-fetch-dest") ?? "");
}
`;

/** Serves the published authorization server metadata through the forwarder. */
// OPTIONS only with CORS on: otherwise Next answers it with its own 204
// (route-modules/app-route/helpers/auto-implement-methods.js).
export function serverMetadataRouteSource(cors: boolean): string {
  const options = cors ? "export const OPTIONS = forwardSentLink;\n" : "";
  return `import { forwardSentLink } from "@/lib/sent-link-proxy";

export const GET = forwardSentLink;
${options}`;
}

export function continuePageSource(signInPath: string): string {
  return `import { headers } from "next/headers";
import { OAuthContinue } from "@/components/auth/oauth-continue";
import { isFramedRequest } from "@/lib/frame-guard";

// better-auth sends a signed-out user here (loginPage, at
// SENT_LINKS.${MCP_OAUTH_LINK_KEYS.continuePage}.published: move this file with it).
// A signed-out user goes to the sign-in page and comes back through the auth
// config's redirect parameter.
const SIGN_IN_PATH = "${signInPath}";

export default async function OAuthContinuePage() {
  const refused = isFramedRequest(await headers());
  return <OAuthContinue signInPath={SIGN_IN_PATH} refused={refused} />;
}
`;
}

// The signed query stays in the address bar: the auth client's
// oauthProviderClient plugin reads it from window.location.search and sends
// it with every POST, which is how better-auth resumes the flow.
export const OAUTH_CONTINUE = `"use client";

import { useAuthConfig, useAuthElements } from "@anbase/auth-ui";
import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";

// better-auth clears prompt=login only on a sign-in request carrying the
// signed query, so resuming one here would send the browser straight back.
const PROMPT_LOGIN = "login";

function asksForNewSignIn(): boolean {
  const prompt = new URLSearchParams(window.location.search).get("prompt");
  return (prompt ?? "").split(" ").includes(PROMPT_LOGIN);
}

async function resume(signInPath: string, param: string): Promise<boolean> {
  const session = await authClient.getSession();
  if (!session.data) {
    const here = \`\${window.location.pathname}\${window.location.search}\`;
    const query = new URLSearchParams({ [param]: here });
    window.location.replace(\`\${signInPath}?\${query}\`);
    return true;
  }
  if (asksForNewSignIn()) return false;
  const { error } = await authClient.oauth2.continue({ postLogin: true });
  return error === null;
}

export function OAuthContinue({
  signInPath,
  refused,
}: {
  signInPath: string;
  refused: boolean;
}) {
  const { messages, redirect } = useAuthConfig();
  const elements = useAuthElements("oauthContinue");
  const [failed, setFailed] = useState(refused);
  const started = useRef(false);

  useEffect(() => {
    if (refused || started.current) return;
    started.current = true;
    resume(signInPath, redirect.param).then(
      (ok) => setFailed(!ok),
      () => setFailed(true),
    );
  }, [refused, signInPath, redirect.param]);

  return (
    <main className={elements.root}>
      <h1 className={elements.title}>{messages.oauthContinueTitle}</h1>
      {failed ? (
        <p role="alert" className={elements.error}>
          {messages.oauthRequestInvalid}
        </p>
      ) : (
        <p role="status" className={elements.status}>
          {messages.oauthContinueWorking}
        </p>
      )}
    </main>
  );
}
`;

export const CONSENT_PAGE = `import { headers } from "next/headers";
import { OAuthConsent } from "@/components/auth/oauth-consent";
import { isFramedRequest } from "@/lib/frame-guard";

// better-auth asks for consent here (consentPage, at
// SENT_LINKS.${MCP_OAUTH_LINK_KEYS.consentPage}.published: move this file with it). The
// query is signed: a changed value makes the answer fail, never widens it.
type SearchParams = Record<string, string | string[] | undefined>;

function single(value: SearchParams[string]): string {
  return typeof value === "string" ? value : "";
}

export default async function OAuthConsentPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  return (
    <OAuthConsent
      refused={isFramedRequest(await headers())}
      clientId={single(params.client_id)}
      scope={single(params.scope)}
      redirectUri={single(params.redirect_uri)}
    />
  );
}
`;
