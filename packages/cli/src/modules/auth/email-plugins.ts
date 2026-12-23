import { WEB_APP_URL_ENV } from "../paths";
import { sendVerificationCodeSource } from "./auth-email-source";
import type { AuthConfigOptions } from "./config-options";
import { codeLengthLine, isCombined, writesExpiry } from "./email-sign-in";
import { AUTH_METHOD, type AuthMethod, type EnabledMethods } from "./methods";
import { AUTH_SECURITY_FILE } from "./security-source";
import { SENT_LINK_KEYS } from "./sent-links";
import { SIGN_UP_POLICY } from "./sets";
import { includeIf } from "./source";

export interface EmailPlugin {
  readonly method: AuthMethod;
  readonly server: string;
  readonly client: string;
  readonly serverEntry: (options: AuthConfigOptions) => string;
}

// The published link needs the web origin to be the browser's only origin:
// the forwarded verify sets the session cookie on the web host.
function magicLinkHref(options: AuthConfigOptions): string {
  if (!options.publishedLinks) return `\${url}`;
  return `\${publishedUrl("${SENT_LINK_KEYS.magicLinkVerify}", url, env.${WEB_APP_URL_ENV})}`;
}

export function publishedLinkFor(options: AuthConfigOptions): string {
  if (!options.publishedLinks) return "(url) => url";
  return `(url) =>
      publishedUrl("${SENT_LINK_KEYS.magicLinkVerify}", url, env.${WEB_APP_URL_ENV})`;
}

// With sign-up closed, no code is mailed to an address without an account
// (email-otp/routes.mjs: shouldSendOTP).
function closedSignUpLine(options: AuthConfigOptions): string {
  return includeIf(
    options.signUp === SIGN_UP_POLICY.closed,
    "      disableSignUp: true,\n",
  );
}

// Written only when the answer moves it from better-auth's own default.
function expiryLine(options: AuthConfigOptions): string {
  return includeIf(
    writesExpiry(options.emailSignIn),
    `      expiresIn: ${options.emailSignIn.expiresInSeconds},\n`,
  );
}

const EMAIL_PLUGINS: readonly EmailPlugin[] = [
  {
    method: AUTH_METHOD.emailCode,
    server: "emailOTP",
    client: "emailOTPClient",
    serverEntry: (options) => `    emailOTP({
      storeOTP: ${AUTH_SECURITY_FILE.otpStorage},
${expiryLine(options)}${codeLengthLine(options.emailSignIn.codeLength, "      ")}${closedSignUpLine(options)}${sendVerificationCodeSource(6)}    }),
`,
  },
  {
    method: AUTH_METHOD.emailLink,
    server: "magicLink",
    client: "magicLinkClient",
    serverEntry: (options) => `    magicLink({
      storeToken: ${AUTH_SECURITY_FILE.magicLinkStorage},
${expiryLine(options)}      sendMagicLink: async ({ email, url }) =>
        sendAuthEmail(
          email,
          "Your sign-in link",
          \`<p><a href="${magicLinkHref(options)}">Sign in</a></p>\`,
        ),
    }),
`,
  },
];

export function enabledEmailPlugins(
  methods: EnabledMethods,
): readonly EmailPlugin[] {
  return EMAIL_PLUGINS.filter((plugin) => methods.has(plugin.method));
}

// Combined, both plugins come from the generated sign-in email file instead.
export function inlineEmailPlugins(
  options: AuthConfigOptions,
): readonly EmailPlugin[] {
  if (isCombined(options.emailSignIn)) return [];
  return enabledEmailPlugins(options.methods);
}
