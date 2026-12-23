import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  AuthConfigProvider,
  resolveAuthConfig,
  resolveRedirect,
  useAuthConfig,
  useAuthMethod,
} from "../src/auth-config";
import { authMethods } from "../src/auth-methods";
import { type AuthPort, AuthPortProvider } from "../src/auth-port";
import { AUTH_MESSAGES_AR } from "../src/messages";

afterEach(cleanup);

const ok = async (): Promise<{ error: null }> => ({ error: null });

const PASSWORDLESS_PORT: AuthPort = {
  emailCode: { send: ok, verify: ok },
  emailLink: { send: ok },
};

describe("authMethods", () => {
  test("lists only the groups the port implements, in canonical order", () => {
    expect(authMethods(PASSWORDLESS_PORT)).toEqual(["emailCode", "emailLink"]);
  });

  test("an explicit allow-list sets the order", () => {
    expect(authMethods(PASSWORDLESS_PORT, ["emailLink", "emailCode"])).toEqual([
      "emailLink",
      "emailCode",
    ]);
  });

  test("an allow-list naming a missing group throws", () => {
    expect(() => authMethods(PASSWORDLESS_PORT, ["password"])).toThrow(
      "AuthConfig.methods lists password, which the AuthPort does not implement.",
    );
  });
});

describe("resolveAuthConfig", () => {
  test("merges partial overrides over the defaults", () => {
    const config = resolveAuthConfig({
      messages: { signIn: "Log in" },
      emailCode: { length: 8 },
    });
    expect(config.messages.signIn).toBe("Log in");
    expect(config.messages.signUp).toBe("Create account");
    expect(config.emailCode.length).toBe(8);
    expect(config.redirect.param).toBe("next");
  });

  test("a whole message set can be swapped in", () => {
    const config = resolveAuthConfig({ messages: AUTH_MESSAGES_AR });
    expect(config.messages.signIn).toBe("تسجيل الدخول");
  });
});

describe("resolveRedirect", () => {
  const current = new URL("https://app.test/sign-in?next=/billing");

  test("fails closed by default: a requested target falls back", () => {
    expect(resolveRedirect(resolveAuthConfig().redirect, current)).toBe("/");
  });

  test("an injected isSafe lets a safe target through", () => {
    const redirect = resolveAuthConfig({
      redirect: { isSafe: (target) => target?.startsWith("/") === true },
    }).redirect;
    expect(resolveRedirect(redirect, current)).toBe("/billing");
  });

  test("uses the configured param and fallback", () => {
    const redirect = resolveAuthConfig({
      redirect: { param: "to", fallback: "/home", isSafe: () => true },
    }).redirect;
    expect(resolveRedirect(redirect, current)).toBe("/home");
  });
});

function MethodProbe({ method }: { method: "password" | "emailCode" }) {
  const group = useAuthMethod(method);
  return <span data-testid={method}>{group ? "on" : "off"}</span>;
}

describe("useAuthMethod / useAuthConfig", () => {
  test("returns defaults with no AuthConfigProvider", () => {
    function Probe() {
      return <span data-testid="label">{useAuthConfig().messages.signIn}</span>;
    }
    render(<Probe />);
    expect(screen.getByTestId("label").textContent).toBe("Sign in");
  });

  test("is null for a group the port leaves out", () => {
    render(
      <AuthPortProvider value={PASSWORDLESS_PORT}>
        <MethodProbe method="password" />
        <MethodProbe method="emailCode" />
      </AuthPortProvider>,
    );
    expect(screen.getByTestId("password").textContent).toBe("off");
    expect(screen.getByTestId("emailCode").textContent).toBe("on");
  });

  test("is null for a group the config does not allow", () => {
    render(
      <AuthPortProvider value={PASSWORDLESS_PORT}>
        <AuthConfigProvider
          value={resolveAuthConfig({ methods: ["emailLink"] })}
        >
          <MethodProbe method="emailCode" />
        </AuthConfigProvider>
      </AuthPortProvider>,
    );
    expect(screen.getByTestId("emailCode").textContent).toBe("off");
  });
});
