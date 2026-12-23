import { TOOL_EFFECTS } from "@anbase/mcp";
import type { Module } from "@anbase/scaffold";
import { z } from "zod";
import { VALUE_FLAG } from "../commands/flags";
import type { AnyOperation } from "./operations";
import { ALWAYS } from "./operations/shared";
import { DIRECTORY_KIND, OPERATION_ORIGIN } from "./operations/types";

/** The field a module declares to add its own tools to `anbase mcp`. */
export const MCP_OPERATIONS_FIELD = "mcpOperations";

const DIRECTORY_KINDS = Object.values(DIRECTORY_KIND);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A switch name as `read.flags` and `write.flags` hold them (`yes`, not `--yes`); never `cwd`, which only the server sets. */
const FLAG_NAME = /^[a-z][a-z0-9-]*$/;

function isFlagName(item: unknown): boolean {
  return (
    typeof item === "string" && FLAG_NAME.test(item) && item !== VALUE_FLAG.cwd
  );
}

function isFlagNames(value: unknown): boolean {
  return Array.isArray(value) && value.every(isFlagName);
}

function isToolText(value: Record<string, unknown>): boolean {
  return (
    typeof value.name === "string" &&
    typeof value.title === "string" &&
    typeof value.description === "string"
  );
}

function isReadTool(value: unknown): boolean {
  return isRecord(value) && isToolText(value) && isFlagNames(value.flags);
}

function isBehaviour(value: unknown): boolean {
  return (
    isRecord(value) && TOOL_EFFECTS.some((effect) => effect === value.effect)
  );
}

function isWriteTool(value: unknown): boolean {
  if (value === undefined) return true;
  return (
    isRecord(value) &&
    isToolText(value) &&
    isFlagNames(value.flags) &&
    typeof value.needsConfirmation === "function" &&
    isBehaviour(value.behaviour)
  );
}

/** A preview and its apply tool are two tools, so they need two names. */
function hasDistinctNames(value: Record<string, unknown>): boolean {
  const { read, write } = value;
  if (!isRecord(read) || !isRecord(write)) return true;
  return read.name !== write.name;
}

/**
 * The shape `operation()` returns, checked since a module is any package's
 * code. The input must be a schema of the server's own zod: a module that
 * brings another copy is refused rather than mixed into one schema.
 */
export function isOperation(value: unknown): value is AnyOperation {
  if (!isRecord(value)) return false;
  const callable = ["argv", "projectPaths", "rootPaths", "preview"].every(
    (key) => typeof value[key] === "function",
  );
  const directory = DIRECTORY_KINDS.some((kind) => kind === value.directory);
  return (
    hasDistinctNames(value) &&
    value.input instanceof z.ZodObject &&
    callable &&
    directory &&
    isReadTool(value.read) &&
    isWriteTool(value.write)
  );
}

/** What the server reports about module operations it leaves out. */
export interface ModuleOperationReport {
  invalid(moduleId: string): void;
  duplicate(moduleId: string, tool: string): void;
}

function toolNames(operation: AnyOperation): string[] {
  const names = [operation.read.name];
  if (operation.write !== undefined) names.push(operation.write.name);
  return names;
}

/** A module's operation under the server's rules: its apply tool always needs a confirmation under the default policy. */
function asModuleOperation(operation: AnyOperation): AnyOperation {
  const write = operation.write && {
    ...operation.write,
    needsConfirmation: ALWAYS,
  };
  return { ...operation, write, origin: OPERATION_ORIGIN.module };
}

/**
 * Operations the modules declare under `mcpOperations` (made with
 * `operation()` from `@anbase/cli/mcp`), in module order. An entry of any
 * other shape, or whose tool name is already taken (by `taken` or an
 * earlier module), is reported and left out.
 */
export function moduleOperations(
  modules: readonly Module[],
  taken: readonly string[],
  report: ModuleOperationReport,
): AnyOperation[] {
  const names = new Set(taken);
  const kept: AnyOperation[] = [];
  for (const module of modules) {
    const declared: unknown = Reflect.get(module, MCP_OPERATIONS_FIELD);
    if (declared === undefined) continue;
    const entries = Array.isArray(declared) ? declared : [declared];
    if (!entries.every(isOperation)) report.invalid(module.id);
    for (const entry of entries.filter(isOperation)) {
      const clash = toolNames(entry).find((name) => names.has(name));
      if (clash !== undefined) {
        report.duplicate(module.id, clash);
        continue;
      }
      for (const name of toolNames(entry)) names.add(name);
      kept.push(asModuleOperation(entry));
    }
  }
  return kept;
}
