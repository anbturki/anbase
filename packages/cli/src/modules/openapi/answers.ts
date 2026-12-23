import type { Answers, DeepReadonly, Manifest } from "@anbase/scaffold";
import { type AnswerSpecs, isUnset } from "../../answers";
import { AUTH_MODULE_ID } from "../auth/files";
import { AUTH_MOUNT } from "../auth/sent-links";
import { generatedMountCollision, ROUTE_PATH_PATTERN } from "../backend/health";
import { ENV_NAME, ENV_NAME_FORMAT } from "../db/app-role-answers";
import {
  EXTENSION_FILE_STYLE,
  type ExtensionAnswers,
  type ExtensionPoint,
  extensionAnswerSpecs,
  extensionExport,
  extensionFile,
} from "../extension";
import { OPENAPI_MODULE_ID } from "./module-id";
import { OPENAPI_LIB_PATH, OPENAPI_PACKAGE } from "./paths";

type ManifestView = DeepReadonly<Manifest> | undefined;

/** The reference page the plugin serves next to the document: @elysia/openapi's `provider`, or none. */
export const OPENAPI_UIS = ["scalar", "swagger-ui", "none"] as const;
export type OpenapiUi = (typeof OPENAPI_UIS)[number];
export const OPENAPI_UI = {
  scalar: "scalar",
  "swagger-ui": "swagger-ui",
  none: "none",
} as const satisfies { readonly [K in OpenapiUi]: K };

/** @elysia/openapi serves the document at `<path>/json` unless `specPath` names another path (dist/index.mjs, `openapi`). */
export const SPEC_SUFFIX = "/json";

/** better-auth's catch-all, which has no schema and would list eight methods named `allApiAuth*`. */
export const AUTH_CATCH_ALL = `${AUTH_MOUNT}/*`;

/**
 * What turns the document on when `production` is false: the variable
 * holding `enabledValue`, or a test runner's NODE_ENV. An unset variable
 * serves nothing, so a deploy that never sets it stays closed.
 */
export const OPENAPI_GATE = {
  enabledValue: "true",
  nodeEnvVariable: "NODE_ENV",
  testNodeEnv: "test",
} as const;

export const OPENAPI_DEFAULTS = {
  path: "/openapi",
  specPath: "",
  ui: OPENAPI_UI.scalar,
  title: "",
  version: "1.0.0",
  description: "",
  production: false,
  enableEnv: "OPENAPI_ENABLED",
  excludeAuthCatchAll: true,
  excludePaths: "",
  extensionFile: "openapi-app",
  extensionExport: "appOpenapi",
} as const satisfies Answers;

export interface OpenapiAnswers extends ExtensionAnswers {
  path?: string;
  specPath?: string;
  ui?: OpenapiUi;
  title?: string;
  version?: string;
  description?: string;
  production?: boolean;
  enableEnv?: string;
  excludeAuthCatchAll?: boolean;
  excludePaths?: string;
}

const LIST_SEPARATOR = ",";
const MAX_TITLE = 120;
const MAX_DESCRIPTION = 300;
// Characters safe both inside a generated string literal and in the HTML page the plugin renders unescaped.
const PLAIN_TEXT = (max: number) =>
  new RegExp(`^[A-Za-z0-9 .,:;()_/+-]{0,${max}}$`);
const VERSION = /^[0-9A-Za-z.+-]{1,40}$/;
const ELYSIA_PATH = "/[A-Za-z0-9._~:*-]+(?:/[A-Za-z0-9._~:*-]+)*";
const PATH_LIST = new RegExp(
  `^(?:${ELYSIA_PATH}(?:${LIST_SEPARATOR}${ELYSIA_PATH})*)?$`,
);
const OPTIONAL_ROUTE_PATH = new RegExp(
  `^(?:${ROUTE_PATH_PATTERN.source.slice(1, -1)})?$`,
);

export const OPENAPI_EXTENSION: ExtensionPoint = {
  module: OPENAPI_MODULE_ID,
  reservedFiles: ["openapi"],
  reservedExports: ["openapi", "openapiRoutes", "config", "z"],
  fileStyle: EXTENSION_FILE_STYLE.kebab,
  defaultFile: OPENAPI_DEFAULTS.extensionFile,
};

function pathRefusal(
  path: string,
  manifest?: ManifestView,
): string | undefined {
  return generatedMountCollision(path, manifest);
}

export const openapiAnswerSpecs: AnswerSpecs = {
  path: {
    kind: "text",
    pattern: ROUTE_PATH_PATTERN,
    format: `a lowercase path such as ${OPENAPI_DEFAULTS.path}`,
    check: pathRefusal,
    description: `Path of the reference page; the document is served at <path>${SPEC_SUFFIX} unless specPath names another (default: ${OPENAPI_DEFAULTS.path}).`,
    default: OPENAPI_DEFAULTS.path,
  },
  specPath: {
    kind: "text",
    pattern: OPTIONAL_ROUTE_PATH,
    format: "a lowercase path, or empty",
    check: (path, manifest) =>
      path === "" ? undefined : pathRefusal(path, manifest),
    description: `Path of the OpenAPI JSON document (default: <path>${SPEC_SUFFIX}).`,
    default: OPENAPI_DEFAULTS.specPath,
  },
  ui: {
    kind: "choice",
    values: OPENAPI_UIS,
    description: `Reference page next to the document: scalar or swagger-ui (each loads its script from a CDN), or none for the document alone (default: ${OPENAPI_DEFAULTS.ui}).`,
    default: OPENAPI_DEFAULTS.ui,
  },
  title: {
    kind: "text",
    pattern: PLAIN_TEXT(MAX_TITLE),
    format: `letters, digits, spaces and . , : ; ( ) _ / + -, at most ${MAX_TITLE}`,
    description:
      "The document's info.title (default: the app name, when empty).",
    default: OPENAPI_DEFAULTS.title,
  },
  version: {
    kind: "text",
    pattern: VERSION,
    format: "letters, digits, . + and -, at most 40",
    description: `The document's info.version: the version of the API it describes (default: ${OPENAPI_DEFAULTS.version}).`,
    default: OPENAPI_DEFAULTS.version,
  },
  description: {
    kind: "text",
    pattern: PLAIN_TEXT(MAX_DESCRIPTION),
    format: `letters, digits, spaces and . , : ; ( ) _ / + -, at most ${MAX_DESCRIPTION}`,
    description: "The document's info.description (default: empty).",
    default: OPENAPI_DEFAULTS.description,
  },
  production: {
    kind: "boolean",
    description: `Serve the document and page in every environment; otherwise they are served only where enableEnv is ${OPENAPI_GATE.enabledValue} (.env.example sets it for local runs) or ${OPENAPI_GATE.nodeEnvVariable} is ${OPENAPI_GATE.testNodeEnv}, and answer 404 anywhere else, a deploy that sets neither included (default: ${OPENAPI_DEFAULTS.production}).`,
    default: OPENAPI_DEFAULTS.production,
  },
  enableEnv: {
    kind: "text",
    pattern: ENV_NAME,
    format: ENV_NAME_FORMAT,
    description: `The variable that turns the document and page on when it is ${OPENAPI_GATE.enabledValue}; .env.example sets it for local runs, and a deploy turns them on only by setting it (default: ${OPENAPI_DEFAULTS.enableEnv}).`,
    default: OPENAPI_DEFAULTS.enableEnv,
  },
  excludeAuthCatchAll: {
    kind: "boolean",
    description: `Leave ${AUTH_CATCH_ALL} (better-auth's catch-all, which has no schema) out of the document while the auth module is applied (default: ${OPENAPI_DEFAULTS.excludeAuthCatchAll}).`,
    default: OPENAPI_DEFAULTS.excludeAuthCatchAll,
  },
  excludePaths: {
    kind: "text",
    pattern: PATH_LIST,
    format:
      "comma-separated route paths as Elysia declares them (/items/:id), or empty",
    description:
      "Routes left out of the document, after the auth catch-all excludeAuthCatchAll leaves out; an extension file's exclude.paths are added to these (default: none).",
    default: OPENAPI_DEFAULTS.excludePaths,
  },
  ...extensionAnswerSpecs(
    OPENAPI_LIB_PATH,
    {
      what: `${OPENAPI_PACKAGE} options, spread last`,
      defaultExport: OPENAPI_DEFAULTS.extensionExport,
    },
    OPENAPI_EXTENSION,
  ),
};

export interface OpenapiExtension {
  readonly file: string;
  readonly exported: string;
}

export interface OpenapiPlan {
  readonly path: string;
  readonly specPath: string;
  readonly ui: OpenapiUi;
  readonly title: string;
  readonly version: string;
  readonly description: string;
  readonly production: boolean;
  readonly enableEnv: string;
  /** Every path the document leaves out: the auth catch-all (while auth is applied and excluded), then excludePaths. */
  readonly excludes: readonly string[];
  readonly extension: OpenapiExtension | undefined;
}

function text(
  answers: DeepReadonly<Answers>,
  key: keyof typeof OPENAPI_DEFAULTS,
): string {
  const value = answers[key];
  return isUnset(value) ? String(OPENAPI_DEFAULTS[key]) : String(value);
}

function listOf(value: string): string[] {
  return value.split(LIST_SEPARATOR).filter((item) => item !== "");
}

function uiOf(value: string): OpenapiUi {
  const ui = OPENAPI_UIS.find((candidate) => candidate === value);
  if (ui === undefined) {
    throw new Error(
      `${OPENAPI_MODULE_ID}: ui must be one of ${OPENAPI_UIS.join(", ")}, not ${value}.`,
    );
  }
  return ui;
}

function resolveExtension(
  answers: OpenapiAnswers,
): OpenapiExtension | undefined {
  const file = extensionFile(OPENAPI_EXTENSION, answers);
  if (file === undefined) return undefined;
  const exported = extensionExport(
    OPENAPI_EXTENSION,
    answers,
    OPENAPI_DEFAULTS.extensionExport,
  );
  return { file, exported };
}

function excludesOf(
  answers: DeepReadonly<OpenapiAnswers>,
  authApplied: boolean,
): string[] {
  const auth =
    authApplied &&
    (answers.excludeAuthCatchAll ?? OPENAPI_DEFAULTS.excludeAuthCatchAll);
  const own = listOf(text(answers, "excludePaths"));
  return auth ? [AUTH_CATCH_ALL, ...own] : own;
}

/** The answers resolved, `title` defaulting to the app name and `specPath` to `<path>/json`; `authApplied` says whether the auth module's catch-all exists to leave out. */
export function resolveOpenapi(
  answers: DeepReadonly<OpenapiAnswers>,
  appName: string,
  authApplied: boolean,
): OpenapiPlan {
  const path = text(answers, "path");
  const specPath = text(answers, "specPath");
  const title = text(answers, "title");
  const production = answers.production ?? OPENAPI_DEFAULTS.production;
  const document = specPath === "" ? `${path}${SPEC_SUFFIX}` : specPath;
  if (document === path) {
    throw new Error(
      `${OPENAPI_MODULE_ID}: specPath ${document} is the page's own path; pick another, or leave it empty for ${path}${SPEC_SUFFIX}.`,
    );
  }
  return {
    path,
    specPath: document,
    ui: uiOf(text(answers, "ui")),
    title: title === "" ? appName : title,
    version: text(answers, "version"),
    description: text(answers, "description"),
    production,
    enableEnv: text(answers, "enableEnv"),
    excludes: excludesOf(answers, authApplied),
    extension: resolveExtension({ ...answers }),
  };
}

/** The plan the manifest records, or undefined while the module is not applied or its answers no longer resolve. */
export function recordedOpenapi(
  manifest: DeepReadonly<Manifest>,
  appName: string,
): OpenapiPlan | undefined {
  const answers = manifest.modules[OPENAPI_MODULE_ID]?.answers;
  if (answers === undefined) return undefined;
  try {
    return resolveOpenapi(answers, appName, isAuthApplied(manifest));
  } catch {
    return undefined;
  }
}

export function isAuthApplied(manifest: DeepReadonly<Manifest>): boolean {
  return AUTH_MODULE_ID in manifest.modules;
}

/** Where the document is served, as the AGENTS.md block and the skill say it, including that an extension file can override the gate. */
export function openapiGateNote(
  plan: Pick<OpenapiPlan, "production" | "enableEnv">,
): string {
  if (plan.production) {
    return "served in every environment unless an extension file overrides enabled";
  }
  return `by default served only where ${plan.enableEnv}=${OPENAPI_GATE.enabledValue}, which .env.example sets for local runs, or under a test runner; an extension file can override the gate`;
}
