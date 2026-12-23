import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { AuthConfigProvider, resolveAuthConfig } from "../src/auth-config";
import { authMethods } from "../src/auth-methods";
import { type AuthPort, AuthPortProvider } from "../src/auth-port";
import { AUTH_MESSAGES_EN } from "../src/messages";
import {
  PASSKEY_ERROR_CODES,
  type PasskeyPort,
  type PasskeySummary,
  passkeySupport,
} from "../src/passkey";
import {
  AUTOFILL_REARM_LIMIT,
  usePasskeyAutocomplete,
  usePasskeySignIn,
} from "../src/use-passkey-sign-in";
import { PASSKEY_NOTICE, usePasskeys } from "../src/use-passkeys";

type Result = { error: { message: string; code?: string } | null };

const OK: Result = { error: null };
const CANCELLED: Result = {
  error: { message: "dismissed", code: PASSKEY_ERROR_CODES.cancelled },
};
const FAILED: Result = {
  error: { message: "nope", code: "AUTHENTICATION_FAILED" },
};

const SAVED_CREDENTIAL = Reflect.get(globalThis, "PublicKeyCredential");

/** Stands in for the browser's WebAuthn API, per WebAuthn Level 3's static methods. */
function mockWebAuthn(capabilities: {
  conditional?: boolean;
  clientCapabilities?: Record<string, boolean>;
}): void {
  class FakePublicKeyCredential {}
  if (capabilities.conditional !== undefined) {
    Reflect.set(
      FakePublicKeyCredential,
      "isConditionalMediationAvailable",
      async () => capabilities.conditional,
    );
  }
  if (capabilities.clientCapabilities) {
    Reflect.set(
      FakePublicKeyCredential,
      "getClientCapabilities",
      async () => capabilities.clientCapabilities,
    );
  }
  Reflect.set(globalThis, "PublicKeyCredential", FakePublicKeyCredential);
}

function removeWebAuthn(): void {
  Reflect.deleteProperty(globalThis, "PublicKeyCredential");
}

afterEach(() => {
  cleanup();
  Reflect.set(globalThis, "PublicKeyCredential", SAVED_CREDENTIAL);
  if (SAVED_CREDENTIAL === undefined) removeWebAuthn();
});

function wrapper(port: AuthPort) {
  const config = resolveAuthConfig({
    errorMessage: (error) => `shown: ${error.message}`,
  });
  return ({ children }: { children: ReactNode }) => (
    <AuthPortProvider value={port}>
      <AuthConfigProvider value={config}>{children}</AuthConfigProvider>
    </AuthPortProvider>
  );
}

interface Deferred {
  promise: Promise<Result>;
  resolve(result: Result): void;
}

function deferred(): Deferred {
  let resolve: (result: Result) => void = () => undefined;
  const promise = new Promise<Result>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/**
 * The browser's ceremony slot: starting a ceremony aborts the one in flight,
 * as WebAuthn clients (and @simplewebauthn/browser's abort service) do.
 */
function fakeBrowser() {
  let active: ((result: Result) => void) | null = null;
  const ABORTED: Result = {
    error: { message: "aborted", code: PASSKEY_ERROR_CODES.aborted },
  };
  return {
    ceremony(): Promise<Result> {
      active?.(ABORTED);
      return new Promise<Result>((resolve) => {
        active = resolve;
      });
    },
    complete(result: Result): void {
      active?.(result);
      active = null;
    },
  };
}

function passkeyPort(overrides: Partial<PasskeyPort> = {}): PasskeyPort {
  return {
    signIn: mock(async () => OK),
    register: mock(async () => OK),
    list: mock(async () => ({ passkeys: [], error: null })),
    remove: mock(async () => OK),
    ...overrides,
  };
}

describe("passkeySupport", () => {
  test("no WebAuthn at all", async () => {
    removeWebAuthn();
    expect(await passkeySupport()).toEqual({
      webAuthn: false,
      conditional: false,
    });
  });

  test("conditional mediation through isConditionalMediationAvailable", async () => {
    mockWebAuthn({ conditional: true });
    expect(await passkeySupport()).toEqual({
      webAuthn: true,
      conditional: true,
    });
  });

  test("getClientCapabilities' conditionalGet wins when the browser has it", async () => {
    mockWebAuthn({
      conditional: true,
      clientCapabilities: { conditionalGet: false },
    });
    expect(await passkeySupport()).toEqual({
      webAuthn: true,
      conditional: false,
    });
  });

  test("a check that throws reports WebAuthn without autofill", async () => {
    mockWebAuthn({});
    Reflect.set(
      Reflect.get(globalThis, "PublicKeyCredential"),
      "isConditionalMediationAvailable",
      () => {
        throw new Error("blocked");
      },
    );
    expect(await passkeySupport()).toEqual({
      webAuthn: true,
      conditional: false,
    });
  });
});

describe("authMethods", () => {
  test("lists passkey after the other methods when the port has it", () => {
    const port: AuthPort = {
      emailLink: { send: async () => OK },
      passkey: passkeyPort(),
    };
    expect(authMethods(port)).toEqual(["emailLink", "passkey"]);
  });
});

describe("usePasskeySignIn", () => {
  let onSignedIn: ReturnType<typeof mock>;

  beforeEach(() => {
    onSignedIn = mock(() => undefined);
  });

  test("is unavailable when the port has no passkey group", async () => {
    mockWebAuthn({ conditional: true });
    const { result } = renderHook(() => usePasskeySignIn({ onSignedIn }), {
      wrapper: wrapper({}),
    });
    await act(async () => undefined);
    expect(result.current.available).toBe(false);
  });

  test("is unavailable in a browser without WebAuthn, and never asks for autofill", async () => {
    removeWebAuthn();
    const passkey = passkeyPort();
    const { result } = renderHook(() => usePasskeySignIn({ onSignedIn }), {
      wrapper: wrapper({ passkey }),
    });
    await act(async () => undefined);
    expect(result.current.available).toBe(false);
    expect(passkey.signIn).not.toHaveBeenCalled();
  });

  test("arms autofill on mount where conditional mediation is supported, and signs in from it", async () => {
    mockWebAuthn({ conditional: true });
    const passkey = passkeyPort();
    renderHook(() => usePasskeySignIn({ onSignedIn }), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    expect(passkey.signIn).toHaveBeenCalledWith({ autoFill: true });
  });

  test("does not arm autofill without conditional mediation, or with autoFill off", async () => {
    mockWebAuthn({ conditional: false });
    const passkey = passkeyPort();
    const first = renderHook(() => usePasskeySignIn({ onSignedIn }), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() => expect(first.result.current.available).toBe(true));
    first.unmount();
    mockWebAuthn({ conditional: true });
    const second = renderHook(
      () => usePasskeySignIn({ onSignedIn, autoFill: false }),
      {
        wrapper: wrapper({ passkey }),
      },
    );
    await waitFor(() => expect(second.result.current.available).toBe(true));
    expect(passkey.signIn).not.toHaveBeenCalled();
  });

  test("the button signs in, and an autofill request aborted for it is ignored", async () => {
    mockWebAuthn({ conditional: true });
    const autofill = deferred();
    const passkey = passkeyPort({
      signIn: mock(async ({ autoFill }: { autoFill?: boolean }) =>
        autoFill ? autofill.promise : OK,
      ),
    });
    const { result } = renderHook(() => usePasskeySignIn({ onSignedIn }), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() => expect(passkey.signIn).toHaveBeenCalledTimes(1));
    await act(() => result.current.signIn());
    expect(passkey.signIn).toHaveBeenLastCalledWith({});
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    await act(async () => autofill.resolve(OK));
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  test("a dismissed prompt shows no error and arms autofill again", async () => {
    mockWebAuthn({ conditional: true });
    const passkey = passkeyPort({
      signIn: mock(async ({ autoFill }: { autoFill?: boolean }) =>
        autoFill ? new Promise<Result>(() => undefined) : CANCELLED,
      ),
    });
    const { result } = renderHook(() => usePasskeySignIn({ onSignedIn }), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() => expect(passkey.signIn).toHaveBeenCalledTimes(1));
    await act(() => result.current.signIn());
    expect(result.current.error).toBeNull();
    expect(passkey.signIn).toHaveBeenCalledTimes(3);
    expect(passkey.signIn).toHaveBeenLastCalledWith({ autoFill: true });
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  test("a failure is shown through the config's errorMessage", async () => {
    mockWebAuthn({ conditional: false });
    const passkey = passkeyPort({ signIn: mock(async () => FAILED) });
    const { result } = renderHook(() => usePasskeySignIn({ onSignedIn }), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() => expect(result.current.available).toBe(true));
    await act(() => result.current.signIn());
    expect(result.current.error).toBe("shown: nope");
    expect(result.current.pending).toBe(false);
  });
});

describe("usePasskeySignIn, failures and races", () => {
  test("an autofill failure is shown, then autofill is armed again", async () => {
    mockWebAuthn({ conditional: true });
    let calls = 0;
    const passkey = passkeyPort({
      signIn: mock(async () => {
        calls++;
        return calls === 1 ? FAILED : new Promise<Result>(() => undefined);
      }),
    });
    const { result } = renderHook(
      () => usePasskeySignIn({ onSignedIn: () => undefined }),
      { wrapper: wrapper({ passkey }) },
    );
    await waitFor(() => expect(result.current.error).toBe("shown: nope"));
    expect(passkey.signIn).toHaveBeenCalledTimes(2);
    expect(passkey.signIn).toHaveBeenLastCalledWith({ autoFill: true });
  });

  test("autofill that keeps failing stops after the limit", async () => {
    mockWebAuthn({ conditional: true });
    const passkey = passkeyPort({ signIn: mock(async () => FAILED) });
    renderHook(() => usePasskeySignIn({ onSignedIn: () => undefined }), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() =>
      expect(passkey.signIn).toHaveBeenCalledTimes(AUTOFILL_REARM_LIMIT),
    );
    await act(async () => undefined);
    expect(passkey.signIn).toHaveBeenCalledTimes(AUTOFILL_REARM_LIMIT);
  });

  test("autoFillRetryLimit sets how many failures in a row stop autofill", async () => {
    mockWebAuthn({ conditional: true });
    const passkey = passkeyPort({ signIn: mock(async () => FAILED) });
    renderHook(
      () =>
        usePasskeySignIn({
          onSignedIn: () => undefined,
          autoFillRetryLimit: 1,
        }),
      { wrapper: wrapper({ passkey }) },
    );
    await waitFor(() => expect(passkey.signIn).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(passkey.signIn).toHaveBeenCalledTimes(1);
  });

  test("an autofill request still fetching its options cannot abort the button's ceremony", async () => {
    mockWebAuthn({ conditional: true });
    const browser = fakeBrowser();
    const options = deferred();
    const passkey = passkeyPort({
      signIn: mock(async ({ autoFill }: { autoFill?: boolean }) => {
        if (autoFill) await options.promise;
        return browser.ceremony();
      }),
    });
    const onSignedIn = mock(() => undefined);
    const { result } = renderHook(() => usePasskeySignIn({ onSignedIn }), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() => expect(passkey.signIn).toHaveBeenCalledTimes(1));
    let done: Promise<void> = Promise.resolve();
    await act(async () => {
      done = result.current.signIn();
    });
    await act(async () => options.resolve(OK));
    await waitFor(() => expect(passkey.signIn).toHaveBeenCalledTimes(3));
    expect(passkey.signIn).toHaveBeenLastCalledWith({});
    await act(async () => {
      browser.complete(OK);
      await done;
    });
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBeNull();
  });

  test("a server refusal shows the config's own copy for it", async () => {
    mockWebAuthn({ conditional: false });
    const refusal: Result = {
      error: { message: "raw", code: PASSKEY_ERROR_CODES.userNotVerified },
    };
    const passkey = passkeyPort({ signIn: mock(async () => refusal) });
    const { result } = renderHook(
      () => usePasskeySignIn({ onSignedIn: () => undefined }),
      { wrapper: wrapper({ passkey }) },
    );
    await waitFor(() => expect(result.current.available).toBe(true));
    await act(() => result.current.signIn());
    expect(result.current.error).toBe(AUTH_MESSAGES_EN.passkeyUserNotVerified);
  });
});

describe("usePasskeyAutocomplete", () => {
  test("adds webauthn only while the port has passkeys", () => {
    const off = renderHook(() => usePasskeyAutocomplete("email"), {
      wrapper: wrapper({}),
    });
    const on = renderHook(() => usePasskeyAutocomplete("email"), {
      wrapper: wrapper({ passkey: passkeyPort() }),
    });
    const tel = renderHook(() => usePasskeyAutocomplete("tel"), {
      wrapper: wrapper({ passkey: passkeyPort() }),
    });
    expect([off.result.current, on.result.current, tel.result.current]).toEqual(
      ["email", "email webauthn", "tel webauthn"],
    );
  });
});

const LAPTOP: PasskeySummary = {
  id: "pk1",
  name: "Laptop",
  createdAt: new Date("2026-10-01T00:00:00Z"),
  backedUp: true,
};

describe("usePasskeys", () => {
  test("loads the list, then adds a passkey and reloads", async () => {
    let stored: PasskeySummary[] = [];
    const passkey = passkeyPort({
      list: mock(async () => ({ passkeys: stored, error: null })),
      register: mock(async () => {
        stored = [LAPTOP];
        return OK;
      }),
    });
    const { result } = renderHook(() => usePasskeys(), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.passkeys).toEqual([]);
    let added = false;
    await act(async () => {
      added = await result.current.register({ name: "Laptop" });
    });
    expect(added).toBe(true);
    expect(passkey.register).toHaveBeenCalledWith({ name: "Laptop" });
    expect(result.current.passkeys).toEqual([LAPTOP]);
    expect(result.current.notice).toBe(PASSKEY_NOTICE.added);
  });

  test("a dismissed registration is not an error; a failed delete is", async () => {
    const passkey = passkeyPort({
      register: mock(async () => CANCELLED),
      remove: mock(async () => FAILED),
    });
    const { result } = renderHook(() => usePasskeys(), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      await result.current.register();
    });
    expect({
      error: result.current.error,
      notice: result.current.notice,
    }).toEqual({
      error: null,
      notice: null,
    });
    await act(async () => {
      await result.current.remove("pk1");
    });
    expect(passkey.remove).toHaveBeenCalledWith({ id: "pk1" });
    expect(result.current.error).toBe("shown: nope");
  });

  test("an unverified email refusal shows the config's own copy", async () => {
    const passkey = passkeyPort({
      register: mock(async () => ({
        error: { message: "raw", code: PASSKEY_ERROR_CODES.emailNotVerified },
      })),
    });
    const { result } = renderHook(() => usePasskeys(), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      await result.current.register();
    });
    expect(result.current.error).toBe(AUTH_MESSAGES_EN.passkeyEmailNotVerified);
  });

  test("a failed list is shown, and nothing is listed without a passkey group", async () => {
    const passkey = passkeyPort({
      list: mock(async () => ({ passkeys: [], error: { message: "down" } })),
    });
    const failing = renderHook(() => usePasskeys(), {
      wrapper: wrapper({ passkey }),
    });
    await waitFor(() =>
      expect(failing.result.current.error).toBe("shown: down"),
    );
    const none = renderHook(() => usePasskeys(), { wrapper: wrapper({}) });
    expect({
      available: none.result.current.available,
      loading: none.result.current.loading,
    }).toEqual({ available: false, loading: false });
    expect(await none.result.current.register()).toBe(false);
  });
});
