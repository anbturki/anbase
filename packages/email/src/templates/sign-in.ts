import { InvalidEmailMessageError } from "../errors";
import type {
  EmailBlock,
  EmailContent,
  EmailTemplate,
  RenderEmailOptions,
} from "./email-template";
import { defineEmailTemplate } from "./render-email";
import {
  SIGN_IN_EMAIL_MESSAGES_EN,
  type SignInEmailMessages,
} from "./sign-in-messages";

/** One sign-in message: a code, a link, or both, each good for `expiresInSeconds`. */
export interface SignInEmailProps {
  code?: string;
  link?: string;
  expiresInSeconds: number;
}

export interface SignInEmailOptions extends RenderEmailOptions {
  /** The product name the copy names as `{app}`. */
  appName: string;
  messages?: Partial<SignInEmailMessages>;
  /** Puts the code in the subject, so it shows in the inbox list and notifications. */
  codeInSubject?: boolean;
}

export const SIGN_IN_EMAIL_DEFAULTS = {
  messages: SIGN_IN_EMAIL_MESSAGES_EN,
  codeInSubject: false,
} as const;

const SECONDS_PER_MINUTE = 60;
/** The `{name}` placeholders the sign-in copy may use. */
export const SIGN_IN_EMAIL_PLACEHOLDERS = ["app", "code", "minutes"] as const;

type Placeholder = (typeof SIGN_IN_EMAIL_PLACEHOLDERS)[number];

const PLACEHOLDER = new RegExp(
  `\\{(${SIGN_IN_EMAIL_PLACEHOLDERS.join("|")})\\}`,
  "g",
);
type Copy = (key: keyof SignInEmailMessages) => string;

interface Settings {
  readonly appName: string;
  readonly codeInSubject: boolean;
}

function minutes(expiresInSeconds: number): string {
  const valid = Number.isInteger(expiresInSeconds) && expiresInSeconds > 0;
  if (!valid) {
    throw new InvalidEmailMessageError(
      "sign-in email: expiresInSeconds must be a positive whole number",
    );
  }
  return String(Math.ceil(expiresInSeconds / SECONDS_PER_MINUTE));
}

function copyFor(
  messages: SignInEmailMessages,
  values: Readonly<Record<Placeholder, string>>,
): Copy {
  const lookup: Readonly<Record<string, string>> = values;
  return (key) =>
    messages[key].replace(
      PLACEHOLDER,
      (match, name: string) => lookup[name] ?? match,
    );
}

function bodyBlocks(props: SignInEmailProps, copy: Copy): EmailBlock[] {
  const { code, link } = props;
  const blocks: EmailBlock[] = [{ kind: "heading", text: copy("heading") }];
  if (code !== undefined) {
    blocks.push({ kind: "code", code, label: copy("codeLabel") });
  }
  if (link !== undefined) {
    const intro = code === undefined ? "linkIntro" : "linkIntroWithCode";
    blocks.push({ kind: "paragraph", text: copy(intro) });
    blocks.push({ kind: "button", href: link, label: copy("button") });
  }
  blocks.push({ kind: "note", text: copy("expiry") });
  blocks.push({ kind: "note", text: copy("notRequested") });
  return blocks;
}

function signInContent(
  props: SignInEmailProps,
  messages: SignInEmailMessages,
  settings: Settings,
): EmailContent {
  if (props.code === undefined && props.link === undefined) {
    throw new InvalidEmailMessageError(
      "sign-in email: pass a code, a link, or both",
    );
  }
  const copy = copyFor(messages, {
    app: settings.appName,
    code: props.code ?? "",
    minutes: minutes(props.expiresInSeconds),
  });
  const codeInSubject = settings.codeInSubject && props.code !== undefined;
  return {
    subject: copy(codeInSubject ? "subjectWithCode" : "subject"),
    preheader: copy("preheader"),
    blocks: bodyBlocks(props, copy),
  };
}

/**
 * The sign-in message: a code to type, a sign-in button, or both in one
 * message, with the expiry and a line for a recipient who did not ask.
 * Copy comes from `messages` over the English defaults
 * (`SIGN_IN_EMAIL_MESSAGES_AR` for Arabic, with an rtl `locale`).
 */
export function signInEmailTemplate(
  options: SignInEmailOptions,
): EmailTemplate<SignInEmailProps> {
  const { appName, messages, codeInSubject, ...render } = options;
  const copy = { ...SIGN_IN_EMAIL_DEFAULTS.messages, ...messages };
  const settings: Settings = {
    appName,
    codeInSubject: codeInSubject ?? SIGN_IN_EMAIL_DEFAULTS.codeInSubject,
  };
  return defineEmailTemplate(
    (props: SignInEmailProps) => signInContent(props, copy, settings),
    render,
  );
}
