import type { Ctx } from "@anbase/scaffold";
import { CLIENT_DIR } from "../paths";
import { warn } from "../warnings";
import { frameHeadersGap } from "./frame-headers";
import {
  magicLinkPagePath,
  SENT_LINK_KEYS,
  sentLinksSpecifier,
} from "./sent-links";
import { COOKIE_SAME_SITE, type CookieSameSite } from "./sets";

const AUTH_COMPONENTS_DIR = `${CLIENT_DIR}/src/components/auth`;

export const SIGN_IN_LINK_CONFIRM_PATH = `${AUTH_COMPONENTS_DIR}/sign-in-link-confirm.tsx`;
export const AUTH_ERROR_NOTICE_PATH = `${AUTH_COMPONENTS_DIR}/auth-error-notice.tsx`;

/** Where the emailed sign-in link lands when the link is confirmed on a page. */
export function signInLinkPagePath(prefix: string): string {
  return magicLinkPagePath(prefix);
}

// better-auth's magic-link verify reads these (plugins/magic-link/index.mjs);
// nothing else in the query is carried into the form.
const TOKEN_FIELD = "token";
const LINK_FIELDS = [
  "callbackURL",
  "newUserCallbackURL",
  "errorCallbackURL",
] as const;

// same-origin, not no-referrer: a no-referrer page posts its form with
// `Origin: null` (fetch.spec.whatwg.org, "append a request Origin header"),
// which the confirm route refuses. same-origin still sends no Referer, and so
// no token, to any other origin (w3.org/TR/referrer-policy, "same-origin").
const PAGE_REFERRER = "same-origin";

interface Framing {
  readonly confirmPage: boolean;
  readonly cookieSameSite: CookieSameSite;
  readonly prefix: string;
}

/**
 * A Lax or Strict session cookie set by a framed, cross-site POST is ignored
 * (RFC 6265bis-22 section 5.7, step 18.2.4), so a page another site frames
 * cannot sign the visitor in. With SameSite=None it can, and only frame
 * headers stop it: @anbase/next's withPreset sends them unless turned off.
 */
export async function warnIfFramable(
  ctx: Ctx,
  framing: Framing,
): Promise<void> {
  const exposed = framing.cookieSameSite === COOKIE_SAME_SITE.none;
  if (!framing.confirmPage || !exposed) return;
  const gap = await frameHeadersGap(ctx, `${framing.prefix}/:path*`);
  if (gap === null) return;
  warn(
    ctx,
    gap.code,
    `auth: with cookieSameSite=none another site can frame ${framing.prefix}/sign-in-link and sign the visitor in; ${gap.reason}.`,
    gap.hint,
  );
}

export function signInLinkPageSource(scope: string): string {
  return `import { SENT_LINKS } from "${sentLinksSpecifier(scope)}";
import type { Metadata } from "next";
import { SignInLinkConfirm } from "@/components/auth/sign-in-link-confirm";

// The emailed sign-in link opens this page (SENT_LINKS.${SENT_LINK_KEYS.magicLinkVerify}.published;
// move this file with it). Opening it spends nothing: Continue posts the
// link's fields to SENT_LINKS.${SENT_LINK_KEYS.magicLinkConfirm}.published, which signs in, so a
// mail scanner that follows the link leaves it unused.
export const metadata: Metadata = { referrer: "${PAGE_REFERRER}" };

const TOKEN_FIELD = "${TOKEN_FIELD}";
const LINK_FIELDS = [TOKEN_FIELD, ${LINK_FIELDS.map((field) => `"${field}"`).join(", ")}] as const;

type SearchParams = Record<string, string | string[] | undefined>;
type Field = readonly [string, string];

function linkFields(params: SearchParams): Field[] {
  const fields: Field[] = [];
  for (const name of LINK_FIELDS) {
    const value = params[name];
    if (typeof value === "string") fields.push([name, value]);
  }
  return fields;
}

export default async function SignInLinkPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const fields = linkFields(await searchParams);
  const complete = fields.some(([name]) => name === TOKEN_FIELD);
  return (
    <SignInLinkConfirm
      action={SENT_LINKS.${SENT_LINK_KEYS.magicLinkConfirm}.published}
      fields={complete ? fields : null}
    />
  );
}
`;
}

export const SIGN_IN_LINK_CONFIRM = `"use client";

import { useAuthConfig, useAuthElements } from "@anbase/auth-ui";

type Field = readonly [string, string];

// A plain form, rendered on the server, so it works without JavaScript.
export function SignInLinkConfirm({
  action,
  fields,
}: {
  action: string;
  fields: readonly Field[] | null;
}) {
  const { messages } = useAuthConfig();
  const elements = useAuthElements("signInLink");
  return (
    <main className={elements.root}>
      <h1 className={elements.title}>{messages.signInLinkTitle}</h1>
      {fields === null ? (
        <p role="alert" className={elements.error}>
          {messages.signInLinkInvalid}
        </p>
      ) : (
        <p className={elements.text}>{messages.signInLinkPrompt}</p>
      )}
      {fields !== null ? (
        <form method="post" action={action} className={elements.actions}>
          {fields.map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <button type="submit" className={elements.primaryButton}>
            {messages.signInLinkContinue}
          </button>
        </form>
      ) : null}
    </main>
  );
}
`;

// better-auth's own /error page accepts the same code shape (dist/api/routes/error.mjs).
export const ERROR_PAGE = `import { AuthErrorNotice } from "@/components/auth/auth-error-notice";

// better-auth sends a failed sign-in here as ?error=<code> (onAPIError.errorURL
// in the backend's auth config), at SENT_LINKS.errorPage.published: move this
// file with it. Copy and classes come from the auth config.
const ERROR_CODE = /^[A-Za-z0-9_-]+$/;
const UNKNOWN_ERROR = "UNKNOWN";

type SearchParams = Record<string, string | string[] | undefined>;

function errorCode(value: SearchParams[string]): string {
  if (typeof value !== "string" || !ERROR_CODE.test(value)) return UNKNOWN_ERROR;
  return value;
}

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return <AuthErrorNotice code={errorCode((await searchParams).error)} />;
}
`;

export const AUTH_ERROR_NOTICE = `"use client";

import { useAuthConfig, useAuthElements } from "@anbase/auth-ui";
import Link from "next/link";

export function AuthErrorNotice({ code }: { code: string }) {
  const { messages, redirect } = useAuthConfig();
  const elements = useAuthElements("error");
  return (
    <main className={elements.root}>
      <h1 className={elements.title}>{messages.authErrorTitle}</h1>
      <p className={elements.text}>
        {messages.authErrorCode}: <code className={elements.code}>{code}</code>
      </p>
      <Link href={redirect.fallback} className={elements.link}>
        {messages.authErrorHome}
      </Link>
    </main>
  );
}
`;
