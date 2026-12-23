import type { Answers, Ctx, DeepReadonly, Manifest } from "@anbase/scaffold";
import {
  type AnswerSpecs,
  type RecordedBefore,
  recordedBeforeFills,
} from "../../answers";
import { MCP_DEFAULTS } from "../../mcp/config";
import { type DocsByScope, docsByScopeSchema } from "../../mcp/docs-options";
import type { BuiltInModuleId } from "../../module-ids";

export const ANBASE_MODULE_ID = "anbase" as const satisfies BuiltInModuleId;

export const ANBASE_REGISTRIES = ["npm", "verdaccio"] as const;
export type AnbaseRegistry = (typeof ANBASE_REGISTRIES)[number];

/** The registry only a contributor's own machine reaches, never a CI runner. */
export const LOCAL_REGISTRY: AnbaseRegistry = "verdaccio";

/**
 * Where anbase's agent instructions go: a managed block in AGENTS.md, the
 * CLAUDE.md section anbase wrote before AGENTS.md existed, or nowhere.
 */
export const AGENT_INSTRUCTIONS = ["agents-md", "claude-md", "none"] as const;
export type AgentInstructions = (typeof AGENT_INSTRUCTIONS)[number];
export const AGENT_INSTRUCTION = {
  agentsMd: "agents-md",
  claudeMd: "claude-md",
  none: "none",
} as const satisfies Record<string, AgentInstructions>;

/** Where the anbase-kit plugin's MCP launcher may find an @anbase/cli to run. */
export const PLUGIN_MCP_SOURCES = [
  "project",
  "checkout",
  "plugin-data",
] as const;

/** The marketplace source kinds Claude Code's extraKnownMarketplaces takes that anbase writes (code.claude.com/docs/en/settings-reference, "Marketplace source types"). */
export const MARKETPLACE_SOURCES = ["github", "git", "directory"] as const;
export type MarketplaceSource = (typeof MARKETPLACE_SOURCES)[number];
export const MARKETPLACE_SOURCE = {
  github: "github",
  git: "git",
  directory: "directory",
} as const satisfies { readonly [K in MarketplaceSource]: K };

/** The module version that added the agent answers; projects recorded before it keep what they had. */
const AGENT_ANSWERS_SINCE = "0.2.0";

const LIST_SEPARATOR = ",";

export const ANBASE_DEFAULTS = {
  registry: "npm",
  agentInstructions: AGENT_INSTRUCTION.agentsMd,
  claudeImport: true,
  guidelinesDir: ".ai/guidelines",
  guidelineScopes: MCP_DEFAULTS.docsScopes.join(LIST_SEPARATOR),
  docsByScope: "",
  claudePlugin: true,
  pluginMarketplaceSource: MARKETPLACE_SOURCE.github,
  pluginMarketplace: "anbturki/anbase",
  pluginMarketplaceName: "anbase",
  pluginName: "anbase-kit",
  pluginMcpSources: "project,plugin-data",
  mcpServerName: "anbase",
} as const satisfies Answers;

export interface AnbaseAnswers extends Record<string, unknown> {
  registry?: AnbaseRegistry;
  agentInstructions?: AgentInstructions;
  claudeImport?: boolean;
  guidelinesDir?: string;
  guidelineScopes?: string;
  docsByScope?: string;
  claudePlugin?: boolean;
  pluginMarketplaceSource?: MarketplaceSource;
  pluginMarketplace?: string;
  pluginMarketplaceName?: string;
  pluginName?: string;
  pluginMcpSources?: string;
  mcpConfig?: boolean;
  mcpServerName?: string;
}

const RECORDED_BEFORE = {
  agentInstructions: {
    version: AGENT_ANSWERS_SINCE,
    value: AGENT_INSTRUCTION.claudeMd,
  },
  claudePlugin: { version: AGENT_ANSWERS_SINCE, value: false },
  mcpConfig: { version: AGENT_ANSWERS_SINCE, value: false },
} as const satisfies Record<string, RecordedBefore<string | boolean>>;

// A project-relative path: segments of letters, digits, `.`, `_`, `-`, never `.` or `..`.
const SEGMENT = String.raw`(?!\.{1,2}(?:/|$))[A-Za-z0-9._-]+`;
const RELATIVE_DIR = new RegExp(`^(?:${SEGMENT}(?:/${SEGMENT})*)?$`);
const SCOPE = "@[a-z0-9][a-z0-9._~-]*";
const SCOPE_LIST = new RegExp(`^${SCOPE}(?:,${SCOPE})*$`);
const GITHUB_REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const GIT_URL = /^(?:https:\/\/|ssh:\/\/|git@[A-Za-z0-9.-]+:)\S{1,400}$/;
const LOCAL_PATH = /^[^\0\r\n]{1,500}$/;
const MARKETPLACE_LOCATION = /^[^\0\r\n]{1,500}$/;
// The id is `<plugin>@<marketplace>`, so neither name holds an `@`.
const PLUGIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const JSON_OBJECT_OR_EMPTY = /^(?:\{[^\r\n]*\})?$/;

/** What `pluginMarketplace` names for each source kind, and the source field Claude Code reads it from. */
const MARKETPLACE_LOCATIONS = {
  github: {
    field: "repo",
    pattern: GITHUB_REPO,
    format: "a GitHub repository, OWNER/REPO",
  },
  git: {
    field: "url",
    pattern: GIT_URL,
    format: "an https://, ssh:// or git@host: git URL",
  },
  directory: {
    field: "path",
    pattern: LOCAL_PATH,
    format: "a local directory path",
  },
} as const satisfies Record<
  MarketplaceSource,
  { field: string; pattern: RegExp; format: string }
>;

/** The JSON a `docsByScope` answer holds, or why it is refused. */
function parsedDocsByScope(value: string): DocsByScope | string {
  if (value === "") return MCP_DEFAULTS.docsByScope;
  let json: unknown;
  try {
    json = JSON.parse(value);
  } catch {
    return "takes a JSON object keyed by scope";
  }
  const parsed = docsByScopeSchema.safeParse(json);
  if (parsed.success) return parsed.data;
  return parsed.error.issues
    .map((issue) => [...issue.path, issue.message].join(": "))
    .join("; ");
}
const SOURCE_LIST = new RegExp(
  `^(?:(?:${PLUGIN_MCP_SOURCES.join("|")})(?:,(?:${PLUGIN_MCP_SOURCES.join("|")}))*)?$`,
);
const SERVER_NAME = /^[A-Za-z0-9_-]{1,64}$/;

export const anbaseAnswerSpecs: AnswerSpecs = {
  registry: {
    kind: "choice",
    values: ANBASE_REGISTRIES,
    description: `Where @anbase/* installs from (default: ${ANBASE_DEFAULTS.registry}).`,
    default: ANBASE_DEFAULTS.registry,
  },
  agentInstructions: {
    kind: "choice",
    values: AGENT_INSTRUCTIONS,
    description: `Where anbase's agent instructions go: agents-md keeps a marked block in AGENTS.md current (installed @anbase/* packages, the project's API, its guidelines), claude-md writes only the CLAUDE.md section anbase wrote before AGENTS.md, none writes neither and removes anbase's block (default: ${ANBASE_DEFAULTS.agentInstructions}; ${RECORDED_BEFORE.agentInstructions.value} for a project recorded before anbase ${AGENT_ANSWERS_SINCE}).`,
    default: ANBASE_DEFAULTS.agentInstructions,
    recordedBefore: RECORDED_BEFORE.agentInstructions,
  },
  claudeImport: {
    kind: "boolean",
    description: `With agents-md, put an @AGENTS.md import at the top of CLAUDE.md, so Claude Code reads AGENTS.md even where a CLAUDE.md exists (default: ${ANBASE_DEFAULTS.claudeImport}).`,
    default: ANBASE_DEFAULTS.claudeImport,
  },
  guidelinesDir: {
    kind: "text",
    pattern: RELATIVE_DIR,
    format: "a directory relative to the project root, or empty",
    description: `Directory of the project's own guidelines (*.md) the AGENTS.md block includes; <dir>/<scope>/<name>.md replaces that package's entry, an empty one drops it. Empty: none (default: ${ANBASE_DEFAULTS.guidelinesDir}).`,
    default: ANBASE_DEFAULTS.guidelinesDir,
  },
  guidelineScopes: {
    kind: "text",
    pattern: SCOPE_LIST,
    format: "comma-separated npm scopes such as @anbase,@acme",
    description: `Package scopes whose installed packages the AGENTS.md block lists, each with the docs its installed version ships; a value other than the default is also given to the anbase MCP server as ANBASE_MCP_DOCS_SCOPES, so both list the same packages (default: ${ANBASE_DEFAULTS.guidelineScopes}).`,
    default: ANBASE_DEFAULTS.guidelineScopes,
  },
  docsByScope: {
    kind: "text",
    pattern: JSON_OBJECT_OR_EMPTY,
    format:
      'a one-line JSON object keyed by scope, such as {"@acme":{"layout":{"dir":"docs","index":"llms.txt"}}}, or empty',
    check: (value) => {
      const parsed = parsedDocsByScope(value);
      return typeof parsed === "string" ? parsed : undefined;
    },
    description:
      "Where one of guidelineScopes keeps its docs inside each package (layout) and the docs server that searches them (server), the shape ANBASE_MCP_DOCS_BY_SCOPE takes; a value is also given to the anbase MCP server as that variable. Each key must be one of guidelineScopes (default: empty, every scope at dist/docs/llms.txt).",
    default: ANBASE_DEFAULTS.docsByScope,
  },
  claudePlugin: {
    kind: "boolean",
    description: `Enable the anbase-kit Claude Code plugin (skills and the anbase MCP server) for everyone who opens the project, in .claude/settings.json (default: ${ANBASE_DEFAULTS.claudePlugin}; ${RECORDED_BEFORE.claudePlugin.value} for a project recorded before anbase ${AGENT_ANSWERS_SINCE}).`,
    default: ANBASE_DEFAULTS.claudePlugin,
    recordedBefore: RECORDED_BEFORE.claudePlugin,
  },
  pluginMarketplaceSource: {
    kind: "choice",
    values: MARKETPLACE_SOURCES,
    description: `How Claude Code fetches the marketplace that lists the plugin: github (pluginMarketplace is OWNER/REPO), git (any git URL) or directory (a local path) (default: ${ANBASE_DEFAULTS.pluginMarketplaceSource}).`,
    default: ANBASE_DEFAULTS.pluginMarketplaceSource,
  },
  pluginMarketplace: {
    kind: "text",
    pattern: MARKETPLACE_LOCATION,
    format:
      "OWNER/REPO, a git URL or a directory path, as pluginMarketplaceSource says",
    description: `Where the marketplace is: a GitHub OWNER/REPO with github, a git URL with git, a path with directory (default: ${ANBASE_DEFAULTS.pluginMarketplace}).`,
    default: ANBASE_DEFAULTS.pluginMarketplace,
  },
  pluginMarketplaceName: {
    kind: "text",
    pattern: PLUGIN_NAME,
    format: "letters, digits, ., _ and -, at most 64, no @",
    description: `The name the marketplace's own marketplace.json declares; the plugin is enabled as <pluginName>@<pluginMarketplaceName>, and a name that does not match enables nothing (default: ${ANBASE_DEFAULTS.pluginMarketplaceName}).`,
    default: ANBASE_DEFAULTS.pluginMarketplaceName,
  },
  pluginName: {
    kind: "text",
    pattern: PLUGIN_NAME,
    format: "letters, digits, ., _ and -, at most 64, no @",
    description: `The plugin enabled from that marketplace (default: ${ANBASE_DEFAULTS.pluginName}).`,
    default: ANBASE_DEFAULTS.pluginName,
  },
  pluginMcpSources: {
    kind: "text",
    pattern: SOURCE_LIST,
    format: `comma-separated ${PLUGIN_MCP_SOURCES.join(", ")}, or empty`,
    description: `ANBASE_MCP_SOURCES for the plugin's anbase MCP server, set in .claude/settings.json: project runs this project's own pinned @anbase/cli. Empty leaves the plugin's default (default: ${ANBASE_DEFAULTS.pluginMcpSources}).`,
    default: ANBASE_DEFAULTS.pluginMcpSources,
  },
  mcpConfig: {
    kind: "boolean",
    description: `Write the anbase MCP server into .mcp.json, run from this project's pinned @anbase/cli. The plugin already serves it to Claude Code, so it defaults to the opposite of claudePlugin (default: true when claudePlugin is false; ${RECORDED_BEFORE.mcpConfig.value} for a project recorded before anbase ${AGENT_ANSWERS_SINCE}).`,
    recordedBefore: RECORDED_BEFORE.mcpConfig,
  },
  mcpServerName: {
    kind: "text",
    pattern: SERVER_NAME,
    format: "letters, digits, _ and -, at most 64",
    description: `The server's name in .mcp.json (default: ${ANBASE_DEFAULTS.mcpServerName}).`,
    default: ANBASE_DEFAULTS.mcpServerName,
  },
};

/** The answers resolved: defaults filled, derived ones derived. */
export interface AnbasePlan {
  readonly registry: AnbaseRegistry;
  readonly agentInstructions: AgentInstructions;
  readonly claudeImport: boolean;
  readonly guidelinesDir: string;
  readonly guidelineScopes: readonly string[];
  readonly docsByScope: DocsByScope;
  readonly claudePlugin: boolean;
  readonly pluginMarketplaceSource: MarketplaceSource;
  readonly pluginMarketplace: string;
  readonly pluginMarketplaceName: string;
  readonly pluginName: string;
  readonly pluginMcpSources: string;
  readonly mcpConfig: boolean;
  readonly mcpServerName: string;
}

function listOf(value: string): string[] {
  return value.split(LIST_SEPARATOR).filter((item) => item !== "");
}

function docsByScopeOf(value: string, scopes: readonly string[]): DocsByScope {
  const parsed = parsedDocsByScope(value);
  if (typeof parsed === "string") {
    throw new Error(`${ANBASE_MODULE_ID}: docsByScope ${parsed}.`);
  }
  const unlisted = Object.keys(parsed).filter(
    (scope) => !scopes.includes(scope),
  );
  if (unlisted.length) {
    throw new Error(
      `${ANBASE_MODULE_ID}: docsByScope names ${unlisted.join(", ")}, which guidelineScopes (${scopes.join(", ")}) does not list; add the scope there or drop the entry.`,
    );
  }
  return parsed;
}

function marketplaceOf(source: MarketplaceSource, location: string): string {
  const { pattern, format } = MARKETPLACE_LOCATIONS[source];
  if (!pattern.test(location)) {
    throw new Error(
      `${ANBASE_MODULE_ID}: pluginMarketplace with pluginMarketplaceSource ${source} takes ${format}, not ${JSON.stringify(location)}.`,
    );
  }
  return location;
}

/** The marketplace's `source` object as extraKnownMarketplaces takes it. */
export function marketplaceSourceOf(
  plan: Pick<AnbasePlan, "pluginMarketplaceSource" | "pluginMarketplace">,
): Record<string, string> {
  const source = plan.pluginMarketplaceSource;
  return {
    source,
    [MARKETPLACE_LOCATIONS[source].field]: plan.pluginMarketplace,
  };
}

/** The answers resolved; throws when they disagree with each other (a location of the wrong kind, a docsByScope key outside guidelineScopes). */
export function resolveAnbase(answers: AnbaseAnswers): AnbasePlan {
  const claudePlugin = answers.claudePlugin ?? ANBASE_DEFAULTS.claudePlugin;
  const guidelineScopes = listOf(
    answers.guidelineScopes ?? ANBASE_DEFAULTS.guidelineScopes,
  );
  const pluginMarketplaceSource =
    answers.pluginMarketplaceSource ?? ANBASE_DEFAULTS.pluginMarketplaceSource;
  return {
    registry: answers.registry ?? ANBASE_DEFAULTS.registry,
    agentInstructions:
      answers.agentInstructions ?? ANBASE_DEFAULTS.agentInstructions,
    claudeImport: answers.claudeImport ?? ANBASE_DEFAULTS.claudeImport,
    guidelinesDir: answers.guidelinesDir ?? ANBASE_DEFAULTS.guidelinesDir,
    guidelineScopes,
    docsByScope: docsByScopeOf(
      answers.docsByScope ?? ANBASE_DEFAULTS.docsByScope,
      guidelineScopes,
    ),
    claudePlugin,
    pluginMarketplaceSource,
    pluginMarketplace: marketplaceOf(
      pluginMarketplaceSource,
      answers.pluginMarketplace ?? ANBASE_DEFAULTS.pluginMarketplace,
    ),
    pluginMarketplaceName:
      answers.pluginMarketplaceName ?? ANBASE_DEFAULTS.pluginMarketplaceName,
    pluginName: answers.pluginName ?? ANBASE_DEFAULTS.pluginName,
    pluginMcpSources:
      answers.pluginMcpSources ?? ANBASE_DEFAULTS.pluginMcpSources,
    mcpConfig: answers.mcpConfig ?? !claudePlugin,
    mcpServerName: answers.mcpServerName ?? ANBASE_DEFAULTS.mcpServerName,
  };
}

/**
 * The answers as the recorded module version rendered them: one added since
 * takes its `recordedBefore` value, so a project recorded before the agent
 * answers keeps exactly the files it had.
 */
export function renderedAnswers(
  manifest: DeepReadonly<Manifest>,
  answers: DeepReadonly<Answers>,
): AnbaseAnswers {
  const fills = recordedBeforeFills(
    [{ id: ANBASE_MODULE_ID, answerSpecs: anbaseAnswerSpecs }],
    manifest,
    { [ANBASE_MODULE_ID]: answers },
  );
  const filled: AnbaseAnswers = { ...answers };
  for (const fill of fills) filled[fill.key] = fill.value;
  return filled;
}

/** The answers the manifest records for this module, as rendered (undefined before it is applied). */
export function recordedPlan(
  ctx: Pick<Ctx, "manifest">,
): AnbasePlan | undefined {
  const recorded = ctx.manifest.modules[ANBASE_MODULE_ID]?.answers;
  if (recorded === undefined) return undefined;
  return resolveAnbase(renderedAnswers(ctx.manifest, recorded));
}
