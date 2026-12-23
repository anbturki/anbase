import { Writable } from "node:stream";
import {
  createMcpServer,
  MCP_TRANSPORT,
  type McpServer,
  serve,
} from "@anbase/mcp/server";
import { configurePrompts, PROMPT_MODE } from "@anbase/scaffold";
import { CLI_VERSION } from "../cli-version";
import { writeAll } from "../contract/reporters/json";
import { CLI_BIN } from "../contract/spelling";
import { listModules } from "../discovery";
import { stderrLogger } from "../results/command-io";
import {
  checkedResourceOptions,
  MCP_ENV,
  type McpFlags,
  type McpSettings,
  mcpSettingsOf,
  RESOURCE_OPTION_SOURCE,
} from "./config";
import { CONFIRM_POLICY, createConfirmationGate } from "./confirm";
import type { ProjectResourceOptions } from "./docs-options";
import { MCP_ERROR_CODE } from "./errors";
import { createLock, runCliJson } from "./execute";
import { MCP_OPERATIONS_FIELD, moduleOperations } from "./module-operations";
import { type AnyOperation, OPERATIONS } from "./operations";
import { registerProjectResources } from "./resources";
import { insideRoots, realPathOf } from "./roots";
import { MCP_TOOL } from "./tool-names";
import {
  checkToolFilter,
  registerProjectTools,
  type ToolContext,
  toolNamesOf,
} from "./tools";

const LOCAL_PRINCIPAL = "local";
const STDOUT_FD = 1;

export const SERVER_INSTRUCTIONS = [
  `${CLI_BIN} creates and evolves Bun monorepo projects from composable modules. Cheapest first: ${MCP_TOOL.listModules} (name moduleIds and fields), ${MCP_TOOL.answerSchema} for one module's options, and ${MCP_TOOL.doctor}; resources hold the project's manifest, applied modules and installed package docs.`,
  "Every change has a plan_* tool that writes nothing; its apply tool takes the same arguments. Preview, then apply.",
  `Destructive tools and force need confirm: call once without it (${MCP_ERROR_CODE.CONFIRMATION_REQUIRED}), review data, then call the tool in error.next, whose single-use token is bound to those arguments and that plan.`,
  `Results are the \`${CLI_BIN} --json\` envelope plus cli, the equivalent command. A failure has error.code, error.hint and error.next; a next command \`${CLI_BIN} <command>\` maps to the tool for that command.`,
].join(" ");

function reportUnexpected(error: unknown, tool: string): void {
  const reason = error instanceof Error ? error.message : String(error);
  stderrLogger().error(`${tool} failed unexpectedly: ${reason}`);
}

function warnOnStderr(message: string): void {
  stderrLogger().warn(message);
}

/** Errors outside any call (an unreadable frame, a refused 2025-era opening) would otherwise go unreported. */
function reportTransportError(error: Error): void {
  stderrLogger().warn(`MCP transport: ${error.message}`);
}

export interface ProjectServerOptions {
  /** The operations served as tools. Default: `OPERATIONS`. */
  operations?: readonly AnyOperation[];
  /** Replaces parts of the tool context (the command runner, the gate, the lock). */
  context?: Partial<ToolContext>;
  /** Replaces resource settings over the server's own (`ANBASE_MCP_DOCS_*`, else `MCP_DEFAULTS`); an `undefined` field keeps the setting. */
  resources?: Partial<ProjectResourceOptions>;
}

/**
 * The default project's module tools, registered once after the first call
 * on a project: that call has already loaded the project's modules, so
 * reading their `mcpOperations` runs no code the agent did not ask for.
 * The SDK tells the client the tool list changed.
 */
function moduleToolsLoader(
  server: McpServer,
  context: ToolContext,
  builtIns: readonly AnyOperation[],
): (cwd: string) => Promise<void> {
  const projectDir = realPathOf(context.settings.projectDir);
  let loading: Promise<void> | undefined;
  const load = async () => {
    const modules = await listModules(context.settings.projectDir);
    const operations = moduleOperations(modules, toolNamesOf(builtIns), {
      invalid: (id) =>
        context.warn(
          `${id}: ${MCP_OPERATIONS_FIELD} holds entries not made with this server's operation(); they are not served.`,
        ),
      duplicate: (id, tool) =>
        context.warn(
          `${id}: ${tool} is already served; that operation is not.`,
        ),
    });
    registerProjectTools(server, context, operations);
  };
  return (cwd) => {
    if (cwd !== projectDir) return Promise.resolve();
    loading ??= load().catch((error: unknown) => {
      loading = undefined;
      const reason = error instanceof Error ? error.message : String(error);
      context.warn(
        `Module tools were not loaded (the next call tries again): ${reason}`,
      );
    });
    return loading;
  };
}

/** The one place resource options are resolved: each override over the server's setting, then checked. */
function resourceOptionsOf(
  settings: McpSettings,
  overrides: Partial<ProjectResourceOptions> = {},
): ProjectResourceOptions {
  const merged: ProjectResourceOptions = {
    docsScopes: overrides.docsScopes ?? settings.docsScopes,
    docsServer: overrides.docsServer ?? settings.docsServer,
    docsByScope: overrides.docsByScope ?? settings.docsByScope,
    workspaceManager: overrides.workspaceManager ?? settings.workspaceManager,
  };
  return checkedResourceOptions(merged, RESOURCE_OPTION_SOURCE.code);
}

/** The project server: one preview and one apply tool per operation, each running the CLI command in this process. */
export function createProjectServer(
  settings: McpSettings,
  options: ProjectServerOptions = {},
): McpServer {
  const server = createMcpServer({
    name: CLI_BIN,
    version: CLI_VERSION,
    instructions: SERVER_INSTRUCTIONS,
  });
  const context: ToolContext = {
    settings,
    gate: createConfirmationGate({
      kind: settings.confirmKind,
      ttlSeconds: settings.confirmTtlSeconds,
    }),
    run: runCliJson,
    lock: createLock(),
    onUnexpected: reportUnexpected,
    warn: warnOnStderr,
    ...options.context,
  };
  const operations = options.operations ?? OPERATIONS;
  checkToolFilter(context, operations);
  if (settings.moduleTools) {
    context.afterProjectCall ??= moduleToolsLoader(server, context, operations);
  }
  registerProjectTools(server, context, operations);
  registerProjectResources(server, {
    projectDir: settings.projectDir,
    options: resourceOptionsOf(settings, options.resources),
    onUnexpected: context.onUnexpected,
  });
  return server;
}

/** Settings a person should know the server runs with. */
export function startupWarnings(settings: McpSettings): string[] {
  const warnings: string[] = [];
  if (settings.confirmPolicy === CONFIRM_POLICY.never) {
    warnings.push(
      `${MCP_ENV.confirmPolicy}=${CONFIRM_POLICY.never}: destructive tools apply without a preview. Use it only in an isolated sandbox.`,
    );
  }
  const outside = settings.roots.filter(
    (root) =>
      insideRoots(root, settings.projectDir, [settings.projectDir]) ===
      undefined,
  );
  if (outside.length) {
    warnings.push(
      `${MCP_ENV.roots} lets tools act outside the project, in ${outside.join(", ")}.`,
    );
  }
  return warnings;
}

/** fd 1 itself, whatever `process.stdout.write` points at while a command runs (or under `--json`). */
function protocolStdout(): Writable {
  return new Writable({
    write(chunk: Buffer, _encoding, done) {
      writeAll(STDOUT_FD, chunk.toString());
      done();
    },
  });
}

/**
 * Serves the project server over stdio until the client closes its input,
 * with settings from `flags` over the environment. Nothing prompts: stdin
 * carries the protocol. Starting imports nothing from the project.
 */
export async function serveProjectMcp(flags: McpFlags): Promise<void> {
  const settings = mcpSettingsOf(flags, process.env, process.cwd());
  for (const warning of startupWarnings(settings)) warnOnStderr(warning);
  configurePrompts(PROMPT_MODE.nonInteractive, { output: process.stderr });
  await serve(MCP_TRANSPORT.stdio, () => createProjectServer(settings), {
    principal: LOCAL_PRINCIPAL,
    stdout: protocolStdout(),
    legacy: settings.legacy,
    onError: reportTransportError,
  });
}
