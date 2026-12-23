"use client";

import { createContext, useContext } from "react";
import {
  type AuthAppearance,
  type AuthElementClasses,
  type AuthPage,
  authElements,
} from "./appearance";
import { type AuthMethod, authMethods } from "./auth-methods";
import { type AuthFlowError, type AuthPort, useAuthPort } from "./auth-port";
import {
  type AuthLocaleMessages,
  DEFAULT_AUTH_LOCALE,
  messagesForLocale,
} from "./locale";
import { AUTH_MESSAGES_EN, type AuthMessages } from "./messages";

export type IsSafeRedirect = (target: string | null, current: URL) => boolean;

export interface AuthRedirectConfig {
  readonly fallback: string;
  /** The query parameter carrying the requested return path. */
  readonly param: string;
  readonly isSafe: IsSafeRedirect;
}

export interface AuthConfig {
  /** Allow-list and order; unset means every method the port implements. */
  readonly methods?: readonly AuthMethod[];
  readonly redirect: AuthRedirectConfig;
  readonly messages: AuthMessages;
  readonly errorMessage: (error: AuthFlowError) => string;
  readonly emailCode: { readonly length: number };
  /** The language tag `messages` were picked for; set by `resolveAuthConfig`. */
  readonly locale?: string;
  /** Classes of the generated pages; `useAuthElements` adds the defaults. */
  readonly appearance?: AuthAppearance;
}

export interface AuthConfigInput {
  methods?: readonly AuthMethod[];
  redirect?: Partial<AuthRedirectConfig>;
  /** Picks the bundled message set; `localeMessages`, then `messages`, win key by key. */
  locale?: string;
  localeMessages?: AuthLocaleMessages;
  messages?: Partial<AuthMessages>;
  errorMessage?: (error: AuthFlowError) => string;
  emailCode?: { length?: number };
  appearance?: AuthAppearance;
}

// Fails closed: with no check injected, every requested target falls back.
const NEVER_SAFE: IsSafeRedirect = () => false;

export const DEFAULT_AUTH_CONFIG: AuthConfig = {
  redirect: { fallback: "/", param: "next", isSafe: NEVER_SAFE },
  locale: DEFAULT_AUTH_LOCALE,
  messages: AUTH_MESSAGES_EN,
  errorMessage: (error) => error.message,
  emailCode: { length: 6 },
};

export function resolveAuthConfig(input: AuthConfigInput = {}): AuthConfig {
  const locale = input.locale ?? DEFAULT_AUTH_LOCALE;
  const localeMessages = messagesForLocale(locale, input.localeMessages);
  return {
    methods: input.methods,
    redirect: { ...DEFAULT_AUTH_CONFIG.redirect, ...input.redirect },
    locale,
    messages: { ...localeMessages, ...input.messages },
    errorMessage: input.errorMessage ?? DEFAULT_AUTH_CONFIG.errorMessage,
    emailCode: { ...DEFAULT_AUTH_CONFIG.emailCode, ...input.emailCode },
    appearance: input.appearance,
  };
}

/** The requested return path when it passes `isSafe`, else the fallback. */
export function resolveRedirect(
  redirect: AuthRedirectConfig,
  current: URL,
): string {
  const requested = current.searchParams.get(redirect.param);
  if (requested !== null && redirect.isSafe(requested, current)) {
    return requested;
  }
  return redirect.fallback;
}

export const AuthConfigContext = createContext<AuthConfig>(DEFAULT_AUTH_CONFIG);

export const AuthConfigProvider = AuthConfigContext.Provider;

export function useAuthConfig(): AuthConfig {
  return useContext(AuthConfigContext);
}

/** The classes of one generated page: the defaults, the config's elements, then that page's own. */
export function useAuthElements(page: AuthPage): AuthElementClasses {
  return authElements(useAuthConfig().appearance, page);
}

/**
 * The port's group for `method` when the port implements it and the config
 * allows it, else null - a screen renders nothing for a null group.
 */
export function useAuthMethod<M extends AuthMethod>(
  method: M,
): NonNullable<AuthPort[M]> | null {
  const port = useAuthPort();
  const { methods } = useAuthConfig();
  if (!authMethods(port, methods).includes(method)) return null;
  return port[method] ?? null;
}
