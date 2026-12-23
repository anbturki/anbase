/** Every tool `anbase mcp` serves. A preview tool is read-only; its apply tool shares its arguments. */
export const MCP_TOOL = {
  listModules: "list_modules",
  answerSchema: "get_answer_schema",
  doctor: "doctor",
  planInit: "plan_init",
  init: "init_project",
  planAdd: "plan_add",
  add: "add_module",
  planRemove: "plan_remove",
  remove: "remove_module",
  planUpgrade: "plan_upgrade",
  upgrade: "upgrade_project",
  planComponents: "plan_add_components",
  addComponents: "add_components",
  planEject: "plan_eject",
  eject: "eject_package",
  planUpstream: "plan_upstream",
  upstream: "upstream_package",
  planReattach: "plan_reattach",
  reattach: "reattach_package",
  planGenerateResource: "plan_generate_resource",
  generateResource: "generate_resource",
} as const;
export type McpToolName = (typeof MCP_TOOL)[keyof typeof MCP_TOOL];
export const MCP_TOOL_NAMES: readonly McpToolName[] = Object.values(MCP_TOOL);
