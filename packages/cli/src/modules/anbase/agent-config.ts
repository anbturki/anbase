import {
  type Ctx,
  KEY_FORMAT,
  KeyEditError,
  type KeyPath,
  removeKey,
  selectKeyEditor,
  setKey,
} from "@anbase/scaffold";
import { CLI_COMMAND } from "../../contract/commands";
import { CLI_BIN } from "../../contract/spelling";
import { MCP_DEFAULTS, MCP_ENV } from "../../mcp/config";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { type AnbasePlan, marketplaceSourceOf } from "./answers";

/** Claude Code's project-scope MCP config (code.claude.com/docs/en/mcp, "Project scope"). */
export const MCP_CONFIG_FILE = ".mcp.json";
/** Claude Code's shared project settings (code.claude.com/docs/en/settings). */
export const CLAUDE_SETTINGS_FILE = ".claude/settings.json";

/** The variable the plugin's MCP launcher reads its sources from. */
export const PLUGIN_MCP_SOURCES_ENV = "ANBASE_MCP_SOURCES";

/**
 * The project's pinned CLI through `bun run`, which finds its bin in this or a
 * parent node_modules and fails ("Script not found") rather than fetching a
 * package of that name from a registry, as `bunx` would. `--silent` keeps the
 * protocol stream free of bun's command echo.
 */
const MCP_COMMAND = {
  command: "bun",
  args: ["run", "--silent", CLI_BIN, CLI_COMMAND.mcp],
} as const;

const DOCS_SCOPE_SEPARATOR = ",";

const JSON_EDITOR = selectKeyEditor(KEY_FORMAT.json);
const EMPTY_OBJECT = "{}";

/** One key anbase writes into a JSON file, with its value. */
interface ManagedKey {
  readonly file: string;
  readonly path: KeyPath;
  readonly value: unknown;
}

function pluginId(plan: AnbasePlan): string {
  return `${plan.pluginName}@${plan.pluginMarketplaceName}`;
}

/** The MCP server variables that carry docs answers other than the defaults, so the server lists what AGENTS.md lists. */
export function mcpDocsEnv(plan: AnbasePlan): Record<string, string> {
  const env: Record<string, string> = {};
  const scopes = plan.guidelineScopes.join(DOCS_SCOPE_SEPARATOR);
  if (scopes !== MCP_DEFAULTS.docsScopes.join(DOCS_SCOPE_SEPARATOR)) {
    env[MCP_ENV.docsScopes] = scopes;
  }
  if (Object.keys(plan.docsByScope).length) {
    env[MCP_ENV.docsByScope] = JSON.stringify(plan.docsByScope);
  }
  return env;
}

function mcpServerEntry(plan: AnbasePlan): Record<string, unknown> {
  const env = mcpDocsEnv(plan);
  if (!Object.keys(env).length) return { ...MCP_COMMAND };
  return { ...MCP_COMMAND, env };
}

/** Every key the answers have anbase write, file by file. */
export function managedKeys(plan: AnbasePlan): ManagedKey[] {
  const keys: ManagedKey[] = [];
  if (plan.mcpConfig) {
    keys.push({
      file: MCP_CONFIG_FILE,
      path: ["mcpServers", plan.mcpServerName],
      value: mcpServerEntry(plan),
    });
  }
  if (!plan.claudePlugin) return keys;
  keys.push(
    {
      file: CLAUDE_SETTINGS_FILE,
      path: ["extraKnownMarketplaces", plan.pluginMarketplaceName],
      value: { source: marketplaceSourceOf(plan) },
    },
    {
      file: CLAUDE_SETTINGS_FILE,
      path: ["enabledPlugins", pluginId(plan)],
      value: true,
    },
  );
  for (const [name, value] of Object.entries(mcpDocsEnv(plan))) {
    keys.push({ file: CLAUDE_SETTINGS_FILE, path: ["env", name], value });
  }
  if (plan.pluginMcpSources !== "") {
    keys.push({
      file: CLAUDE_SETTINGS_FILE,
      path: ["env", PLUGIN_MCP_SOURCES_ENV],
      value: plan.pluginMcpSources,
    });
  }
  return keys;
}

function samePath(a: KeyPath, b: KeyPath): boolean {
  return a.length === b.length && a.every((segment, i) => segment === b[i]);
}

function filesOf(keys: readonly ManagedKey[]): string[] {
  return [...new Set(keys.map((key) => key.file))];
}

/** Drops objects anbase's removals left empty, deepest first, so no `"env": {}` stays behind. */
function withoutEmptyParents(text: string, path: KeyPath): string {
  let next = text;
  for (let depth = path.length - 1; depth > 0; depth -= 1) {
    next = removeKey(JSON_EDITOR, next, path.slice(0, depth), {
      expected: {},
    });
  }
  return next;
}

function edited(
  text: string,
  file: string,
  previous: readonly ManagedKey[],
  next: readonly ManagedKey[],
): string {
  let result = text;
  for (const key of previous) {
    if (key.file !== file) continue;
    if (
      next.some((kept) => kept.file === file && samePath(kept.path, key.path))
    ) {
      continue;
    }
    result = removeKey(JSON_EDITOR, result, key.path, { expected: key.value });
    result = withoutEmptyParents(result, key.path);
  }
  for (const key of next) {
    if (key.file === file)
      result = setKey(JSON_EDITOR, result, key.path, key.value);
  }
  return result;
}

async function syncFile(
  ctx: Ctx,
  file: string,
  previous: readonly ManagedKey[],
  next: readonly ManagedKey[],
): Promise<void> {
  const exists = await ctx.exists(file);
  const current = exists ? await ctx.read(file) : `${EMPTY_OBJECT}\n`;
  let result: string;
  try {
    result = edited(current, file, previous, next);
  } catch (err) {
    if (!(err instanceof KeyEditError)) throw err;
    warn(
      ctx,
      MODULE_WARNING_CODE.CONFIG_LEFT_ALONE,
      `${file} could not be edited as plain JSON (${err.message}), so anbase left it alone; set ${next
        .filter((key) => key.file === file)
        .map((key) => key.path.join("."))
        .join(", ")} there by hand.`,
    );
    return;
  }
  if (result.trim() === EMPTY_OBJECT) {
    if (exists) await ctx.deleteFile(file);
    return;
  }
  if (result !== current || !exists) {
    await ctx.write(file, result, { overwrite: true });
  }
}

/**
 * Writes the keys `next` asks for into .mcp.json and .claude/settings.json,
 * and removes the ones only `previous` asked for while they still hold
 * anbase's value. The project's own keys stay; a file left holding nothing
 * is deleted.
 */
export async function syncAgentConfig(
  ctx: Ctx,
  next: AnbasePlan | undefined,
  previous: AnbasePlan | undefined,
): Promise<void> {
  const nextKeys = next ? managedKeys(next) : [];
  const previousKeys = previous ? managedKeys(previous) : [];
  for (const file of filesOf([...previousKeys, ...nextKeys])) {
    await syncFile(ctx, file, previousKeys, nextKeys);
  }
}
