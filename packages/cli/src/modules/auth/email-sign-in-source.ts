import { EMAIL_PACKAGE, sendVerificationCodeSource } from "./auth-email-source";
import { AUTH_DEFAULTS } from "./defaults";
import { localeOptionLines, templateImportNames } from "./email-locale-source";
import { codeLengthLine } from "./email-sign-in";
import {
  DEFAULT_EMAIL_TEXT,
  type EmailTextWording,
  textOptionLines,
  textWordingIn,
} from "./email-text-source";
import { AUTH_SECURITY_FILE } from "./security-source";
import {
  EMAIL_LOCALES,
  type EmailLocale,
  LIGHT_ONLY_COLOR_SCHEMES,
} from "./sets";

export const AUTH_SIGN_IN_EMAIL_FILE = {
  file: "auth-sign-in-email",
  exported: "signInEmailPlugins",
} as const;

export interface SignInEmailSourceOptions {
  readonly appName: string;
  readonly expiresInSeconds: number;
  readonly codeInSubject: boolean;
  readonly darkMode: boolean;
  /** auth.emailTextLink and auth.emailTextCode; @anbase/email's own when omitted. */
  readonly text?: EmailTextWording;
  readonly locale: EmailLocale;
  readonly codeLength: number;
}

function colorSchemesLine(darkMode: boolean): string {
  if (darkMode) return "";
  return `  ${LIGHT_ONLY_COLOR_SCHEMES},\n`;
}

const MESSAGES_PREFIX = "SIGN_IN_EMAIL";

function templateImport(locale: EmailLocale): string {
  const names = templateImportNames(
    MESSAGES_PREFIX,
    locale,
    "signInEmailTemplate",
  );
  return `import { ${names} } from "${EMAIL_PACKAGE}";`;
}

function localeLines(locale: EmailLocale): string {
  return localeOptionLines(MESSAGES_PREFIX, locale);
}

/**
 * The combined sign-in message: one request to the magic-link endpoint issues
 * both secrets, since its callback asks the emailOTP plugin for a code through
 * a server-only endpoint. Each secret stays verifiable at its own endpoint.
 */
export function signInEmailSource(options: SignInEmailSourceOptions): string {
  return `${templateImport(options.locale)}
import { emailOTP, magicLink } from "better-auth/plugins";
import { auth } from "./auth";
import { AUTH_EMAIL_KIND, deliverAuthEmail, sendAuthEmail } from "./auth-email";
import { ${AUTH_SECURITY_FILE.magicLinkStorage}, ${AUTH_SECURITY_FILE.otpStorage} } from "./${AUTH_SECURITY_FILE.file}";

// How long an emailed code and link stay valid, in seconds; the message says so.
export const SIGN_IN_EMAIL_EXPIRES_IN = ${options.expiresInSeconds};

// The project's own copy: messages (SIGN_IN_EMAIL_MESSAGES_AR for Arabic),
// locale, theme and codeInSubject all go here.
const template = signInEmailTemplate({
  appName: ${JSON.stringify(options.appName)},
  codeInSubject: ${options.codeInSubject},
${colorSchemesLine(options.darkMode)}${textOptionLines(options.text ?? DEFAULT_EMAIL_TEXT, "  ")}${localeLines(options.locale)}});

async function sendSignInEmail(
  to: string,
  parts: { code?: string; link?: string },
): Promise<void> {
  const message = await template.render({
    ...parts,
    expiresInSeconds: SIGN_IN_EMAIL_EXPIRES_IN,
  });
  await deliverAuthEmail(AUTH_EMAIL_KIND.signIn, to, message);
}

/** The code and link plugins; \`linkFor\` turns better-auth's verify URL into the one emailed. */
export function ${AUTH_SIGN_IN_EMAIL_FILE.exported}(linkFor: (url: string) => string) {
  return [
    magicLink({
      storeToken: ${AUTH_SECURITY_FILE.magicLinkStorage},
      expiresIn: SIGN_IN_EMAIL_EXPIRES_IN,
      sendMagicLink: async ({ email, url }): Promise<void> => {
        const code = await auth.api.createVerificationOTP({
          body: { email, type: "sign-in" },
        });
        await sendSignInEmail(email, { code, link: linkFor(url) });
      },
    }),
    // Sign-in codes come only with a link: /email-otp/send-verification-otp
    // is disabled. Other codes (email verification, a password reset) still
    // arrive through this callback on their own.
    emailOTP({
      storeOTP: ${AUTH_SECURITY_FILE.otpStorage},
      expiresIn: SIGN_IN_EMAIL_EXPIRES_IN,
${codeLengthLine(options.codeLength, "      ")}${sendVerificationCodeSource(6)}    }),
  ] as const;
}
`;
}

const EXPIRES_IN = /SIGN_IN_EMAIL_EXPIRES_IN = (\d+);/;
// A name holding a quote or backslash is not recognised, so its file is kept.
const APP_NAME = /appName: "([^"\\]*)",/;
const CODE_IN_SUBJECT = /codeInSubject: (true|false),/;
const CODE_LENGTH = /otpLength: (\d+),/;

/**
 * The sources anbase could have written for the values `content` holds, so a
 * file is recognised as generated whatever answers it was rendered with.
 */
export function signInEmailCandidates(content: string): string[] {
  const expires = EXPIRES_IN.exec(content)?.[1];
  const appName = APP_NAME.exec(content)?.[1];
  const codeInSubject = CODE_IN_SUBJECT.exec(content)?.[1];
  if (expires === undefined || appName === undefined) return [];
  if (codeInSubject === undefined) return [];
  const codeLength = Number(
    CODE_LENGTH.exec(content)?.[1] ?? AUTH_DEFAULTS.codeLength,
  );
  // Absent whenever darkMode is at its default (true), including every
  // file auth rendered before 0.19.0, which had no colorSchemes line at all.
  const darkMode = !content.includes(LIGHT_ONLY_COLOR_SCHEMES);
  const text = textWordingIn(content);
  const sources = EMAIL_LOCALES.map((locale) =>
    signInEmailSource({
      appName,
      expiresInSeconds: Number(expires),
      codeInSubject: codeInSubject === String(true),
      darkMode,
      text,
      locale,
      codeLength,
    }),
  );
  return [...sources, ...sources.map(beforeTuple)];
}

// auth 0.14.0 returned the plugins as a plain array; such a file is still anbase's.
const TUPLE_END = "  ] as const;\n}\n";
const PLAIN_ARRAY_END = "  ];\n}\n";

function beforeTuple(source: string): string {
  return source.replace(TUPLE_END, PLAIN_ARRAY_END);
}

/** The port's `emailCode.send`: with the code and link combined, it asks the magic-link endpoint. */
export function emailCodeSend(
  combined: boolean,
  errorCallback: string,
): string {
  if (combined) {
    return `    send: async ({ identifier, callbackUrl }) =>
      toResult(
        await authClient.signIn.magicLink({
          email: identifier,
          callbackURL: callbackUrl,${errorCallback}
        }),
      ),
`;
  }
  return `    send: async ({ identifier }) =>
      toResult(
        await authClient.emailOtp.sendVerificationOtp({
          email: identifier,
          type: "sign-in",
        }),
      ),
`;
}
