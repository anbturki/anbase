import { describe, expect, test } from "bun:test";
import { REGISTRY } from "../src/registry";

function content(id: keyof typeof REGISTRY, target: string): string {
  const file = REGISTRY[id].files.find((f) => f.target === target);
  if (!file) {
    throw new Error(`registry item "${id}" has no file targeting "${target}"`);
  }
  return file.content;
}

describe("sign-in-form", () => {
  const source = content(
    "sign-in-form",
    "src/components/auth/sign-in-form.tsx",
  );

  test("renders nothing without the password method and redirects through the AuthConfig", () => {
    expect(source).toContain('const password = useAuthMethod("password");');
    expect(source).toContain("if (!password) return null;");
    expect(source).toContain("password.signIn(values)");
    expect(source).toContain(
      "resolveRedirect(redirect, new URL(window.location.href))",
    );
    expect(source).not.toContain("@anbase/next");
  });

  test("takes every label and error from the AuthConfig", () => {
    expect(source).toContain("z.email(messages.invalidEmail)");
    expect(source).toContain("{messages.signIn}");
    expect(source).toContain("errorMessage(error)");
    expect(source).not.toContain(">Sign in<");
  });

  test("declares auth and forms as required modules, no npm dependencies", () => {
    const item = REGISTRY["sign-in-form"];
    expect(item.requiresModules).toEqual(["auth", "forms"]);
    expect(item.dependencies).toEqual([]);
  });
});

describe("sign-up-form", () => {
  const source = content(
    "sign-up-form",
    "src/components/auth/sign-up-form.tsx",
  );

  test("collects name and calls password.signUp", () => {
    expect(source).toContain("name: z.string().min(1, messages.nameRequired)");
    expect(source).toContain("password.signUp(values)");
    expect(source).toContain("if (!password) return null;");
  });
});

describe("magic-link-form", () => {
  const source = content(
    "magic-link-form",
    "src/components/auth/magic-link-form.tsx",
  );

  test("sends via emailLink and flips to a check-your-email state", () => {
    expect(source).toContain("emailLink.send({ identifier, callbackUrl })");
    expect(source).toContain('messages.linkSent.split("{email}")');
    expect(source).toContain("<strong>{sentTo}</strong>");
    expect(source).toContain("if (!emailLink) return null;");
  });
});

describe("otp-request-form + otp-verify-form", () => {
  test("otp-request-form sends a code and hands the identifier to onSent", () => {
    const source = content(
      "otp-request-form",
      "src/components/auth/otp-request-form.tsx",
    );
    expect(source).toContain("emailCode.send({ identifier })");
    expect(source).toContain("if (!emailCode) return null;");
    expect(source).toContain("onSent(identifier)");
  });

  test("otp-verify-form requires input-otp and calls emailCode.verify", () => {
    const item = REGISTRY["otp-verify-form"];
    expect(item.requires).toEqual(["input-otp"]);

    const source = content(
      "otp-verify-form",
      "src/components/auth/otp-verify-form.tsx",
    );
    expect(source).toContain('from "../ui/input-otp"');
    expect(source).toContain(
      "emailCode.verify({ identifier, code: submittedCode })",
    );
    expect(source).toContain("onComplete={verify}");
    expect(source).toContain("maxLength={codeConfig.length}");
    expect(source).not.toContain("CODE_LENGTH");
  });
});

describe("oauth-provider-row", () => {
  const source = content(
    "oauth-provider-row",
    "src/components/auth/oauth-provider-row.tsx",
  );

  test("takes providers as a plain prop, never a closed set", () => {
    expect(source).toContain("export interface OAuthProvider {");
    expect(source).toContain("providers: OAuthProvider[]");
    expect(source).toContain("social.start({ provider, callbackUrl })");
    expect(source).toContain("if (!social || !providers.length) return null;");
    expect(source).toContain(
      'messages.continueWith.replace("{provider}", provider.label)',
    );
  });

  test("only requires the auth module - no forms usage", () => {
    expect(REGISTRY["oauth-provider-row"].requiresModules).toEqual(["auth"]);
  });

  test('defaults id "google" to GoogleIcon and preserves a caller-supplied icon override', () => {
    expect(source).toContain(
      'import { Button, GoogleIcon } from "@anbase/components";',
    );
    expect(source).toContain("google: <GoogleIcon");
    expect(source).toContain(
      "provider.icon ?? DEFAULT_PROVIDER_ICONS[provider.id]",
    );
  });

  test("declares no npm dependencies - @anbase/components rides in on the ui module", () => {
    expect(REGISTRY["oauth-provider-row"].dependencies).toEqual([]);
  });
});

describe("passkey screens", () => {
  test("the identifier field of every sign-in form offers passkeys in its suggestions", () => {
    const forms = [
      ["sign-in-form", "src/components/auth/sign-in-form.tsx"],
      ["magic-link-form", "src/components/auth/magic-link-form.tsx"],
      ["otp-request-form", "src/components/auth/otp-request-form.tsx"],
    ] as const;
    for (const [id, target] of forms) {
      const source = content(id, target);
      expect(source).toContain(
        'const identifierAutoComplete = usePasskeyAutocomplete("email");',
      );
      expect(source).toContain("autoComplete={identifierAutoComplete}");
      expect(source).not.toContain('autoComplete="email"');
    }
  });

  test("passkey-sign-in-button signs in through usePasskeySignIn and takes copy from the config", () => {
    const source = content(
      "passkey-sign-in-button",
      "src/components/auth/passkey-sign-in-button.tsx",
    );
    expect(source).toContain("usePasskeySignIn({");
    expect(source).toContain("if (!passkey.available) return null;");
    expect(source).toContain("{children ?? messages.passkeySignIn}");
    expect(source).toContain('role="alert"');
    expect(REGISTRY["passkey-sign-in-button"].requiresModules).toEqual([
      "auth",
    ]);
  });

  test("passkey-manager lists, adds and deletes through usePasskeys", () => {
    const source = content(
      "passkey-manager",
      "src/components/auth/passkey-manager.tsx",
    );
    expect(source).toContain("const state = usePasskeys();");
    expect(source).toContain("state.register({");
    expect(source).toContain("state.remove(id)");
    expect(source).toContain('aria-live="polite"');
    expect(source).not.toContain(">Passkeys<");
    expect(REGISTRY["passkey-manager"].dependencies).toEqual([]);
  });
});
