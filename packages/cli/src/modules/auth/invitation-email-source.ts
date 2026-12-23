import { BACKEND_DIR } from "../paths";
import { NOUN_CHAR_CLASS, NOUN_MAX } from "./answers";
import { EMAIL_PACKAGE } from "./auth-email-source";
import {
  DEFAULT_EMAIL_TEXT,
  type EmailTextField,
  type EmailTextWording,
  hasTextOption,
  textOptionLines,
  textWordingIn,
} from "./email-text-source";
import { snakeCase } from "./schema-lookup";
import { AUTH_MODEL } from "./schema-models";
import type { SchemaNames } from "./schema-names";
import {
  EMAIL_LOCALES,
  type EmailLocale,
  LIGHT_ONLY_COLOR_SCHEMES,
} from "./sets";

export const AUTH_INVITATION_EMAIL_FILE = {
  file: "auth-invitation-email",
  exported: "sendInvitation",
} as const;

export const AUTH_INVITATION_EMAIL_PATH = `${BACKEND_DIR}/src/lib/${AUTH_INVITATION_EMAIL_FILE.file}.ts`;

const DEFAULT_NOUN = AUTH_MODEL.organization;
const VOWEL = /^[aeiou]/;

const LOCALE_DOCUMENT = {
  en: { lang: "en", dir: "ltr" },
  ar: { lang: "ar", dir: "rtl" },
} as const satisfies Record<EmailLocale, { lang: string; dir: string }>;

/** The word for an organization in the copy: the organization model's name, as words. */
export function organizationNoun(names: SchemaNames): string {
  const named = names.models.organization;
  if (named === undefined) return DEFAULT_NOUN;
  return snakeCase(named).split("_").join(" ");
}

function article(noun: string): string {
  return VOWEL.test(noun) ? "an" : "a";
}

// The Arabic copy keeps its own word (auth.organizationNounAr): a renamed
// English model has no mechanical Arabic equivalent.
function messagesSource(noun: string, nounAr: string): string {
  return `export const INVITATION_EMAIL_MESSAGES = {
  en: {
    subject: ${JSON.stringify(`You're invited to join ${article(noun)} ${noun}`)},
    preheader: "{inviter} invited you to join {organization} as {role}.",
    intro: "You're invited to join {organization}.",
    button: "Open the invitation",
  },
  ar: {
    subject: ${JSON.stringify(`دعوة للانضمام إلى ${nounAr}`)},
    preheader: "دعاك {inviter} للانضمام إلى {organization} بصفة {role}.",
    intro: "تمت دعوتك للانضمام إلى {organization}.",
    button: "فتح الدعوة",
  },
} as const;`;
}

export interface InvitationEmailSourceOptions {
  readonly locale: EmailLocale;
  readonly noun: string;
  /** auth.organizationNounAr: the Arabic copy's own word, not derived from `noun`. */
  readonly nounAr: string;
  /** auth.organizationNameMaxLength: the organization hooks refuse a longer name. */
  readonly nameMaxLength: number;
  readonly darkMode: boolean;
  /** auth.emailTextLink; `code` does not apply, as the message has no code. */
  readonly text?: EmailTextWording;
}

const INVITATION_TEXT_FIELDS: readonly EmailTextField[] = ["link"];

function colorSchemesOption(darkMode: boolean): string {
  if (darkMode) return "";
  return `, ${LIGHT_ONLY_COLOR_SCHEMES}`;
}

// One line while it fits; with a text option biome lays the object out a
// key per line, so it is written that way.
function templateOptions(options: InvitationEmailSourceOptions): string {
  const wording = options.text ?? DEFAULT_EMAIL_TEXT;
  if (!hasTextOption(wording, INVITATION_TEXT_FIELDS)) {
    return `{ locale: LOCALE${colorSchemesOption(options.darkMode)} }`;
  }
  const schemes = options.darkMode ? "" : `    ${LIGHT_ONLY_COLOR_SCHEMES},\n`;
  const text = textOptionLines(wording, "    ", INVITATION_TEXT_FIELDS);
  return `{\n    locale: LOCALE,\n${schemes}${text}  }`;
}

/** The invitation message: the project's copy per language, rendered by @anbase/email. */
export function invitationEmailSource(
  options: InvitationEmailSourceOptions,
): string {
  const document = LOCALE_DOCUMENT[options.locale];
  return `import { defineEmailTemplate, InvalidEmailMessageError } from "${EMAIL_PACKAGE}";
import { AUTH_EMAIL_KIND, deliverAuthEmail } from "./auth-email";

// {organization}, {inviter} and {role} are replaced; the renderer escapes every value.
${messagesSource(options.noun, options.nounAr)}

const MESSAGES = INVITATION_EMAIL_MESSAGES.${options.locale};
const LOCALE = { lang: "${document.lang}", dir: "${document.dir}" } as const;

// better-auth takes an organization name of any length
// (plugins/organization/routes/crud-org.mjs z.string().min(1)).
const ORGANIZATION_NAME_MAX = ${options.nameMaxLength};

const PLACEHOLDER = /\\{(organization|inviter|role)\\}/g;

export interface Invitation {
  readonly organizationName: string;
  readonly inviterName: string;
  readonly role: string;
  readonly url: string;
}

function copyFor(invitation: Invitation) {
  const values: Readonly<Record<string, string>> = {
    organization: invitation.organizationName,
    inviter: invitation.inviterName,
    role: invitation.role,
  };
  return (key: keyof typeof MESSAGES): string =>
    MESSAGES[key].replace(PLACEHOLDER, (match, name: string) => values[name] ?? match);
}

const template = defineEmailTemplate(
  (invitation: Invitation) => {
    if (invitation.organizationName.length > ORGANIZATION_NAME_MAX) {
      throw new InvalidEmailMessageError(
        \`invitation email: the organization name is longer than \${ORGANIZATION_NAME_MAX} characters\`,
      );
    }
    const copy = copyFor(invitation);
    return {
      subject: copy("subject"),
      preheader: copy("preheader"),
      blocks: [
        { kind: "paragraph", text: copy("intro") },
        { kind: "button", href: invitation.url, label: copy("button") },
      ],
    };
  },
  ${templateOptions(options)},
);

export async function ${AUTH_INVITATION_EMAIL_FILE.exported}(to: string, invitation: Invitation): Promise<void> {
  await deliverAuthEmail(AUTH_EMAIL_KIND.invitation, to, await template.render(invitation));
}
`;
}

const NOUN_IN_FILE = /You're invited to join an? ([a-z0-9 ]+)"/;
// Bounded to the same character class and length the organizationNounAr
// answer accepts, so a hand-edited subject (which the answer could never
// have produced) is never mistaken for an unedited, as-generated one.
const NOUN_AR_IN_FILE = new RegExp(
  `دعوة للانضمام إلى (${NOUN_CHAR_CLASS}{1,${NOUN_MAX}})"`,
  "u",
);
const NAME_MAX_IN_FILE = /const ORGANIZATION_NAME_MAX = ([0-9]+);/;

/** The sources anbase could have written for the values `content` holds. */
export function invitationEmailCandidates(content: string): string[] {
  const noun = NOUN_IN_FILE.exec(content)?.[1];
  const nounAr = NOUN_AR_IN_FILE.exec(content)?.[1];
  const nameMax = NAME_MAX_IN_FILE.exec(content)?.[1];
  if (noun === undefined || nounAr === undefined || nameMax === undefined)
    return [];
  const nameMaxLength = Number(nameMax);
  // Absent whenever darkMode is at its default (true), including every
  // file auth rendered before 0.19.0, which had no colorSchemes option at all.
  const darkMode = !content.includes(LIGHT_ONLY_COLOR_SCHEMES);
  const text = textWordingIn(content);
  return EMAIL_LOCALES.map((locale) =>
    invitationEmailSource({
      locale,
      noun,
      nounAr,
      nameMaxLength,
      darkMode,
      text,
    }),
  );
}
