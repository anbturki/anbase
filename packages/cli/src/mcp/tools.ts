import {
  type CallToolResult,
  registerStructuredTool,
  type StructuredPayload,
  structuredOk,
  TOOL_EFFECT,
  type ToolCallExtra,
  UNEXPECTED_FAILURE,
} from "@anbase/mcp";
import type { McpServer } from "@anbase/mcp/server";
import { z } from "zod";
import { VALUE_FLAG } from "../commands/flags";
import { ENVELOPE_VERSION } from "../contract/envelope";
import { CLI_BIN, flagSpelling } from "../contract/spelling";
import {
  applyRefusal,
  type Directory,
  directoryOf,
  isRefusal,
  previewFlags,
} from "./call-guards";
import { invalidConfig, MCP_ENV, type McpSettings } from "./config";
import {
  CONFIRM_POLICY,
  type ConfirmationBinding,
  type ConfirmationGate,
} from "./confirm";
import { CALL_STOP, type CallStop, withDeadline } from "./deadline";
import {
  callCancelled,
  callTimedOut,
  confirmationInvalid,
  confirmationRequired,
  type McpRefusal,
} from "./errors";
import type { EnvelopeDocument, Lock } from "./execute";
import type { AnyOperation } from "./operations";
import { commandLine, tokensOf, valueFlag } from "./operations/argv";
import {
  type CommandLine,
  DIRECTORY_KIND,
  type WriteTool,
} from "./operations/types";

type Args = Readonly<Record<string, unknown>>;

export interface ToolContext {
  settings: McpSettings;
  gate: ConfirmationGate;
  /** Runs `anbase <argv> --json` and returns its envelope; commands it starts die when `signal` aborts. */
  run: (
    argv: readonly string[],
    signal: AbortSignal,
  ) => Promise<EnvelopeDocument>;
  /** Holds each tool call from its roots check to its last command, so no other call runs in between. */
  lock: Lock;
  onUnexpected: (error: unknown, tool: string) => void;
  /** Called after each call on a project, with the directory it ran in, once its commands have loaded that project's modules. */
  afterProjectCall?: (cwd: string) => Promise<void>;
  /** Server-side notes (a module tool left out); stderr by default. */
  warn: (message: string) => void;
}

/** The envelope `anbase --json` prints, plus `cli`: the command line that does the same from a terminal. */
const RESULT_SCHEMA = z
  .object({
    v: z.number(),
    ok: z.boolean(),
    command: z.string().optional(),
    data: z.record(z.string(), z.unknown()).optional(),
    error: z.record(z.string(), z.unknown()).optional(),
    cli: z.string().optional(),
  })
  .passthrough();

/** A failure the server itself raises, in the envelope shape every result of these tools has. */
function refusal(error: McpRefusal, data?: StructuredPayload): CallToolResult {
  const payload = { v: ENVELOPE_VERSION, ok: false, error, data };
  return { ...structuredOk(payload), isError: true };
}

function present(
  document: EnvelopeDocument,
  argv: readonly string[],
): CallToolResult {
  const payload = { ...document, cli: commandLine(CLI_BIN, argv) };
  return { ...structuredOk(payload), isError: !document.ok };
}

function tokens(
  line: CommandLine,
  flags: readonly string[],
  directory: Directory,
): string[] {
  return tokensOf(line, [
    ...flags.map(flagSpelling),
    ...valueFlag(VALUE_FLAG.cwd, directory.cwd),
  ]);
}

function withoutProof(args: Args, gate: ConfirmationGate): Args {
  const proofArgs = Object.keys(gate.proofShape);
  return Object.fromEntries(
    Object.entries(args).filter(([key]) => !proofArgs.includes(key)),
  );
}

function needsConfirmation(
  settings: McpSettings,
  write: WriteTool,
  args: Args,
): boolean {
  switch (settings.confirmPolicy) {
    case CONFIRM_POLICY.always:
      return true;
    case CONFIRM_POLICY.never:
      return false;
    case CONFIRM_POLICY.default:
      return write.needsConfirmation(args);
  }
}

interface Plan {
  document: EnvelopeDocument;
  argv: readonly string[];
}

/** The operation's own preview when it has one (it runs no project code), else its preview command. */
async function planOf(
  context: ToolContext,
  operation: AnyOperation,
  args: Args,
  directory: Directory,
  signal: AbortSignal,
): Promise<Plan | McpRefusal> {
  const line = operation.argv(args);
  const flags = previewFlags(operation, line, directory, context.settings);
  if (isRefusal(flags)) return flags;
  const argv = tokens(line, flags, directory);
  const cwd = directory.cwd;
  const shown =
    cwd === undefined ? undefined : await operation.preview(args, cwd);
  if (shown !== undefined) return { document: shown, argv };
  return { document: await context.run(argv, signal), argv };
}

async function afterCall(
  context: ToolContext,
  operation: AnyOperation,
  directory: Directory,
): Promise<void> {
  const onProject = operation.directory === DIRECTORY_KIND.project;
  if (!onProject || directory.cwd === undefined) return;
  await context.afterProjectCall?.(directory.cwd);
}

async function runRead(
  context: ToolContext,
  operation: AnyOperation,
  args: Args,
  signal: AbortSignal,
): Promise<CallToolResult> {
  const directory = directoryOf(operation, args, context.settings);
  if (isRefusal(directory)) return refusal(directory);
  const plan = await planOf(context, operation, args, directory, signal);
  if (isRefusal(plan)) return refusal(plan);
  await afterCall(context, operation, directory);
  return present(plan.document, plan.argv);
}

async function runWrite(
  context: ToolContext,
  operation: AnyOperation,
  write: WriteTool,
  args: Args,
  signal: AbortSignal,
): Promise<CallToolResult> {
  const { gate } = context;
  const tool = write.name;
  const directory = directoryOf(operation, args, context.settings);
  if (isRefusal(directory)) return refusal(directory);
  const line = operation.argv(args);
  const refused = applyRefusal(operation, line, directory, context.settings);
  if (refused !== undefined) return refusal(refused);
  const applyArgv = tokens(line, write.flags, directory);
  const apply = async () => {
    if (signal.aborted) return notStarted(context.settings);
    const result = present(await context.run(applyArgv, signal), applyArgv);
    await afterCall(context, operation, directory);
    return result;
  };
  if (!needsConfirmation(context.settings, write, args)) return await apply();

  const plan = await planOf(context, operation, args, directory, signal);
  if (isRefusal(plan)) return refusal(plan);
  if (!plan.document.ok) return present(plan.document, plan.argv);

  const shown = withoutProof(args, gate);
  const binding: ConfirmationBinding = {
    tool,
    args: shown,
    projectDir: directory.cwd ?? "",
    plan: { preview: plan.document.data, apply: applyArgv },
  };
  const next = [
    {
      tool,
      arguments: { ...shown, ...gate.challenge(binding) },
      when: "after reviewing data, to apply exactly this plan",
    },
  ];
  if (!gate.presented(args)) {
    return refusal({ ...confirmationRequired(tool), next }, plan.document.data);
  }
  const verdict = gate.verify(args, binding);
  if (verdict !== undefined) {
    return refusal(
      { ...confirmationInvalid(verdict), next },
      plan.document.data,
    );
  }
  return await apply();
}

function stoppedRefusal(stop: CallStop, settings: McpSettings): McpRefusal {
  switch (stop) {
    case CALL_STOP.cancelled:
      return callCancelled();
    case CALL_STOP.timedOut:
      return callTimedOut(settings.maxCallSeconds);
  }
}

/** What a stopped call's own work returns instead of running: the caller already has the deadline's answer, so this one is never read. */
function notStarted(settings: McpSettings): CallToolResult {
  return refusal(callTimedOut(settings.maxCallSeconds));
}

/**
 * Runs one call under the lock and its deadline; the answer comes at the
 * deadline even if the call is still stopping. A call whose deadline passed
 * while it waited for the lock never starts.
 */
async function guarded(
  context: ToolContext,
  extra: ToolCallExtra,
  work: (signal: AbortSignal) => Promise<CallToolResult>,
): Promise<CallToolResult> {
  const outcome = await withDeadline(
    extra.signal,
    context.settings.maxCallSeconds,
    (signal) =>
      context.lock(async () => {
        if (signal.aborted) return notStarted(context.settings);
        return await work(signal);
      }),
  );
  if (outcome.done) return outcome.value;
  return refusal(stoppedRefusal(outcome.stop, context.settings));
}

/** Tool names the operations serve, in order: each preview, then its apply tool. */
export function toolNamesOf(operations: readonly AnyOperation[]): string[] {
  return operations.flatMap((operation) => {
    const names = [operation.read.name];
    if (operation.write !== undefined) names.push(operation.write.name);
    return names;
  });
}

/** `ANBASE_MCP_TOOLS` names only served tools; with module tools on, names the modules may serve later are let through. */
export function checkToolFilter(
  context: Pick<ToolContext, "settings" | "warn">,
  operations: readonly AnyOperation[],
): void {
  const { settings } = context;
  const known = toolNamesOf(operations);
  const unknown = (settings.tools ?? []).filter(
    (name) => !known.includes(name),
  );
  if (!unknown.length) return;
  const message = `${MCP_ENV.tools} names ${unknown.join(", ")}, which this server does not serve. Valid: ${known.join(", ")}.`;
  if (settings.moduleTools) {
    context.warn(`${message} Module tools may still add them.`);
    return;
  }
  throw invalidConfig(message);
}

function exposed(settings: McpSettings, name: string): boolean {
  return settings.tools === undefined || settings.tools.includes(name);
}

/**
 * Registers each operation's preview tool, and its apply tool (with the
 * gate's proof arguments) unless the server is read-only.
 */
export function registerProjectTools(
  server: McpServer,
  context: ToolContext,
  operations: readonly AnyOperation[],
): void {
  const options = {
    onUnexpected: context.onUnexpected,
    unexpected: () => refusal(UNEXPECTED_FAILURE),
  };
  for (const operation of operations) {
    const { read, write } = operation;
    if (exposed(context.settings, read.name)) {
      registerStructuredTool(
        server,
        {
          ...read,
          input: operation.input,
          output: RESULT_SCHEMA,
          behaviour: { effect: TOOL_EFFECT.read, openWorld: read.openWorld },
        },
        (args, extra) =>
          guarded(context, extra, (signal) =>
            runRead(context, operation, args, signal),
          ),
        options,
      );
    }
    const writable = write !== undefined && !context.settings.readOnly;
    if (writable && exposed(context.settings, write.name)) {
      registerStructuredTool(
        server,
        {
          ...write,
          input: operation.input.extend(context.gate.proofShape),
          output: RESULT_SCHEMA,
        },
        (args, extra) =>
          guarded(context, extra, (signal) =>
            runWrite(context, operation, write, args, signal),
          ),
        options,
      );
    }
  }
}
