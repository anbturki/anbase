import { resolve } from "node:path";
import {
  LEGACY_OPENINGS,
  type LegacyOpening,
  MCP_SERVE_DEFAULTS,
} from "@anbase/mcp/server";
import { isValidScope, WORKSPACE_MANAGERS } from "@anbase/scaffold";
import { z } from "zod";
import { BUMP_SCOPES } from "../bumps";
import { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import { CLI_COMMAND } from "../contract/commands";
import { CLI_BIN } from "../contract/spelling";
import { EJECT_DEFAULTS } from "../eject/constants";
import {
  CONFIRM_POLICIES,
  CONFIRM_POLICY,
  CONFIRMATION_KIND,
  CONFIRMATION_KINDS,
  type ConfirmationKind,
  type ConfirmPolicy,
} from "./confirm/gate";
import {
  type DocsByScope,
  docsByScopeSchema,
  docsServerSchema,
  type ProjectResourceOptions,
} from "./docs-options";
import { DOCS_SERVER_NAME } from "./docs-server";

const LIST_SEPARATOR = ",";
const SECONDS_PER_DAY = 86_400;
const BOOLEAN_TEXTS = ["true", "false"] as const;
type BooleanText = (typeof BOOLEAN_TEXTS)[number];
const TRUE_TEXT: BooleanText = "true";

/** Every value `anbase mcp` runs with when no flag or variable overrides it. */
export const MCP_DEFAULTS = {
  readOnly: false,
  confirmTtlSeconds: 600,
  confirmKind: CONFIRMATION_KIND.token satisfies ConfirmationKind,
  confirmPolicy: CONFIRM_POLICY.default satisfies ConfirmPolicy,
  maxCallSeconds: 900,
  moduleTools: false,
  docsScopes: BUMP_SCOPES,
  docsServer: DOCS_SERVER_NAME,
  docsByScope: {} satisfies DocsByScope,
  workspaceManager: EJECT_DEFAULTS.manager,
  legacy: MCP_SERVE_DEFAULTS.legacy satisfies LegacyOpening,
} as const;

/**
 * The variables `anbase mcp` reads, each documented with its default. The
 * plugin launcher (plugins/anbase-kit/mcp/anbase-mcp.ts) sets `projectDir`
 * by name; `tests/mcp-config.test.ts` checks the two agree.
 */
export const MCP_ENV = {
  projectDir: "ANBASE_MCP_PROJECT_DIR",
  claudeProjectDir: "CLAUDE_PROJECT_DIR",
  roots: "ANBASE_MCP_ROOTS",
  tools: "ANBASE_MCP_TOOLS",
  readOnly: "ANBASE_MCP_READ_ONLY",
  confirmTtlSeconds: "ANBASE_MCP_CONFIRM_TTL_SECONDS",
  confirmKind: "ANBASE_MCP_CONFIRM_GATE",
  confirmPolicy: "ANBASE_MCP_CONFIRM",
  maxCallSeconds: "ANBASE_MCP_MAX_CALL_SECONDS",
  moduleTools: "ANBASE_MCP_MODULE_TOOLS",
  docsScopes: "ANBASE_MCP_DOCS_SCOPES",
  docsServer: "ANBASE_MCP_DOCS_SERVER",
  docsByScope: "ANBASE_MCP_DOCS_BY_SCOPE",
  workspaceManager: "ANBASE_MCP_WORKSPACE_MANAGER",
  legacy: "ANBASE_MCP_LEGACY",
} as const;

/** How the default project is chosen, as tool descriptions state it. */
export const PROJECT_DIR_CHAIN = `--cwd, else ${MCP_ENV.projectDir}, else ${MCP_ENV.claudeProjectDir}, else the server's working directory`;

export interface McpSettings extends ProjectResourceOptions {
  /** The project a tool acts on when it names none, and the directory `init` creates projects under. */
  projectDir: string;
  /** Directories tools may act in; every path a tool is given must resolve inside one. */
  roots: readonly string[];
  /** Tool names to expose; `undefined` exposes all. Checked against the served tools. */
  tools: readonly string[] | undefined;
  /** Only the tools that change nothing. */
  readOnly: boolean;
  /** How long a confirmation stays valid. */
  confirmTtlSeconds: number;
  /** The confirmation adapter. */
  confirmKind: ConfirmationKind;
  /** Which apply calls need a confirmation: each tool's own rule, all, or none. */
  confirmPolicy: ConfirmPolicy;
  /** How long one tool call may run, waiting for its turn included, before it returns a timeout and its commands are killed. */
  maxCallSeconds: number;
  /** Serve the tools the project's modules declare; loading them runs the project's code, so it is off unless asked for. */
  moduleTools: boolean;
  /** Whether a client opening with the 2025-era handshake is served or refused; 2026-07-28 is always served. */
  legacy: LegacyOpening;
}

export interface McpFlags {
  cwd?: string;
  readOnly: boolean;
}

const nameList = z.string().transform((value) =>
  value
    .split(LIST_SEPARATOR)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== ""),
);

function jsonOf(text: string, ctx: z.RefinementCtx): unknown {
  try {
    return JSON.parse(text);
  } catch {
    ctx.addIssue({
      code: "custom",
      message: `takes a JSON object keyed by scope, such as {"@acme":{"server":"acme-docs"}}`,
    });
    return z.NEVER;
  }
}

const envSchema = z.object({
  [MCP_ENV.projectDir]: z.string().min(1).optional(),
  // Claude Code resolves ${CLAUDE_PROJECT_DIR} in a plugin server's env but exports only
  // CLAUDE_PLUGIN_ROOT and CLAUDE_PLUGIN_DATA to it (code.claude.com/docs/en/plugins-reference,
  // "Where each variable resolves"): the plugin passes it on as ANBASE_MCP_PROJECT_DIR.
  [MCP_ENV.claudeProjectDir]: z.string().min(1).optional(),
  [MCP_ENV.roots]: nameList.optional(),
  [MCP_ENV.tools]: nameList.optional(),
  [MCP_ENV.readOnly]: z.enum(BOOLEAN_TEXTS).optional(),
  [MCP_ENV.confirmTtlSeconds]: z.coerce
    .number()
    .int()
    .min(1)
    .max(SECONDS_PER_DAY)
    .optional(),
  [MCP_ENV.confirmKind]: z.enum(CONFIRMATION_KINDS).optional(),
  [MCP_ENV.confirmPolicy]: z.enum(CONFIRM_POLICIES).optional(),
  [MCP_ENV.maxCallSeconds]: z.coerce
    .number()
    .int()
    .min(1)
    .max(SECONDS_PER_DAY)
    .optional(),
  [MCP_ENV.moduleTools]: z.enum(BOOLEAN_TEXTS).optional(),
  [MCP_ENV.docsScopes]: nameList
    .refine((scopes) => scopes.every(isValidScope), {
      message: "takes comma-separated npm scopes such as @anbase,@acme",
    })
    .optional(),
  [MCP_ENV.docsServer]: docsServerSchema.optional(),
  [MCP_ENV.docsByScope]: z
    .string()
    .transform(jsonOf)
    .pipe(docsByScopeSchema)
    .optional(),
  [MCP_ENV.workspaceManager]: z.enum(WORKSPACE_MANAGERS).optional(),
  [MCP_ENV.legacy]: z.enum(LEGACY_OPENINGS).optional(),
});

const ENV_HINT = "Fix the variable, or unset it for its default.";

/** A setting the server cannot run with: it stops before serving anything. */
export function invalidConfig(message: string, hint = ENV_HINT): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.INVALID_CONFIG,
    message: `${CLI_BIN} ${CLI_COMMAND.mcp}: ${message}`,
    hint,
  });
}

function parsedEnv(
  env: Readonly<Record<string, string | undefined>>,
): z.infer<typeof envSchema> {
  const result = envSchema.safeParse(env);
  if (result.success) return result.data;
  const problems = result.error.issues.map(
    (issue) => `${issue.path.join(".")}: ${issue.message}`,
  );
  throw invalidConfig(problems.join("; "));
}

function switchOf(value: BooleanText | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value === TRUE_TEXT;
}

/** Where resource options came from, so an error names what to change: a variable, or an argument in code. */
export const RESOURCE_OPTION_SOURCES = ["env", "code"] as const;
export type ResourceOptionSource = (typeof RESOURCE_OPTION_SOURCES)[number];
export const RESOURCE_OPTION_SOURCE = {
  env: "env",
  code: "code",
} as const satisfies Record<ResourceOptionSource, ResourceOptionSource>;

type CheckedOption = Exclude<keyof ProjectResourceOptions, "workspaceManager">;

const SOURCE_HINT = {
  env: ENV_HINT,
  code: "Fix the value passed to createProjectServer (its settings or resources option).",
} as const satisfies Record<ResourceOptionSource, string>;

function labelOf(option: CheckedOption, source: ResourceOptionSource): string {
  if (source === RESOURCE_OPTION_SOURCE.code) return option;
  return `${MCP_ENV[option]} (${option})`;
}

function issuesOf(error: z.ZodError, label: string): string[] {
  return error.issues.map((issue) => {
    const path = [label, ...issue.path].filter((part) => part !== "");
    return `${path.join(".")}: ${issue.message}`;
  });
}

/**
 * The resource options as the docs resource serves them (each value as its
 * schema normalises it), or an error naming every problem: a scope that is
 * not an npm scope, a bad layout or server, or a `docsByScope` key outside
 * `docsScopes` (it would never be read).
 */
export function checkedResourceOptions(
  options: ProjectResourceOptions,
  source: ResourceOptionSource,
): ProjectResourceOptions {
  const label = (option: CheckedOption) => labelOf(option, source);
  const problems: string[] = [];
  const invalidScopes = options.docsScopes.filter(
    (scope) => !isValidScope(scope),
  );
  if (invalidScopes.length) {
    problems.push(
      `${label("docsScopes")}: not npm scopes: ${invalidScopes.join(", ")}`,
    );
  }
  const server = docsServerSchema.safeParse(options.docsServer);
  if (!server.success) {
    problems.push(...issuesOf(server.error, label("docsServer")));
  }
  const byScope = docsByScopeSchema.safeParse(options.docsByScope);
  if (!byScope.success) {
    problems.push(...issuesOf(byScope.error, label("docsByScope")));
  }
  const unlisted = Object.keys(options.docsByScope).filter(
    (scope) => !options.docsScopes.includes(scope),
  );
  if (unlisted.length) {
    problems.push(
      `${label("docsByScope")} names ${unlisted.join(", ")}, which ${label("docsScopes")} does not list (${options.docsScopes.join(", ")}); add the scope there or drop the entry`,
    );
  }
  const valid = server.success && byScope.success && !problems.length;
  if (!valid) throw invalidConfig(problems.join("; "), SOURCE_HINT[source]);
  return { ...options, docsServer: server.data, docsByScope: byScope.data };
}

/** The server's settings: flags over variables over `MCP_DEFAULTS`. */
export function mcpSettingsOf(
  flags: McpFlags,
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): McpSettings {
  const parsed = parsedEnv(env);
  const projectDir = resolve(
    cwd,
    flags.cwd ??
      parsed[MCP_ENV.projectDir] ??
      parsed[MCP_ENV.claudeProjectDir] ??
      cwd,
  );
  const roots = parsed[MCP_ENV.roots]?.map((root) => resolve(projectDir, root));
  const docsScopes = parsed[MCP_ENV.docsScopes];
  const settings: McpSettings = {
    projectDir,
    roots: roots?.length ? roots : [projectDir],
    tools: parsed[MCP_ENV.tools],
    readOnly:
      flags.readOnly ||
      switchOf(parsed[MCP_ENV.readOnly], MCP_DEFAULTS.readOnly),
    confirmTtlSeconds:
      parsed[MCP_ENV.confirmTtlSeconds] ?? MCP_DEFAULTS.confirmTtlSeconds,
    confirmKind: parsed[MCP_ENV.confirmKind] ?? MCP_DEFAULTS.confirmKind,
    confirmPolicy: parsed[MCP_ENV.confirmPolicy] ?? MCP_DEFAULTS.confirmPolicy,
    maxCallSeconds:
      parsed[MCP_ENV.maxCallSeconds] ?? MCP_DEFAULTS.maxCallSeconds,
    moduleTools: switchOf(
      parsed[MCP_ENV.moduleTools],
      MCP_DEFAULTS.moduleTools,
    ),
    docsScopes: docsScopes?.length ? docsScopes : MCP_DEFAULTS.docsScopes,
    docsServer: parsed[MCP_ENV.docsServer] ?? MCP_DEFAULTS.docsServer,
    docsByScope: parsed[MCP_ENV.docsByScope] ?? MCP_DEFAULTS.docsByScope,
    workspaceManager:
      parsed[MCP_ENV.workspaceManager] ?? MCP_DEFAULTS.workspaceManager,
    legacy: parsed[MCP_ENV.legacy] ?? MCP_DEFAULTS.legacy,
  };
  return {
    ...settings,
    ...checkedResourceOptions(settings, RESOURCE_OPTION_SOURCE.env),
  };
}
