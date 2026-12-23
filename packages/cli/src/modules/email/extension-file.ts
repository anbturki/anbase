import {
  type Ctx,
  type DeepReadonly,
  type Manifest,
  type ModuleRevertContext,
  type ProjectView,
  readsAsGenerated,
} from "@anbase/scaffold";
import { AnswerError, predates } from "../../answers";
import {
  EXTENSION_ANSWER_KEYS,
  EXTENSION_FILE_STYLE,
  type ExtensionAnswers,
  type ExtensionPoint,
  extensionAnswerSpecs,
  extensionExport,
  extensionFile,
  RESERVED_WORDS,
  SEEDED_HEADER,
} from "../extension";
import { deleteGenerated, replaceGenerated } from "../generated";
import { BACKEND_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { EMAIL_MODULE_ID } from "./module-id";
import { extendedEmailClient, extendedWorkerEmailClient } from "./sources";

export const EMAIL_FILE = "email";
export const EMAIL_LIB = `${BACKEND_DIR}/src/lib`;
export const EMAIL_PATH = `${EMAIL_LIB}/${EMAIL_FILE}.ts`;

export const EMAIL_EXTENSION_DEFAULTS = {
  extensionFile: "email-app",
  extensionExport: "appEmail",
} as const;

/** The email module version that started writing the extension file. */
export const EMAIL_EXTENSION_SINCE = "0.4.0";

// The type the seed imports; a file at the path without it is not the seed.
const SEED_TYPE = "EmailProjectExtension";

export type EmailExtensionAnswers = ExtensionAnswers;

export interface EmailExtensionFile {
  readonly file: string;
  readonly exported: string;
}

type FileView = Pick<ProjectView, "exists" | "read" | "laidOut">;

const PLACEHOLDER: EmailExtensionFile = {
  file: "placeholder-file",
  exported: "placeholderExport",
};
const STRINGS_AND_COMMENTS =
  /"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const IDENTIFIERS = /\b[a-z][A-Za-z0-9]*\b/g;

// Every name email.ts uses, read off the templates themselves: the extension
// export shares their scope, so any of them would shadow it or clash.
function templateIdentifiers(): string[] {
  const names = new Set<string>();
  for (const source of [
    extendedEmailClient("@scope", PLACEHOLDER),
    extendedWorkerEmailClient("@scope", PLACEHOLDER),
  ]) {
    const code = source.replace(STRINGS_AND_COMMENTS, " ");
    for (const [name] of code.matchAll(IDENTIFIERS)) names.add(name);
  }
  names.delete(PLACEHOLDER.exported);
  return [...names].filter((name) => !RESERVED_WORDS.has(name)).sort();
}

export const EMAIL_EXTENSION: ExtensionPoint = {
  module: EMAIL_MODULE_ID,
  reservedFiles: [EMAIL_FILE],
  reservedExports: templateIdentifiers(),
  fileStyle: EXTENSION_FILE_STYLE.kebab,
  defaultFile: EMAIL_EXTENSION_DEFAULTS.extensionFile,
};

export const emailExtensionAnswerSpecs = extensionAnswerSpecs(
  EMAIL_PATH,
  {
    what: "object (hooks, overrides, plugins, adapters)",
    defaultExport: EMAIL_EXTENSION_DEFAULTS.extensionExport,
  },
  EMAIL_EXTENSION,
);

/** The extension file the answers name, or undefined when they turn it off. */
export function resolveEmailExtension(
  answers: EmailExtensionAnswers,
): EmailExtensionFile | undefined {
  const file = extensionFile(EMAIL_EXTENSION, answers);
  if (file === undefined) return undefined;
  const exported = extensionExport(
    EMAIL_EXTENSION,
    answers,
    EMAIL_EXTENSION_DEFAULTS.extensionExport,
  );
  return { file, exported };
}

/**
 * The extension file the manifest last recorded, or undefined when it records
 * none: the module not applied yet, or applied before the answer existed.
 */
export function recordedEmailExtension(
  manifest: DeepReadonly<Manifest>,
): EmailExtensionFile | undefined {
  const entry = manifest.modules[EMAIL_MODULE_ID];
  if (entry === undefined) return undefined;
  const answers = entry.answers ?? {};
  const recordsFile = EXTENSION_ANSWER_KEYS.file in answers;
  if (!recordsFile && predates(entry.version, EMAIL_EXTENSION_SINCE)) {
    return undefined;
  }
  return resolveEmailExtension(answers);
}

/**
 * The extension file `recorded` answers name, or undefined when they never
 * named one (a manifest from before the answer existed).
 */
export function extensionAnswered(
  recorded: DeepReadonly<ExtensionAnswers> | undefined,
): EmailExtensionFile | undefined {
  if (recorded === undefined || !(EXTENSION_ANSWER_KEYS.file in recorded)) {
    return undefined;
  }
  return resolveEmailExtension(recorded);
}

export function emailExtensionPath(extension: EmailExtensionFile): string {
  return `${EMAIL_LIB}/${extension.file}.ts`;
}

export function emailExtensionSeed(extension: EmailExtensionFile): string {
  return `${SEEDED_HEADER}
import type { ${SEED_TYPE} } from "@anbase/email";

/**
 * Hooks, overrides and plugins around the email port in ./${EMAIL_FILE}, and adapters
 * EMAIL_PROVIDER can name next to the built-in providers.
 */
export const ${extension.exported}: ${SEED_TYPE} = {
  hooks: {},
  overrides: {},
  plugins: [],
  adapters: {},
};
`;
}

function sameExtension(
  a: EmailExtensionFile | undefined,
  b: EmailExtensionFile,
): boolean {
  return a?.file === b.file && a.exported === b.exported;
}

function exportsName(source: string, name: string): boolean {
  return new RegExp(
    `\\bexport\\s+(?:const|let|var|function)\\s+${name}\\b`,
  ).test(source);
}

function isUneditedSeed(
  view: FileView,
  path: string,
  content: string,
  extension: EmailExtensionFile | undefined,
): boolean {
  if (extension === undefined) return false;
  return readsAsGenerated(view, path, content, [emailExtensionSeed(extension)]);
}

function refuse(message: string): never {
  throw new AnswerError(`${EMAIL_MODULE_ID}: ${message}`);
}

/**
 * Refuses, before anything is written, an extension file email.ts could not
 * load: a name another file or directory holds, or an export the existing
 * file does not have. Only a new or changed answer is checked: a file the
 * manifest already records is the project's.
 */
export async function checkEmailExtension(
  view: FileView,
  next: EmailExtensionFile | undefined,
  previous: EmailExtensionFile | undefined,
): Promise<void> {
  if (next === undefined || sameExtension(previous, next)) return;
  const path = emailExtensionPath(next);
  if (await view.exists(`${EMAIL_LIB}/${next.file}`)) {
    refuse(
      `extensionFile "${next.file}" names a directory already in the project; pick another name.`,
    );
  }
  if (!(await view.exists(path))) return;
  const content = await view.read(path);
  if (!content.includes(SEED_TYPE)) {
    refuse(
      `extensionFile "${next.file}" names ${path}, a file already in the project; pick another name.`,
    );
  }
  if (exportsName(content, next.exported)) return;
  const renamesUnedited =
    previous?.file === next.file &&
    isUneditedSeed(view, path, content, previous);
  if (renamesUnedited) return;
  refuse(
    `extensionExport is "${next.exported}", but ${path} does not export it, so ${EMAIL_PATH} would import a name that is not there and fail to load. Rename the export in ${path} to ${next.exported}, or pass --answer email.extensionExport=<the name it exports>.`,
  );
}

/**
 * Seeds the extension file, rewrites an unedited seed whose export was
 * renamed, and retires a seed the answers no longer name: deleted while
 * unedited, kept with a warning otherwise.
 */
export async function syncEmailExtension(
  ctx: Ctx,
  next: EmailExtensionFile | undefined,
  previous: EmailExtensionFile | undefined,
): Promise<void> {
  if (next !== undefined) {
    const path = emailExtensionPath(next);
    if (previous?.file === next.file && previous.exported !== next.exported) {
      await replaceGenerated(
        ctx,
        path,
        emailExtensionSeed(previous),
        emailExtensionSeed(next),
      );
    }
    await ctx.seed(path, emailExtensionSeed(next));
  }
  if (previous === undefined || previous.file === next?.file) return;
  const stale = emailExtensionPath(previous);
  if (!(await ctx.exists(stale))) return;
  if (await deleteGenerated(ctx, stale, emailExtensionSeed(previous))) return;
  const destination =
    next === undefined ? "your own code" : emailExtensionPath(next);
  warn(
    ctx,
    MODULE_WARNING_CODE.REMOVED_FILE_KEPT,
    `${stale} has your changes but ${EMAIL_PATH} no longer reads it; move its hooks, plugins and adapters into ${destination}, then delete it.`,
  );
}

/**
 * A kept seed still imports @anbase/email, which the removal uninstalls. A
 * seed the removal deletes gets no warning; without a removal context (a
 * direct `revert()` call) the seed counts as kept.
 */
export async function warnKeptExtension(
  ctx: Ctx,
  extension: EmailExtensionFile | undefined,
  removal: ModuleRevertContext | undefined,
): Promise<void> {
  if (extension === undefined) return;
  const path = emailExtensionPath(extension);
  const deleted = removal !== undefined && !removal.keeps(path);
  if (deleted || !(await ctx.exists(path))) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.MANUAL_STEP,
    `${path} imports @anbase/email, which removing email uninstalls; anbase keeps seeded files, so delete it once nothing uses it, or remove with --seeded delete.`,
  );
}
