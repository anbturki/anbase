import {
  LEGACY_OPENING,
  LEGACY_OPENINGS,
  MCP_ENDPOINT_DEFAULTS,
} from "@anbase/mcp/defaults";
import type { Answers, DeepReadonly, Manifest } from "@anbase/scaffold";
import { type AnswerSpecs, isUnset } from "../../answers";
import type { AUTH_DEFAULTS } from "../auth/defaults";
import { AUTH_MODULE_ID } from "../auth/files";
import { MCP_OAUTH_DEFAULTS } from "../auth/mcp-oauth-answers";
import { generatedMountCollision, ROUTE_PATH_PATTERN } from "../backend/health";
import { API_MOUNT } from "../paths";

type ManifestView = DeepReadonly<Manifest> | undefined;

/**
 * Who an MCP request acts for: a resolver the project writes (custom), a
 * better-auth session, an MCP OAuth access token, or a token or API key.
 */
export const MCP_AUTH_MODES = [
  "custom",
  "session",
  "mcp-token",
  "mcp-auth",
] as const;
export type McpAuthMode = (typeof MCP_AUTH_MODES)[number];
export const MCP_AUTH_MODE = {
  custom: "custom",
  session: "session",
  "mcp-token": "mcp-token",
  "mcp-auth": "mcp-auth",
} as const satisfies { readonly [K in McpAuthMode]: K };

/** `@anbase/mcp`'s own openings, read from its SDK-free `defaults` entry. */
export const MCP_LEGACY_OPENINGS = LEGACY_OPENINGS;
export type McpLegacyOpening = (typeof MCP_LEGACY_OPENINGS)[number];

const MIN_RESULT_BYTES = 1;
const MAX_RESULT_BYTES_LIMIT = 64 * 1024 * 1024;

export const MCP_MODULE_DEFAULTS = {
  path: MCP_ENDPOINT_DEFAULTS.path,
  auth: MCP_AUTH_MODE.custom,
  scopes: "",
  maxResultBytes: MCP_ENDPOINT_DEFAULTS.maxResultBytes,
  legacy: LEGACY_OPENING.serve,
  allowedOriginHosts: "",
  allowedHosts: "",
  dir: "mcp",
} as const satisfies Answers;

export interface McpAnswers extends Record<string, unknown> {
  path?: string;
  auth?: McpAuthMode;
  scopes?: string;
  maxResultBytes?: number;
  legacy?: McpLegacyOpening;
  allowedOriginHosts?: string;
  allowedHosts?: string;
  dir?: string;
}

const LIST_SEPARATOR = ",";
const SCOPE = "[a-z][a-z0-9_:.-]{0,63}";
const SCOPE_LIST = new RegExp(`^(?:${SCOPE}(?:,${SCOPE})*)?$`);
const HOST = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const HOSTNAME = `${HOST}(?:\\.${HOST})*`;
const HOST_LIST = new RegExp(`^(?:${HOSTNAME}(?:,${HOSTNAME})*)?$`);
const DIR = /^[a-z][a-z0-9-]{0,39}$/;

/** auth's answers the module reads; never re-declared here. */
const AUTH_ANSWER = {
  mcpOAuth: "mcpOAuth",
  apiKeys: "apiKeys",
  resourcePath: "mcpResourcePath",
  scopes: "mcpScopes",
} as const satisfies Record<
  string,
  keyof typeof MCP_OAUTH_DEFAULTS | keyof typeof AUTH_DEFAULTS
>;

function isUnderApi(path: string): boolean {
  return path === API_MOUNT || path.startsWith(`${API_MOUNT}/`);
}

/** Why `path` cannot be the MCP endpoint, or undefined. */
function pathRefusal(
  path: string,
  manifest?: ManifestView,
): string | undefined {
  if (isUnderApi(path)) {
    return `the MCP endpoint is a URL people and agents see, so it stays off ${API_MOUNT}; pick a path such as ${MCP_MODULE_DEFAULTS.path}`;
  }
  return generatedMountCollision(path, manifest);
}

export const mcpAnswerSpecs: AnswerSpecs = {
  path: {
    kind: "text",
    pattern: ROUTE_PATH_PATTERN,
    format: `a lowercase path such as ${MCP_MODULE_DEFAULTS.path}`,
    check: pathRefusal,
    description: `Path the backend answers MCP on. With auth=mcp-token or mcp-auth it is auth.mcpResourcePath, the resource tokens are issued for (default: auth.mcpResourcePath with those, else ${MCP_MODULE_DEFAULTS.path}).`,
  },
  auth: {
    kind: "choice",
    values: MCP_AUTH_MODES,
    description: `Who a request acts for: custom (a resolver the project writes in src/<dir>/authenticate.ts, refusing everyone until written), session (a better-auth session; needs auth), mcp-token (an MCP OAuth access token; needs auth.mcpOAuth) or mcp-auth (an access token or an API key; needs auth.mcpOAuth and auth.apiKeys) (default: ${MCP_MODULE_DEFAULTS.auth}).`,
    default: MCP_MODULE_DEFAULTS.auth,
  },
  scopes: {
    kind: "text",
    pattern: SCOPE_LIST,
    format: "comma-separated scopes, each one of auth.mcpScopes, or empty",
    description:
      "Scopes every request's token must hold, with auth=mcp-token or mcp-auth (default: none).",
    default: MCP_MODULE_DEFAULTS.scopes,
  },
  maxResultBytes: {
    kind: "integer",
    min: MIN_RESULT_BYTES,
    max: MAX_RESULT_BYTES_LIMIT,
    description: `Largest serialised tool result in bytes; a larger one is answered RESULT_TOO_LARGE (default: ${MCP_MODULE_DEFAULTS.maxResultBytes}).`,
    default: MCP_MODULE_DEFAULTS.maxResultBytes,
  },
  legacy: {
    kind: "choice",
    values: MCP_LEGACY_OPENINGS,
    description: `2025-era clients (initialize handshake): serve answers them statelessly, reject lets only MCP 2026-07-28 clients in (default: ${MCP_MODULE_DEFAULTS.legacy}).`,
    default: MCP_MODULE_DEFAULTS.legacy,
  },
  allowedOriginHosts: {
    kind: "text",
    pattern: HOST_LIST,
    format: "comma-separated lowercase hostnames, or empty",
    description:
      "Hostnames besides the request's own a browser Origin may name; other browser origins are refused 403 (default: none).",
    default: MCP_MODULE_DEFAULTS.allowedOriginHosts,
  },
  allowedHosts: {
    kind: "text",
    pattern: HOST_LIST,
    format: "comma-separated lowercase hostnames, or empty",
    description:
      "Hostnames the Host header may name; any other is refused 403. Set it (localhost, 127.0.0.1) wherever DNS rebinding matters, such as a backend bound to localhost or a private network (default: none, no Host check).",
    default: MCP_MODULE_DEFAULTS.allowedHosts,
  },
  dir: {
    kind: "text",
    pattern: DIR,
    format: "a lowercase directory name (letters, digits, -)",
    description: `Directory under apps/backend/src for the project-owned tools.ts (and authenticate.ts with auth=custom) (default: ${MCP_MODULE_DEFAULTS.dir}).`,
    default: MCP_MODULE_DEFAULTS.dir,
  },
};

export interface McpPlan {
  readonly path: string;
  readonly auth: McpAuthMode;
  readonly scopes: readonly string[];
  readonly maxResultBytes: number;
  readonly legacy: McpLegacyOpening;
  readonly allowedOriginHosts: readonly string[];
  readonly allowedHosts: readonly string[];
  readonly dir: string;
}

function authAnswers(
  manifest: ManifestView,
): DeepReadonly<Answers> | undefined {
  return manifest?.modules[AUTH_MODULE_ID]?.answers;
}

function authOn(manifest: ManifestView, key: string): boolean {
  return authAnswers(manifest)?.[key] === true;
}

function isTokenMode(mode: McpAuthMode): boolean {
  return (
    mode === MCP_AUTH_MODE["mcp-token"] || mode === MCP_AUTH_MODE["mcp-auth"]
  );
}

/** What the mode needs from the auth module, or undefined when the manifest has it. */
function authRequirement(
  mode: McpAuthMode,
  manifest: ManifestView,
): string | undefined {
  const hasAuth = authAnswers(manifest) !== undefined;
  if (mode === MCP_AUTH_MODE.custom) return undefined;
  if (!hasAuth) return "the auth module (anbase add auth)";
  if (mode === MCP_AUTH_MODE.session) return undefined;
  if (!authOn(manifest, AUTH_ANSWER.mcpOAuth)) {
    return `auth.${AUTH_ANSWER.mcpOAuth}=true`;
  }
  if (
    mode === MCP_AUTH_MODE["mcp-auth"] &&
    !authOn(manifest, AUTH_ANSWER.apiKeys)
  ) {
    return `auth.${AUTH_ANSWER.apiKeys}=true`;
  }
  return undefined;
}

function recordedText(
  manifest: ManifestView,
  key: string,
  fallback: string,
): string {
  const value = authAnswers(manifest)?.[key];
  return typeof value === "string" ? value : fallback;
}

function list(value: string): string[] {
  return value === "" ? [] : value.split(LIST_SEPARATOR);
}

function choice<T extends string>(
  key: string,
  value: unknown,
  values: readonly T[],
): T {
  const match = values.find((candidate) => candidate === value);
  if (match === undefined) {
    throw new Error(
      `mcp: ${key} must be one of ${values.join(", ")}, not ${String(value)}.`,
    );
  }
  return match;
}

function text(key: string, value: unknown, pattern: RegExp): string {
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`mcp: ${key} is not valid: ${String(value)}.`);
  }
  return value;
}

function orDefault(value: unknown, fallback: unknown): unknown {
  return isUnset(value) ? fallback : value;
}

function resolvePath(
  answers: DeepReadonly<Answers>,
  mode: McpAuthMode,
  manifest: ManifestView,
): string {
  const answered = answers.path;
  if (!isTokenMode(mode)) {
    const path = String(orDefault(answered, MCP_MODULE_DEFAULTS.path));
    const refusal = pathRefusal(path, manifest);
    if (refusal !== undefined)
      throw new Error(`mcp: path ${path}: ${refusal}.`);
    return path;
  }
  const resource = recordedText(
    manifest,
    AUTH_ANSWER.resourcePath,
    MCP_OAUTH_DEFAULTS.mcpResourcePath,
  );
  if (!isUnset(answered) && answered !== resource) {
    throw new Error(
      `mcp: path ${String(answered)} differs from auth.${AUTH_ANSWER.resourcePath} (${resource}), the resource access tokens are issued for; leave mcp.path unset, or change auth.${AUTH_ANSWER.resourcePath}.`,
    );
  }
  return resource;
}

function resolveScopes(
  answers: DeepReadonly<Answers>,
  mode: McpAuthMode,
  manifest: ManifestView,
): string[] {
  const scopes = list(
    text(
      "scopes",
      orDefault(answers.scopes, MCP_MODULE_DEFAULTS.scopes),
      SCOPE_LIST,
    ),
  );
  if (!scopes.length) return scopes;
  if (!isTokenMode(mode)) {
    throw new Error(
      `mcp: scopes apply to auth=${MCP_AUTH_MODE["mcp-token"]} or ${MCP_AUTH_MODE["mcp-auth"]}, not ${mode}; clear it with --answer mcp.scopes=.`,
    );
  }
  const granted = list(
    recordedText(manifest, AUTH_ANSWER.scopes, MCP_OAUTH_DEFAULTS.mcpScopes),
  );
  const unknown = scopes.filter((scope) => !granted.includes(scope));
  if (unknown.length) {
    throw new Error(
      `mcp: scopes names ${unknown.join(", ")}, which auth.${AUTH_ANSWER.scopes} (${granted.join(", ")}) does not list.`,
    );
  }
  return scopes;
}

function resolveMaxResultBytes(answered: unknown): number {
  const value = Number(orDefault(answered, MCP_MODULE_DEFAULTS.maxResultBytes));
  const inRange =
    Number.isInteger(value) &&
    value >= MIN_RESULT_BYTES &&
    value <= MAX_RESULT_BYTES_LIMIT;
  if (!inRange) {
    throw new Error(
      `mcp: maxResultBytes must be a whole number from ${MIN_RESULT_BYTES} to ${MAX_RESULT_BYTES_LIMIT}, not ${String(answered)}.`,
    );
  }
  return value;
}

/** Answers come back untyped from the manifest, so each is checked here, against the auth answers too. */
export function resolveMcp(
  answers: DeepReadonly<Answers>,
  manifest: ManifestView,
): McpPlan {
  const auth = choice(
    "auth",
    orDefault(answers.auth, MCP_MODULE_DEFAULTS.auth),
    MCP_AUTH_MODES,
  );
  const missing = authRequirement(auth, manifest);
  if (missing !== undefined) {
    throw new Error(
      `mcp: auth=${auth} needs ${missing}; add it first, or pass --answer mcp.auth=<another of ${MCP_AUTH_MODES.join(", ")}>.`,
    );
  }
  const maxResultBytes = resolveMaxResultBytes(answers.maxResultBytes);
  return {
    path: resolvePath(answers, auth, manifest),
    auth,
    scopes: resolveScopes(answers, auth, manifest),
    maxResultBytes,
    legacy: choice(
      "legacy",
      orDefault(answers.legacy, MCP_MODULE_DEFAULTS.legacy),
      MCP_LEGACY_OPENINGS,
    ),
    allowedOriginHosts: list(
      text(
        "allowedOriginHosts",
        orDefault(
          answers.allowedOriginHosts,
          MCP_MODULE_DEFAULTS.allowedOriginHosts,
        ),
        HOST_LIST,
      ),
    ),
    allowedHosts: list(
      text(
        "allowedHosts",
        orDefault(answers.allowedHosts, MCP_MODULE_DEFAULTS.allowedHosts),
        HOST_LIST,
      ),
    ),
    dir: text("dir", orDefault(answers.dir, MCP_MODULE_DEFAULTS.dir), DIR),
  };
}
