import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import {
  AUTH_LOCALE_MESSAGES,
  AUTH_MESSAGES_AR,
  AUTH_MESSAGES_EN,
  type AuthConfig,
  AuthConfigProvider,
  type AuthPort,
  AuthPortProvider,
  authElements,
  DEFAULT_AUTH_APPEARANCE,
  DEFAULT_AUTH_CONFIG,
  messagesForLocale,
  resolveAuthConfig,
  type SessionPort,
  useAuthElements,
  useSessionPort,
} from "../src/index";

afterEach(cleanup);

describe("messagesForLocale", () => {
  test("an exact tag, then its primary language, then English", () => {
    expect(messagesForLocale("ar")).toEqual(AUTH_MESSAGES_AR);
    expect(messagesForLocale("ar-SA")).toEqual(AUTH_MESSAGES_AR);
    expect(messagesForLocale("fr")).toEqual(AUTH_MESSAGES_EN);
    expect(messagesForLocale("__proto__")).toEqual(AUTH_MESSAGES_EN);
  });

  test("tags compare case-insensitively", () => {
    expect(messagesForLocale("AR")).toEqual(AUTH_MESSAGES_AR);
    expect(
      messagesForLocale("fr-CA", { "FR-ca": { signIn: "Entrer" } }).signIn,
    ).toBe("Entrer");
  });

  test("overrides merge over the bundled sets instead of replacing them", () => {
    const messages = messagesForLocale("ar-EG", {
      ar: { signIn: "ادخل" },
      fr: { signIn: "Se connecter" },
    });
    expect(messages.signIn).toBe("ادخل");
    expect(messages.signOut).toBe(AUTH_MESSAGES_AR.signOut);
  });

  test("a new language is a partial set over English", () => {
    const messages = messagesForLocale("fr", {
      fr: { signIn: "Se connecter" },
    });
    expect(messages.signIn).toBe("Se connecter");
    expect(messages.signUp).toBe(AUTH_MESSAGES_EN.signUp);
  });

  test("every bundle has every English key filled", () => {
    const keys = Object.keys(AUTH_MESSAGES_EN).sort();
    for (const messages of Object.values(AUTH_LOCALE_MESSAGES)) {
      expect(Object.keys(messages).sort()).toEqual(keys);
      expect(Object.values(messages).every((text) => text !== "")).toBe(true);
    }
  });
});

describe("resolveAuthConfig with a locale", () => {
  test("the locale picks the bundle, localeMessages then messages win key by key", () => {
    const config = resolveAuthConfig({
      locale: "ar",
      localeMessages: { ar: { signIn: "ادخل", signUp: "سجّل" } },
      messages: { signUp: "حساب جديد" },
    });
    expect(config.locale).toBe("ar");
    expect(config.messages.signIn).toBe("ادخل");
    expect(config.messages.signUp).toBe("حساب جديد");
    expect(config.messages.signOut).toBe(AUTH_MESSAGES_AR.signOut);
  });

  test("defaults stay English", () => {
    const config = resolveAuthConfig();
    expect(config.locale).toBe("en");
    expect(config.messages).toEqual(AUTH_MESSAGES_EN);
  });
});

describe("page classes", () => {
  test("the one defaults table: a filling, centred root and a row of actions", () => {
    expect(DEFAULT_AUTH_APPEARANCE.elements).toEqual({
      root: "flex h-full flex-1 flex-col items-center justify-center",
      actions: "flex gap-2",
    });
    expect(authElements(undefined, "error")).toEqual(
      DEFAULT_AUTH_APPEARANCE.elements,
    );
  });

  test("elements replace a default part, and a page's own win over both", () => {
    const appearance = {
      elements: { root: "grid", primaryButton: "btn" },
      pages: { invitation: { elements: { primaryButton: "btn-invite" } } },
    };
    expect(authElements(appearance, "invitation")).toEqual({
      root: "grid",
      actions: "flex gap-2",
      primaryButton: "btn-invite",
    });
    expect(authElements(appearance, "error").primaryButton).toBe("btn");
  });

  test("a hand-built config without locale or appearance still gets the defaults", () => {
    const handBuilt: AuthConfig = {
      redirect: DEFAULT_AUTH_CONFIG.redirect,
      messages: AUTH_MESSAGES_EN,
      errorMessage: (error) => error.message,
      emailCode: { length: 6 },
    };
    const { result } = renderHook(() => useAuthElements("signInLink"), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <AuthConfigProvider value={handBuilt}>{children}</AuthConfigProvider>
      ),
    });
    expect(result.current.root).toBe(DEFAULT_AUTH_APPEARANCE.elements.root);
  });
});

const SESSION: SessionPort = { signOut: async () => ({ error: null }) };

function wrapperFor(port: AuthPort) {
  return ({ children }: { children: ReactNode }) => (
    <AuthPortProvider value={port}>{children}</AuthPortProvider>
  );
}

describe("useSessionPort", () => {
  test("returns the session group", () => {
    const { result } = renderHook(() => useSessionPort(), {
      wrapper: wrapperFor({ session: SESSION }),
    });
    expect(result.current).toBe(SESSION);
  });

  test("throws when the port has no session group", () => {
    const { result } = renderHook(
      () => {
        try {
          // biome-ignore lint/correctness/useHookAtTopLevel: the only hook call in this render, asserting it throws without the group.
          useSessionPort();
          return null;
        } catch (error) {
          return error;
        }
      },
      { wrapper: wrapperFor({}) },
    );
    expect(String(result.current)).toContain(
      "the AuthPort has no session group",
    );
  });
});
