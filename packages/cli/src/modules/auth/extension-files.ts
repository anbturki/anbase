import { posix } from "node:path";
import type { Ctx } from "@anbase/scaffold";
import type { AnswerSpec, AnswerSpecs } from "../../answers";
import { EXTENSION_OFF, SEEDED_HEADER } from "../extension";
import { BACKEND_DIR, CLIENT_DIR } from "../paths";
import { API_KEY_VERIFIER_FILE } from "./api-key-verifier-source";
import { AUTH_API_KEYS_FILE } from "./api-keys";
import { CIMD_PACKAGE } from "./better-auth";
import { CLIENT_AUTH_CONFIG_PATH } from "./client-config-source";
import { AUTH_DEFAULTS } from "./defaults";
import { AUTH_SIGN_IN_EMAIL_FILE } from "./email-sign-in-source";
import {
  ADMIN_GUARD_FILE,
  ADMIN_PROMOTION_FILE,
  AUTH_ADMIN_FILE,
  AUTH_CLIENT_EXTENSION_FILE,
  AUTH_CLIENT_LIB_FILES,
  AUTH_CONFIG_FILE,
  AUTH_EMAIL_FILE,
  AUTH_EXTENSION_FILE,
  AUTH_SERVER_TRUST_FILE,
  AUTH_SIGN_UP_FILE,
} from "./files";
import { AUTH_INVITATION_EMAIL_FILE } from "./invitation-email-source";
import { AUTH_MCP_CLIENTS_FILE } from "./mcp-oauth-clients-source";
import { FRAME_GUARD_PATH } from "./mcp-oauth-pages";
import { AUTH_MCP_FILE, CIMD_EXTENSION_FIELD } from "./mcp-oauth-source";
import { MCP_GUARD_FILE, MCP_RESOURCE_ROUTE_FILE } from "./mcp-resource-source";
import { ORGANIZATION_AUDIT_FILE } from "./organization-audit";
import {
  AUTH_ORGANIZATION_FILE,
  ORGANIZATION_GUARD_FILE,
} from "./organization-files";
import { AUTH_SECURITY_FILE } from "./security-source";
import { SENT_LINK_PROXY_PATH } from "./sent-links";
import { includeIf } from "./source";

export const AUTH_EXTENSION_PATH = `${BACKEND_DIR}/src/lib/${AUTH_EXTENSION_FILE.file}.ts`;
export const AUTH_CLIENT_EXTENSION_PATH = `${CLIENT_DIR}/src/lib/${AUTH_CLIENT_EXTENSION_FILE.file}.ts`;

export interface AuthExtensionAnswers {
  extensionFile?: string;
  extensionExport?: string;
  clientExtensionFile?: string;
  clientExtensionExport?: string;
}

export interface ExtensionFile {
  readonly file: string;
  readonly exported: string;
}

export interface AuthExtensions {
  readonly backend: ExtensionFile | undefined;
  readonly client: ExtensionFile | undefined;
}

// Kebab case, like every other file in the lib directories.
const FILE_BODY = "[a-z][a-z0-9-]{0,62}";
const FILE_OR_OFF = new RegExp(`^(?:${FILE_BODY})?$`);
const IDENTIFIER = /^[a-z][A-Za-z0-9]{0,62}$/;
const FILE_FORMAT =
  "a lowercase file name without .ts (letters, digits and dashes, starting with a letter), or empty for no extension file";
const EXPORT_FORMAT =
  "a camelCase identifier (letters and digits, starting lowercase)";

const BACKEND_LIB = `${BACKEND_DIR}/src/lib`;
const CLIENT_LIB = `${CLIENT_DIR}/src/lib`;

// The auth module's own files; another module's file, or a directory such
// as the db module's lib/db, is found on disk by checkExtensionPaths.
const BACKEND_RESERVED_FILES: readonly string[] = [
  AUTH_CONFIG_FILE.file,
  AUTH_EXTENSION_FILE.file,
  AUTH_SERVER_TRUST_FILE.file,
  AUTH_SECURITY_FILE.file,
  AUTH_SIGN_IN_EMAIL_FILE.file,
  AUTH_INVITATION_EMAIL_FILE.file,
  AUTH_ORGANIZATION_FILE.file,
  ORGANIZATION_GUARD_FILE.file,
  ORGANIZATION_AUDIT_FILE.file,
  AUTH_API_KEYS_FILE.file,
  API_KEY_VERIFIER_FILE.file,
  AUTH_MCP_FILE.file,
  AUTH_MCP_CLIENTS_FILE.file,
  MCP_GUARD_FILE.file,
  MCP_RESOURCE_ROUTE_FILE.file,
  AUTH_SIGN_UP_FILE.file,
  AUTH_ADMIN_FILE.file,
  ADMIN_GUARD_FILE.file,
  ADMIN_PROMOTION_FILE.file,
  AUTH_EMAIL_FILE,
];

function libFileName(path: string): string {
  return posix.basename(path, posix.extname(path));
}

const CLIENT_RESERVED_FILES: readonly string[] = [
  AUTH_CLIENT_EXTENSION_FILE.file,
  AUTH_CLIENT_LIB_FILES.client,
  AUTH_CLIENT_LIB_FILES.port,
  libFileName(CLIENT_AUTH_CONFIG_PATH),
  libFileName(SENT_LINK_PROXY_PATH),
  libFileName(FRAME_GUARD_PATH),
];

function fileSpec(where: string, fallback: string): AnswerSpec {
  return {
    kind: "text",
    pattern: FILE_OR_OFF,
    format: FILE_FORMAT,
    description: `Project-owned file in ${where} the generated auth code reads, written once and never changed by anbase; empty writes no such file (default: ${fallback}).`,
    default: fallback,
  };
}

function exportSpec(what: string, fallback: string): AnswerSpec {
  return {
    kind: "text",
    pattern: IDENTIFIER,
    format: EXPORT_FORMAT,
    description: `Name of the ${what} the extension file exports (default: ${fallback}).`,
    default: fallback,
  };
}

export const EXTENSION_ANSWER_SPECS: AnswerSpecs = {
  extensionFile: fileSpec(
    `${BACKEND_DIR}/src/lib`,
    AUTH_DEFAULTS.extensionFile,
  ),
  extensionExport: exportSpec(
    "server extension",
    AUTH_DEFAULTS.extensionExport,
  ),
  clientExtensionFile: fileSpec(
    `${CLIENT_DIR}/src/lib`,
    AUTH_DEFAULTS.clientExtensionFile,
  ),
  clientExtensionExport: exportSpec(
    "client extension",
    AUTH_DEFAULTS.clientExtensionExport,
  ),
};

function checkedFile(
  key: string,
  value: unknown,
  reserved: readonly string[],
): string | undefined {
  if (value === EXTENSION_OFF) return undefined;
  if (typeof value !== "string" || !FILE_OR_OFF.test(value)) {
    throw new Error(
      `auth: ${key} must be ${FILE_FORMAT}, not ${String(value)}.`,
    );
  }
  if (reserved.includes(value)) {
    throw new Error(
      `auth: ${key} "${value}" is already used by generated code; pick a name other than ${reserved.join(", ")}.`,
    );
  }
  return value;
}

function checkedExport(key: string, value: unknown): string {
  if (typeof value === "string" && IDENTIFIER.test(value)) return value;
  throw new Error(
    `auth: ${key} must be ${EXPORT_FORMAT}, not ${String(value)}.`,
  );
}

function extensionOf(
  file: string | undefined,
  key: string,
  exported: unknown,
): ExtensionFile | undefined {
  if (file === undefined) return undefined;
  return { file, exported: checkedExport(key, exported) };
}

/** The two extension files, each undefined when its answer turns it off. */
export function resolveAuthExtensions(
  answers: AuthExtensionAnswers,
): AuthExtensions {
  const backendFile = checkedFile(
    "extensionFile",
    answers.extensionFile ?? AUTH_DEFAULTS.extensionFile,
    BACKEND_RESERVED_FILES,
  );
  const clientFile = checkedFile(
    "clientExtensionFile",
    answers.clientExtensionFile ?? AUTH_DEFAULTS.clientExtensionFile,
    CLIENT_RESERVED_FILES,
  );
  return {
    backend: extensionOf(
      backendFile,
      "extensionExport",
      answers.extensionExport ?? AUTH_DEFAULTS.extensionExport,
    ),
    client: extensionOf(
      clientFile,
      "clientExtensionExport",
      answers.clientExtensionExport ?? AUTH_DEFAULTS.clientExtensionExport,
    ),
  };
}

export function backendExtensionPath(extension: ExtensionFile): string {
  return `${BACKEND_LIB}/${extension.file}.ts`;
}

export function clientExtensionPath(extension: ExtensionFile): string {
  return `${CLIENT_LIB}/${extension.file}.ts`;
}

// The seeded file imports the generated type file; any other file there is
// another module's or the project's.
async function checkFree(
  ctx: Ctx,
  key: string,
  lib: string,
  extension: ExtensionFile,
  typesFile: string,
): Promise<void> {
  const file = `${lib}/${extension.file}.ts`;
  const taken = await ctx.exists(`${lib}/${extension.file}`);
  const ours =
    !(await ctx.exists(file)) ||
    (await ctx.read(file)).includes(`"./${typesFile}"`);
  if (!taken && ours) return;
  throw new Error(
    `auth: ${key} "${extension.file}" names ${taken ? `${lib}/${extension.file}` : file}, which is already in the project; pick another name.`,
  );
}

/** Refuses an extension file name another module or the project already uses on disk. */
export async function checkExtensionPaths(
  ctx: Ctx,
  extensions: AuthExtensions,
): Promise<void> {
  if (extensions.backend) {
    await checkFree(
      ctx,
      "extensionFile",
      BACKEND_LIB,
      extensions.backend,
      AUTH_EXTENSION_FILE.file,
    );
  }
  if (extensions.client) {
    await checkFree(
      ctx,
      "clientExtensionFile",
      CLIENT_LIB,
      extensions.client,
      AUTH_CLIENT_EXTENSION_FILE.file,
    );
  }
}

function reexport(fixed: string, extension: ExtensionFile): string {
  const binding =
    extension.exported === fixed ? fixed : `${extension.exported} as ${fixed}`;
  return `export { ${binding} } from "./${extension.file}";\n`;
}

/** With no extension file, the generated code reads this empty one instead. */
function emptyExtension(fixed: string, type: string, fields: string): string {
  return `
export const ${fixed} = {
${fields}} satisfies ${type};
`;
}

const BACKEND_FIELDS = "  plugins: [] as const,\n";
const CLIENT_FIELDS =
  "  plugins: [] as const,\n  organization: {},\n  admin: {},\n";

// The organization file's role type keeps an override to the configured roles.
function rolePermissionsField(organizations: boolean): string {
  if (!organizations) return "";
  return `  /** A role's permission set, in place of the generated one. */
  readonly rolePermissions?: Partial<Record<OrganizationRole, Role>>;
`;
}

function organizationTypeImports(organizations: boolean): string {
  if (!organizations) {
    return `import type { OrganizationOptions } from "better-auth/plugins";\n`;
  }
  return `import type { OrganizationOptions, Role } from "better-auth/plugins";
import type { OrganizationRole } from "./${AUTH_ORGANIZATION_FILE.file}";
`;
}

function cimdTypeImport(clientMetadataDocuments: boolean): string {
  return includeIf(
    clientMetadataDocuments,
    `import type { CimdOptions } from "${CIMD_PACKAGE}";\n`,
  );
}

function cimdField(clientMetadataDocuments: boolean): string {
  return includeIf(
    clientMetadataDocuments,
    `  /** With auth.mcpClientMetadataDocuments: @better-auth/cimd options, over anbase's; fetchClientMetadataResource replaces the address-pinning transport. */
  readonly ${CIMD_EXTENSION_FIELD}?: Partial<CimdOptions>;
`,
  );
}

export interface AuthExtensionShape {
  readonly organizations: boolean;
  readonly clientMetadataDocuments: boolean;
}

export function authExtensionSource(
  extension: ExtensionFile | undefined,
  shape: AuthExtensionShape,
): string {
  const { organizations, clientMetadataDocuments } = shape;
  const { exported, type } = AUTH_EXTENSION_FILE;
  const tail =
    extension === undefined
      ? emptyExtension(exported, type, BACKEND_FIELDS)
      : `\n${reexport(exported, extension)}`;
  return `${cimdTypeImport(clientMetadataDocuments)}import type { BetterAuthPlugin } from "better-auth";
${organizationTypeImports(organizations)}
/**
 * What the project's auth extension file may set. anbase regenerates this
 * file; the extension file itself is the project's.
 */
export interface ${type} {
  /**
   * Added after anbase's plugins. Write the array \`as const\`: a plain array
   * of several plugin types drops their session fields from the inferred types.
   */
  readonly plugins: readonly BetterAuthPlugin[];
  /** With auth.organizations: each runs after anbase's own hook of the same name. */
  readonly organizationHooks?: OrganizationOptions["organizationHooks"];
${rolePermissionsField(organizations)}  /** With auth.signUp=invite: true lets an address with no pending invitation create an account. */
  readonly allowSignUp?: (email: string) => Promise<boolean>;
${cimdField(clientMetadataDocuments)}}
${tail}`;
}

export function authClientExtensionSource(
  extension: ExtensionFile | undefined,
): string {
  const { exported, type } = AUTH_CLIENT_EXTENSION_FILE;
  const tail =
    extension === undefined
      ? emptyExtension(exported, type, CLIENT_FIELDS)
      : `\n${reexport(exported, extension)}`;
  return `import type { BetterAuthClientPlugin } from "better-auth/client";
import type {
  AdminClientOptions,
  OrganizationClientOptions,
} from "better-auth/client/plugins";

/**
 * What the project's auth client extension file may set. anbase regenerates
 * this file; the extension file itself is the project's.
 */
export interface ${type} {
  /** Added after anbase's client plugins. Write the array \`as const\`. */
  readonly plugins: readonly BetterAuthClientPlugin[];
  /** With auth.organizations: organizationClient()'s options, e.g. { ac, roles } so custom roles type-check. */
  readonly organization: OrganizationClientOptions;
  /** With auth.admin: adminClient()'s options, e.g. { ac, roles } for your own admin roles. */
  readonly admin: AdminClientOptions;
}
${tail}`;
}

export function authExtensionSeed(extension: ExtensionFile): string {
  return `${SEEDED_HEADER}
import type { ${AUTH_EXTENSION_FILE.type} } from "./${AUTH_EXTENSION_FILE.file}";

// Your own better-auth additions: plugins (with hooks on any auth path),
// organization hooks and role permissions, and who may sign up by invitation.
export const ${extension.exported} = {
${BACKEND_FIELDS}} satisfies ${AUTH_EXTENSION_FILE.type};
`;
}

export function authClientExtensionSeed(extension: ExtensionFile): string {
  return `${SEEDED_HEADER}
import type { ${AUTH_CLIENT_EXTENSION_FILE.type} } from "./${AUTH_CLIENT_EXTENSION_FILE.file}";

// Your own better-auth client plugins, and the options of organizationClient()
// and adminClient().
export const ${extension.exported} = {
${CLIENT_FIELDS}} satisfies ${AUTH_CLIENT_EXTENSION_FILE.type};
`;
}
