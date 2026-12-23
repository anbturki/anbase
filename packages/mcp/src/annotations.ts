import type { ToolAnnotations } from "@modelcontextprotocol/server";

/**
 * What a tool does to the world it runs in. `write` only adds or updates;
 * `destructive` may overwrite or delete what was there.
 */
export const TOOL_EFFECTS = ["read", "write", "destructive"] as const;
export type ToolEffect = (typeof TOOL_EFFECTS)[number];
export const TOOL_EFFECT = {
  read: "read",
  write: "write",
  destructive: "destructive",
} as const satisfies Record<ToolEffect, ToolEffect>;

export interface ToolBehaviour {
  effect: ToolEffect;
  /** Calling it twice with the same arguments changes nothing more. Default: `true` for `read`, else `false`. */
  idempotent?: boolean;
  /** It reaches beyond the local machine (a registry, a git remote, an API). Default: `false`. */
  openWorld?: boolean;
}

/**
 * Every hint set explicitly: the spec defaults `destructiveHint` and
 * `openWorldHint` to true when left out, so a client would treat a
 * read-only tool as destructive.
 */
export function toolAnnotations(behaviour: ToolBehaviour): ToolAnnotations {
  const readOnly = behaviour.effect === TOOL_EFFECT.read;
  return {
    readOnlyHint: readOnly,
    destructiveHint: behaviour.effect === TOOL_EFFECT.destructive,
    idempotentHint: behaviour.idempotent ?? readOnly,
    openWorldHint: behaviour.openWorld ?? false,
  };
}
