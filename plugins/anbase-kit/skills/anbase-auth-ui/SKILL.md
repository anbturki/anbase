---
name: anbase-auth-ui
description: 'Use `@anbase/auth-ui` (`AuthPort`/`useAuthPort`) whenever a project needs sign-in/sign-up/OTP/magic-link/OAuth/passkey UI (passkey sign-in with browser autofill, adding, listing and deleting passkeys), or the signed-in user''s active organization (`useActiveOrganization`, switching organizations, accepting an invitation) - a library-agnostic port that a project wires its own auth library behind, once, at its composition root. Never call an auth library''s client (better-auth, Clerk, etc.) directly from a screen component - always go through `useAuthPort()`. The actual screens (sign-in-form, sign-up-form, magic-link-form, otp-request-form, otp-verify-form, oauth-provider-row, passkey-sign-in-button, passkey-manager) ship as `@anbase/cli` registry items (`anbase component add sign-in-form`), not from this package - this package is the port plus a small screen config (`resolveAuthConfig`/`useAuthConfig`: copy, redirect, OTP length, which methods show).'
---

# @anbase/auth-ui

A small, versioned port for auth UI: `AuthPort` (the interface), `AuthPortContext` +
`useAuthPort()` (the seam), mirroring `packages/components/src/theme/theme-port.ts`'s
exact idiom already established in `@anbase/components`.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports

- `AuthPort` - seven **optional** groups: `password.signIn`/`password.signUp`,
  `emailCode.send`/`emailCode.verify`, `emailLink.send`, `social.start`,
  `passkey`, `organization` and `session` (below). `emailCode.send` takes an optional
  `callbackUrl`: where a sign-in link in the same message lands, when the
  project sends the code and the link together. A port
  supplies only the groups its project enables (a passwordless product simply
  has no `password`). Every method returns `Promise<{ error: AuthFlowError |
  null }>` (`AuthResult`) - **never throws**, matching Clerk's current ("Core
  3") API shape and leaving no thrown error to catch.
- `AUTH_METHODS` (`["password", "emailCode", "emailLink", "social", "passkey"] as const`)
  / `AuthMethod`, and `authMethods(port, allowed?)` - the groups the port
  implements, in `allowed` order. An explicit `allowed` naming a group the port
  lacks throws: that is wiring drift, not something to hide.
- `AuthFlowError` - `{ message: string; code?: string }`.
- `AuthPortContext` / `useAuthPort()` - throws outside a provider, same as
  `useThemePort()`. Always import `useAuthPort`, never an auth library's own hooks
  directly - that's the seam that keeps swapping the underlying library a one-file
  change.
- `AuthPortProvider` - `AuthPortContext.Provider` re-exported under a nicer name.
- `resolveAuthConfig(input)` -> `AuthConfig`, resolved once at the composition
  root (defaults, then the project's partial overrides) and provided with
  `AuthConfigProvider`; screens read it with `useAuthConfig()`, which returns
  `DEFAULT_AUTH_CONFIG` when no provider is mounted. Fields:
  - `methods?` - allow-list and order over what the port implements.
  - `redirect: { fallback = "/", param = "next", isSafe }` - `isSafe`
    **fails closed** by default (`() => false`, every requested target falls
    back) so this package stays dependency-free; pass `@anbase/next`'s
    `isSafeRedirectTarget`. `resolveRedirect(config.redirect, url)` applies it.
  - `messages: AuthMessages` - a flat set of every label, validation message
    and button, including the organization invitation screen's
    (`invitationTitle`, `invitationInvalid`, `invitationPrompt`,
    `invitationAccept`, `invitationDecline`, `invitationAccepted`,
    `invitationDeclined`, `invitationContinue`); pass a partial override, or a whole set such as the exported
    `AUTH_MESSAGES_AR` (`AUTH_MESSAGES_EN` is the default). `linkSent` and
    `continueWith` carry `{email}`/`{provider}` placeholders. Direction (RTL)
    is the app's `<html dir>`, not this package's concern.
  - `errorMessage(error)` - maps an `AuthFlowError` to display text; defaults
    to `error.message`.
  - `emailCode.length` (default 6) - must match the server's OTP length.
  - `locale` (default `en`) - picks the message set, layered key by key:
    English, then the bundled set (`AUTH_LOCALE_MESSAGES`: `en`, `ar`) of
    the tag's primary language (`ar-SA` finds `ar`) and of the tag itself,
    then `localeMessages` for the language and the tag, then `messages`.
    Tags compare case-insensitively. `localeMessages` is
    `Record<tag, Partial<AuthMessages>>` and merges over the bundles: an
    `ar` entry holding only `signIn` changes one Arabic string, and an `fr`
    entry adds French over English. The resolved `AuthConfig.locale` names
    the tag.
    `messagesForLocale(tag, overrides?)` is the same lookup on its own.
  - `appearance` - class names for the pages the `auth` module generates,
    as Clerk's `appearance.elements` does: `elements` for every page and
    `pages.<page>.elements` (`AUTH_PAGES`: `signInLink`, `error`,
    `invitation`, `oauthContinue`, `oauthConsent`) over it, keyed by `AUTH_ELEMENTS` (`root`, `title`,
    `text`, `status`, `error`, `actions`, `primaryButton`,
    `secondaryButton`, `link`, `code`). A class set for a part replaces the
    default for that part. `useAuthElements(page)` (or `authElements(appearance,
    page)`) gives a page its classes: `DEFAULT_AUTH_APPEARANCE.elements`
    (`root`: `flex h-full flex-1 flex-col items-center justify-center`,
    `actions`: `flex gap-2`), then `elements`, then the page's own.
  - `locale` and `appearance` are optional on `AuthConfig`, so a config
    built by hand without `resolveAuthConfig` still type-checks and gets the
    default classes.
- `AuthPort.session?` (`SessionPort`) - `signOut()` returning `AuthResult`;
  `useSessionPort()` returns it and throws when the port has none.
- `AuthPort.passkey?` (`PasskeyPort`), `usePasskeySignIn`, `usePasskeys`,
  `usePasskeyAutocomplete`, `passkeySupport`, `PASSKEY_AUTOCOMPLETE`,
  `PASSKEY_ERROR_CODES`, `isPasskeyCancelled`, `PASSKEY_NOTICES` - see
  "Passkeys" below.
- `useAuthMethod(method)` - the port's group when it exists and the config
  allows it, else `null`. A screen renders nothing for `null`, so a page can
  compose every screen and let the port and config decide what shows.
- `AuthPort.organization?` (`OrganizationPort`) - optional, like every group:
  `useActive()` (a React hook the adapter supplies), `setActive({
  organizationId })` (`null` clears it), `acceptInvitation({ invitationId })`,
  `rejectInvitation({ invitationId })`, each returning `AuthResult`.
- `useActiveOrganization()` -> `{ organization: { id, name, slug, logo? } |
  null, isPending }` - the signed-in user's active organization, re-rendering when
  it changes. Always call this, never the adapter's `useActive` directly.
- `useOrganizationPort()` - the port's `organization` group; **throws** when
  the port has none, because a screen asking for organizations in an app
  that never wired them is a wiring mistake, not a state to render.

## The active organization

`anbase upgrade auth --answer auth.organizations=true --apply` (see the
`anbase-auth` skill's "Applying and changing organizations and API keys")
adds an `organization` group to the generated
`apps/client/src/lib/auth-port.ts`, backed by better-auth's
`organizationClient()`. In a hand-wired project, supply the group yourself:

```tsx
import type { ActiveOrganizationState, AuthPort } from "@anbase/auth-ui";

function useActiveOrganization(): ActiveOrganizationState {
  const { data, isPending } = authClient.useActiveOrganization();
  if (!data) return { organization: null, isPending };
  return { organization: { id: data.id, name: data.name, slug: data.slug }, isPending };
}

export const authPort: AuthPort = {
  // ...sign-in groups
  organization: {
    useActive: useActiveOrganization,
    setActive: async ({ organizationId }) =>
      toResult(await authClient.organization.setActive({ organizationId })),
    acceptInvitation: async ({ invitationId }) =>
      toResult(await authClient.organization.acceptInvitation({ invitationId })),
    rejectInvitation: async ({ invitationId }) =>
      toResult(await authClient.organization.rejectInvitation({ invitationId })),
  },
};
```

A screen then reads and switches it:

```tsx
"use client";

import { useActiveOrganization, useOrganizationPort } from "@anbase/auth-ui";

export function ActiveOrganizationName() {
  const { organization, isPending } = useActiveOrganization();
  if (isPending) return null;
  return <span>{organization?.name ?? "No organization"}</span>;
}

export function LeaveOrganizationView() {
  const { setActive } = useOrganizationPort();
  return (
    <button type="button" onClick={() => setActive({ organizationId: null })}>
      Personal view
    </button>
  );
}
```

The active organization is a convenience for the UI, never an authorization
check: the backend re-checks membership on every request (`anbase-auth`'s
`createMembershipGuard`).

## Signing out

The generated `auth-port.ts` always has a `session` group
(`signOut: async () => toResult(await authClient.signOut())`). A button:

```tsx
"use client";

import { useAuthConfig, useSessionPort } from "@anbase/auth-ui";
import { useRouter } from "next/navigation";

export function SignOutButton() {
  const { signOut } = useSessionPort();
  const { messages, redirect } = useAuthConfig();
  const router = useRouter();
  async function onClick() {
    const { error } = await signOut();
    if (error === null) router.push(redirect.fallback);
  }
  return (
    <button type="button" onClick={onClick}>
      {messages.signOut}
    </button>
  );
}
```

A hand-wired port adds `session: { signOut: ... }` itself; a port without
it makes `useSessionPort()` throw.

## Passkeys

Use these for passkey sign-in (Face ID, Touch ID, Windows Hello, a phone or
a security key) and for an account page where the user adds and deletes
passkeys. The `auth` module's `auth.passkey=true` generates the `passkey`
group (see the `anbase-auth` skill's "Passkey sign-in"); a hand-wired
project supplies it itself. Without the group every hook below reports
unavailable and the screens render nothing.

```ts
export interface PasskeyPort {
  signIn(input: { autoFill?: boolean }): AuthResult; // autoFill: a conditional (autofill) request
  register(input: { name?: string }): AuthResult;    // adds a passkey to the signed-in user
  list(): Promise<{ passkeys: readonly PasskeySummary[]; error: AuthFlowError | null }>;
  remove(input: { id: string }): AuthResult;
}
// PasskeySummary: { id, name: string | null, createdAt: Date | null, backedUp: boolean }
```

`PASSKEY_ERROR_CODES` are the codes a passkey adapter answers with:

| Code | Means | The hooks |
|---|---|---|
| `PASSKEY_CANCELLED` (`cancelled`) | the user dismissed the prompt, or it timed out | show nothing |
| `PASSKEY_ABORTED` (`aborted`) | another ceremony on the page aborted this one | show nothing; the button retries once when an autofill request started first |
| `PASSKEY_EMAIL_NOT_VERIFIED` (`emailNotVerified`) | the server refuses to add a passkey to an unverified address | show `messages.passkeyEmailNotVerified` |
| `PASSKEY_USER_NOT_VERIFIED` (`userNotVerified`) | the device did not verify the user and the server requires it | show `messages.passkeyUserNotVerified` |

Any other code goes through the config's `errorMessage`
(`usePasskeyErrorText()` is that mapping on its own). `isPasskeyCancelled`
is true for the first two. The generated adapter maps better-auth's and the
browser's codes onto them.

| Export | What it does |
|---|---|
| `usePasskeySignIn({ onSignedIn, autoFill = true, autoFillRetryLimit = AUTOFILL_REARM_LIMIT })` | `{ available, pending, error, signIn() }`. `available` needs the group, the config's `methods` to allow `passkey`, and WebAuthn in the browser. With `autoFill` and conditional mediation supported, it starts `signIn({ autoFill: true })` on mount, so the browser offers passkeys in the identifier field's suggestions. An autofill failure other than a dismissal is shown in `error` and autofill starts again, until `autoFillRetryLimit` failures in a row (default `AUTOFILL_REARM_LIMIT`, 3). The button's `signIn()` sets autofill aside, retries once if a still-starting autofill request aborted it, and starts autofill again after a dismissal or failure. `onSignedIn` runs after either; navigation is yours. `error` is already display text |
| `usePasskeyAutocomplete(fallback)` | the identifier input's `autoComplete`: `fallback` plus the `webauthn` token while passkeys are on (`"email webauthn"`, `"tel webauthn"`; HTML autofill takes `webauthn` last, after the field name), else `fallback`. The autofill request needs an input whose autocomplete ends in `webauthn` on the page. `PASSKEY_AUTOCOMPLETE` (`"username webauthn"`) and `PASSKEY_AUTOCOMPLETE_TOKEN` are the constants |
| `usePasskeys()` | `{ available, passkeys, loading, pending, error, notice, refresh, register({ name? }), remove(id) }` for an account page; `register` and `remove` resolve `true` once done and the list reloaded; `notice` is `"added"` or `"deleted"` (`PASSKEY_NOTICES`) |
| `passkeySupport()` | `{ webAuthn, conditional }`: WebAuthn Level 3's `getClientCapabilities().conditionalGet` where the browser has it, else `isConditionalMediationAvailable()`; never throws |

```tsx
"use client";
import { resolveRedirect, useAuthConfig, usePasskeyAutocomplete, usePasskeySignIn } from "@anbase/auth-ui";

function SignIn() {
  const { messages, redirect } = useAuthConfig();
  const autoComplete = usePasskeyAutocomplete("email"); // "email webauthn" while passkeys are on
  const passkey = usePasskeySignIn({
    onSignedIn: () => window.location.assign(resolveRedirect(redirect, new URL(window.location.href))),
  });
  return (
    <>
      <input autoComplete={autoComplete} name="email" type="email" />
      {passkey.available && (
        <button disabled={passkey.pending} onClick={() => void passkey.signIn()} type="button">
          {messages.passkeySignIn}
        </button>
      )}
      {passkey.error && <p role="alert">{passkey.error}</p>}
    </>
  );
}
```

Ready-made screens: `anbase component add passkey-sign-in-button
passkey-manager` (copied source you own, on `@anbase/components`). The
`sign-in-form`, `magic-link-form` and `otp-request-form` items already set
their email field's `autoComplete` through `usePasskeyAutocomplete`, so a
`PasskeySignInButton` on the same page arms autofill for them.

| Screen | Props | Behaviour |
|---|---|---|
| `PasskeySignInButton` | every `Button` prop but `onClick`/`type` (`variant` default `outline`, `children` default `messages.passkeySignIn`), `onSignedIn` (default: go to the config's redirect), `autoFill` (default `true`), `autoFillRetryLimit`, `wrapperClassName`, `icon` (default a key icon) | renders nothing when unavailable; the error under it has `role="alert"` |
| `PasskeyManager` | section props (`className` merged), `showNameField` (default `true`), `formatDate` (default the config locale's medium date), `headingLevel` (`PASSKEY_HEADING_LEVELS`: `2` to `6`, default `2`), `icon` (default a key icon), `nameMaxLength` (default `DEFAULT_PASSKEY_NAME_MAX_LENGTH`, 64) | lists name, day added and "synced" (backed up), joined by `messages.passkeyDetailSeparator`; adds with an optional name (at most `nameMaxLength` characters); deletes after an inline confirm shaped like the APG alert dialog: focus starts on Cancel, both buttons are described by the question, Escape or Cancel closes it and returns focus to the row's Delete, after a delete focus moves to the section heading, and a failed delete keeps the confirm open with focus on Cancel (the Delete button is `aria-disabled` while pending, so focus never drops to the page); status in an `aria-live` region; tells a browser without WebAuthn so instead of showing the form |

Copy (en and ar bundled): `passkeySignIn`, `passkeysTitle`,
`passkeysEmpty`, `passkeyNameLabel`, `passkeyAdd`, `passkeyAdded`,
`passkeyDeleted`, `passkeyUnnamed`, `passkeyCreated` (`{date}`),
`passkeySynced`, `passkeyDelete`, `passkeyDeleteLabel` (`{name}`, the
delete button's accessible name), `passkeyDeleteConfirm` (`{name}`),
`passkeyDeleteCancel`, `passkeyUnsupported`, `passkeyDetailSeparator`
(` · `), `passkeyEmailNotVerified`, `passkeyUserNotVerified`. A complete
set typed `AuthMessages` must add them.

Gotchas:

- Autofill shows nothing unless the page has an input whose
  `autocomplete` ends in `webauthn` when the hook mounts, and the user
  already has a passkey for the site on that device; it is a quiet
  enhancement, so keep the button.
- Mount one `usePasskeySignIn` with `autoFill` per page: a second autofill
  request aborts the first.
- Adding a passkey needs a signed-in user whose email is verified (unless
  the project turned that off) and a recent session; the server answers
  `PASSKEY_EMAIL_NOT_VERIFIED` (403, shown as
  `messages.passkeyEmailNotVerified`) or better-auth's `SESSION_NOT_FRESH`
  (shown through `errorMessage`).

## Language and classes of the generated auth pages

The `auth` module's pages (`<prefix>/invitation`, `<prefix>/error`,
`<prefix>/sign-in-link`, and with `auth.mcpOAuth` `<prefix>/oauth/continue`
and `<prefix>/oauth/consent`) take their copy from `messages` and their classes
from `appearance.elements`, both set in the generated
`apps/client/src/lib/auth-config.ts`:

```ts
import { type AuthConfig, resolveAuthConfig } from "@anbase/auth-ui";
import { buttonVariants } from "@anbase/components";
import { isSafeRedirectTarget } from "@anbase/next";

export function authConfigFor(locale?: string): AuthConfig {
  return resolveAuthConfig({
    locale,
    redirect: { isSafe: isSafeRedirectTarget },
    messages: { invitationTitle: "Team invitation" },
    appearance: {
      elements: {
        primaryButton: buttonVariants(),
        secondaryButton: buttonVariants({ variant: "outline" }),
      },
    },
  });
}

export const authConfig = authConfigFor();
```

The generated provider calls `authConfigFor(locale)` with the `locale` prop
the root layout passes. With the `i18n` module applied (in either order) the
layout passes next-intl's request locale (`<AuthPortProvider
locale={locale}>`), so under `ar` the pages render `AUTH_MESSAGES_AR`, with
`dir="rtl"` from the layout's `<html>`. Another locale, and one page's own
classes:

```ts
resolveAuthConfig({
  locale,
  localeMessages: { fr: { signIn: "Se connecter" } },
  appearance: {
    pages: { invitation: { elements: { primaryButton: "btn-invite" } } },
  },
});
```

Keys a set leaves out stay English.

The default classes live in `@anbase/auth-ui`'s `dist`, and Tailwind v4 does
not scan `node_modules`, so the `auth` module adds `@source` lines for
`@anbase/auth-ui` to `apps/client/src/app/globals.css` (again after the `ui`
module rewrites that file). In a hand-wired project, add
`@source "../../node_modules/@anbase/auth-ui/dist";` yourself.

Adopting it in an existing project: `anbase upgrade auth --apply` merges
`auth-config.ts`, `auth-port-provider.tsx`, `auth-port.ts` and the page
files. In a managed project with `i18n`, `--apply` also adds
`locale={locale}` to the `<AuthPortProvider>` the root layout already has
(the dry run lists it under "After --apply"); it never wraps a layout you
unwrapped. A provider you edited to take no `locale` prop leaves the layout
as it is, with a `MANUAL_STEP` warning. A create-once project adds
`locale={locale}` by hand.

Upgrading to the release with the MCP OAuth pages: `AuthMessages` has 11 new
keys (`oauthContinueTitle`, `oauthContinueWorking`, `oauthRequestInvalid`,
`oauthConsentTitle` with `{client}`, `oauthConsentClientId` with
`{clientId}`, `oauthScopeLabels` (a `Record<scope, label>`, empty by default:
an unlabelled scope shows its name), `oauthConsentScopes`,
`oauthConsentReturn` with `{host}`, `oauthConsentLocal`, `oauthConsentAllow`,
`oauthConsentDeny`), in English and Arabic. As below, a partial set needs
nothing and a complete `AuthMessages` must add them.

Upgrading from 0.3.x: `AuthMessages` has 8 new keys (`signInLinkTitle`,
`signInLinkPrompt`, `signInLinkContinue`, `signInLinkInvalid`,
`authErrorTitle`, `authErrorCode`, `authErrorHome`, `signOut`). A
`Partial<AuthMessages>` passed to `resolveAuthConfig` needs nothing; a
complete set typed `AuthMessages` must add them, or become a partial set in
`localeMessages`.

## Deliberately not configurable here

Identifier types (phone/username), sign-up field schemas, layout slots,
per-slot `className` and `onSuccess`/`onError` events of the sign-in
screens are left to the copied screen source, which the consumer owns and
edits (`appearance.elements` covers only the pages the `auth` module
generates). Prior art backs
this: Clerk deprecated its slot-per-step Clerk Elements layer for plain
hooks, and Supabase Auth UI's single view-switching component was archived;
the embeddable kits that last (Better Auth UI) resolve a small config once
and leave markup to the consumer.

## Why the adapter is NOT in this package

Unlike `theme-port`'s adapter (`next-themes-adapter.tsx`, baked into
`@anbase/components` itself, because `next-themes` is the only sane choice for a
Next.js app), the concrete `AuthPort` implementation is deliberately **project-local,
CLI-generated code** - `@anbase/cli`'s `auth` module writes it at
`apps/client/src/lib/auth-port.ts`, wired against `authClient` (better-auth's own
generated client). Auth libraries are genuinely swappable in a way `next-themes` isn't,
and `@anbase/auth-ui` staying at zero dependency on any specific auth library is the
whole point of the port - matches `@anbase/auth`'s own stated principle ("library-agnostic
conventions, not an auth library itself").

## `social.start`'s signature - not a URL, an error

`social.start` returns `{ error }`, the same shape as every other method - **not**
`{ url } | { error }`. Confirmed by reading better-auth's actual shipped
`dist/client/fetch-plugins.mjs`: `authClient.signIn.social()` self-redirects via
`window.location.href` whenever the server response carries `{url, redirect: true}` -
a successful call means the browser is already navigating away, so there is nothing for
the caller to act on. A component calling `social.start` only ever needs a
disabled/loading state plus an error branch, never a success branch.

## Where the actual screens live

`@anbase/auth-ui` ships the port and headless hooks only - the styled sign-in/sign-up/OTP/magic-link/OAuth/passkey
screens are `@anbase/cli` registry items (see `anbase-cli`'s "Registry components"
section), copied source a consumer owns and edits, built on `@anbase/forms`'s
`useZodForm`/`Form*` and `@anbase/components`'s `Input`/`PasswordInput`/`Button`. This
mirrors the dominant, most-current pattern across shadcn's own Better Auth registry
components, T3/NextAuth, and Supabase UI - all three hard-wire straight to their auth
library from copied, consumer-owned source, none ship a versioned auth-UI component
package. `@better-auth-ui/react` (a real, actively-maintained third-party library doing
almost exactly this) is deliberately not used:
its real components (`sign-in.tsx` 374 lines, `sign-up.tsx` 575 lines) are deeply
coupled to `@better-auth-ui/core`'s own opinionated engine, not a simple
swap-the-CSS-classes job, and exactly the monolithic-mega-component shape this design
avoids.

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| Implementing a method group the server rejects (a passwordless product's `password.signIn`) just to satisfy the type | Every group is optional; a dead group is a path a user can reach that can only fail | Leave the group out of the port - `useAuthMethod` returns `null` and its screens render nothing |
| Passing `redirect` without `isSafe` and expecting `?next=` to work | The default `isSafe` fails closed, so every requested target falls back to `redirect.fallback` | Pass `isSafe: isSafeRedirectTarget` from `@anbase/next` (the CLI-generated `auth-config.ts` already does) |
| Calling `authClient` (or any auth library's client) directly from a screen component | Defeats the whole point of the port - the library becomes hard-wired into every screen instead of one adapter file | Always `useAuthPort()`, never the underlying client |
| Expecting `social.start` to return a URL to navigate to | better-auth's client self-redirects via `window.location.href` on success - there is nothing to navigate to manually | Only handle the `error` branch; a successful call means the browser already left |
| Adding an `AuthPortProvider` with a `value` prop via `wrapLayoutWithProvider` | That helper only supports a bare `<Tag>{children}</Tag>` wrap, no props - `@anbase/cli`'s `auth` module writes its own small bridge component (`auth-port-provider.tsx`) that supplies `value` internally, then wraps `layout.tsx` with *that* | Write a local provider bridge component per project, the same shape `theme`/`posthog` already use |
| Assuming `@anbase/auth-ui` itself depends on `better-auth` | It has zero dependency on any auth library, by design | The dependency lives only in the CLI-generated adapter file, never in this package |
| Hand-rolling `navigator.credentials.get({ mediation: "conditional" })` in a screen | The library's own call, abort handling and cancel codes leak into every screen | `usePasskeySignIn` over the port's `passkey` group |
| Calling `useOrganizationPort()` or `useActiveOrganization()` in an app without organizations | They throw: the port has no `organization` group | Turn organizations on (`anbase upgrade auth --answer auth.organizations=true --apply`) or leave the screen out |
| Trusting the active organization id sent from the browser | The client can send any id | The backend checks membership for the organization each request names |
