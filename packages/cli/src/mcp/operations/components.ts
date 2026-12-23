import { TOOL_EFFECT } from "@anbase/mcp";
import { z } from "zod";
import { BOOLEAN_FLAG } from "../../argv";
import { VALUE_FLAG } from "../../commands/flags";
import { CLI_COMMAND, COMPONENT_ACTION } from "../../contract/commands";
import { CLI_BIN } from "../../contract/spelling";
import { REGISTRY_ITEM_IDS } from "../../registry/types";
import { MCP_TOOL } from "../tool-names";
import { offSwitch, repeatedFlag, switchFlag, valueFlag } from "./argv";
import { projectDir, relativePath, texts } from "./schemas";
import { DRY_RUN } from "./shared";
import { DIRECTORY_KIND, operation } from "./types";

const MAX_COMPONENTS = REGISTRY_ITEM_IDS.length;

export const addComponents = operation({
  input: z.object({
    components: z
      .array(z.enum(REGISTRY_ITEM_IDS))
      .min(1)
      .max(MAX_COMPONENTS)
      .describe(
        "Registry components to copy into the project; it owns the copies.",
      ),
    force: z
      .boolean()
      .optional()
      .describe("Overwrite component files that already exist."),
    targetDir: relativePath
      .optional()
      .describe("Write root inside the project (default apps/client)."),
    manifest: z
      .boolean()
      .optional()
      .describe(
        "false skips the .anbase/manifest.json requirement, for a project anbase did not create.",
      ),
    format: z
      .boolean()
      .optional()
      .describe(
        "false leaves the copies as the registry wrote them (no biome pass).",
      ),
    install: z
      .boolean()
      .optional()
      .describe("false copies the files and installs nothing."),
    dependencies: texts
      .optional()
      .describe(
        "<name>@<range> to install in place of the registry's own range for that package.",
      ),
    projectDir,
  }),
  directory: DIRECTORY_KIND.project,
  argv: (args) => ({
    command: [CLI_COMMAND.component, COMPONENT_ACTION.add],
    flags: [
      ...switchFlag(BOOLEAN_FLAG.force, args.force),
      ...valueFlag(VALUE_FLAG.targetDir, args.targetDir),
      ...offSwitch(BOOLEAN_FLAG.noManifest, args.manifest),
      ...offSwitch(BOOLEAN_FLAG.skipFormat, args.format),
      ...offSwitch(BOOLEAN_FLAG.noInstall, args.install),
      ...repeatedFlag(VALUE_FLAG.dependency, args.dependencies),
    ],
    positionals: [...args.components],
  }),
  projectPaths: (args) => [args.targetDir],
  read: {
    name: MCP_TOOL.planComponents,
    title: "Preview adding UI components",
    description: `Lists the components, the prerequisites they bring, the ones already present and the packages it would install; writes nothing. Same as \`${CLI_BIN} component add --dry-run --json\`.`,
    flags: DRY_RUN,
  },
  write: {
    name: MCP_TOOL.addComponents,
    title: "Add UI components",
    description:
      "Copies registry components into the project and installs their packages. With force (overwriting existing files) it needs a confirm token: call it without one first to get the plan and the token.",
    flags: [],
    behaviour: { effect: TOOL_EFFECT.write, openWorld: true },
    needsConfirmation: (args) => args.force === true,
  },
});
