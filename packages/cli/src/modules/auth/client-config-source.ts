import {
  type Ctx,
  type ProjectView,
  wrapLayoutWithProvider,
} from "@anbase/scaffold";
import type { BuiltInModuleId } from "../../module-ids";
import { MATCH, matchGenerated } from "../backend/entry-match";
import { CLIENT_DIR, CLIENT_LAYOUT } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { AUTH_DEFAULTS } from "./defaults";

export const I18N_MODULE_ID = "i18n" as const satisfies BuiltInModuleId;
// ui replaces the client's stylesheet, dropping the @source line for AUTH_UI_PACKAGE.
export const UI_MODULE_ID = "ui" as const satisfies BuiltInModuleId;

export const CLIENT_AUTH_CONFIG_PATH = `${CLIENT_DIR}/src/lib/auth-config.ts`;
export const AUTH_PORT_PROVIDER_PATH = `${CLIENT_DIR}/src/providers/auth-port-provider.tsx`;
const PROVIDER_IMPORT = `import { AuthPortProvider } from "@/providers/auth-port-provider";`;
const PROVIDER_NAME = "AuthPortProvider";

const PROVIDER_TAG = "<AuthPortProvider>";
const PROVIDER_WITH_LOCALE = "<AuthPortProvider locale={locale}>";
// What the i18n module puts in the root layout (patchLayoutForIntl).
const I18N_LOCALE_BINDING = "const locale = (await getLocale())";

/**
 * Hands the i18n module's request locale to the auth provider, so the auth
 * pages follow the app's language. Returns the layout unchanged when it has
 * no such locale or already passes it.
 */
export function passLocaleToAuthProvider(layout: string): string {
  if (!layout.includes(I18N_LOCALE_BINDING)) return layout;
  return layout.replace(PROVIDER_TAG, PROVIDER_WITH_LOCALE);
}

// The auth screens read copy, redirect handling, OTP length and classes from
// here. The port already decides which methods exist; `methods` only
// reorders or hides.
function emailCodeLine(codeLength: number): string {
  if (codeLength === AUTH_DEFAULTS.codeLength) return "";
  return `    emailCode: { length: ${codeLength} },\n`;
}

/** apps/client/src/lib/auth-config.ts; the code length follows auth.codeLength, the server's otpLength. */
export function clientAuthConfigSource(codeLength: number): string {
  return `import { type AuthConfig, resolveAuthConfig } from "@anbase/auth-ui";
import { isSafeRedirectTarget } from "@anbase/next";

// \`locale\` picks the bundled message set (en, ar). Set \`messages\`,
// \`localeMessages\` and \`appearance.elements\` here for the project's own copy
// and classes.
export function authConfigFor(locale?: string): AuthConfig {
  return resolveAuthConfig({
    locale,
    redirect: { isSafe: isSafeRedirectTarget },
${emailCodeLine(codeLength)}  });
}

export const authConfig = authConfigFor();
`;
}

export const AUTH_PORT_PROVIDER = `"use client";

import { AuthConfigProvider, AuthPortProvider as PortProvider } from "@anbase/auth-ui";
import { type ReactNode, useMemo } from "react";
import { authConfigFor } from "../lib/auth-config";
import { authPort } from "../lib/auth-port";

export function AuthPortProvider({
  children,
  locale,
}: {
  children: ReactNode;
  locale?: string;
}) {
  const config = useMemo(() => authConfigFor(locale), [locale]);
  return (
    <PortProvider value={authPort}>
      <AuthConfigProvider value={config}>{children}</AuthConfigProvider>
    </PortProvider>
  );
}
`;

export const SESSION_PORT_GROUP = `  session: {
    signOut: async () => toResult(await authClient.signOut()),
  },
`;

// A provider from before auth 0.12.0 takes no locale prop, so the layout
// passing one would not typecheck until the provider is upgraded too.
async function providerTakesLocale(ctx: Ctx): Promise<boolean> {
  if (!(await ctx.exists(AUTH_PORT_PROVIDER_PATH))) return false;
  const current = await ctx.read(AUTH_PORT_PROVIDER_PATH);
  if (current === ctx.laidOut(AUTH_PORT_PROVIDER_PATH, AUTH_PORT_PROVIDER)) {
    return true;
  }
  const match = await matchGenerated(
    ctx,
    AUTH_PORT_PROVIDER_PATH,
    current,
    AUTH_PORT_PROVIDER,
  );
  return match.kind === MATCH.generated;
}

/** Wraps the root layout in the auth provider, passing the i18n locale when the provider takes it. */
export async function wireLayout(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(CLIENT_LAYOUT))) return;
  const source = await ctx.read(CLIENT_LAYOUT);
  const wrapped = wrapLayoutWithProvider(
    source,
    PROVIDER_IMPORT,
    PROVIDER_NAME,
  );
  const takesLocale = await providerTakesLocale(ctx);
  const next = takesLocale ? passLocaleToAuthProvider(wrapped) : wrapped;
  if (next !== source) {
    await ctx.write(CLIENT_LAYOUT, next, { overwrite: true });
  }
}

/** Whether the root layout has the i18n locale and an auth provider that is not handed it. */
export async function layoutLacksLocale(
  project: ProjectView,
): Promise<boolean> {
  if (!(await project.exists(CLIENT_LAYOUT))) return false;
  const layout = await project.read(CLIENT_LAYOUT);
  return passLocaleToAuthProvider(layout) !== layout;
}

export const LAYOUT_LOCALE_STEP = `passes the i18n locale to ${PROVIDER_NAME} in ${CLIENT_LAYOUT} (${PROVIDER_WITH_LOCALE})`;

/**
 * For anbase upgrade, whose render never sees the root layout (create-next-app
 * writes it): adds the locale prop to a layout the provider already wraps,
 * and never wraps one a project unwrapped.
 */
export async function passLocaleInLayout(ctx: Ctx): Promise<void> {
  if (!(await layoutLacksLocale(ctx))) return;
  if (!(await providerTakesLocale(ctx))) {
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `auth: ${AUTH_PORT_PROVIDER_PATH} has local changes and takes no locale prop, so ${CLIENT_LAYOUT} was left as it is; accept a locale prop there, then write ${PROVIDER_WITH_LOCALE} in the layout.`,
    );
    return;
  }
  const layout = await ctx.read(CLIENT_LAYOUT);
  await ctx.write(CLIENT_LAYOUT, passLocaleToAuthProvider(layout), {
    overwrite: true,
  });
}
