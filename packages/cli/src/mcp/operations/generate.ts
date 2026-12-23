import { TOOL_EFFECT } from "@anbase/mcp";
import { z } from "zod";
import { BOOLEAN_FLAG } from "../../argv";
import { VALUE_FLAG } from "../../commands/flags";
import { CLI_COMMAND, GENERATE_TARGET } from "../../contract/commands";
import { CLI_BIN } from "../../contract/spelling";
import { RESOURCE_GENERATOR_ID } from "../../generators/resource/answers";
import { CAMEL_NAME } from "../../generators/resource/names";
import { MCP_TOOL } from "../tool-names";
import { answerFlags, valueFlag } from "./argv";
import { answers, detail, projectDir } from "./schemas";
import { DRY_RUN } from "./shared";
import { DIRECTORY_KIND, operation } from "./types";

const NEVER = (): boolean => false;

export const generateResource = operation({
  input: z.object({
    name: z
      .string()
      .regex(CAMEL_NAME)
      .describe("The resource: camelCase and singular, e.g. note or blogPost."),
    answers: answers.describe(
      `Keyed ${RESOURCE_GENERATOR_ID}.<key>, e.g. { "${RESOURCE_GENERATOR_ID}.fields": "title:text,body:text?", "${RESOURCE_GENERATOR_ID}.scope": "account_id" }; ${RESOURCE_GENERATOR_ID}.fields is required; the preview returns every answer with the value it resolved, defaults included, and an unknown key's error lists the keys.`,
    ),
    detail,
    projectDir,
  }),
  directory: DIRECTORY_KIND.project,
  argv: (args) => ({
    command: [CLI_COMMAND.generate, GENERATE_TARGET.resource],
    flags: [
      ...answerFlags(args.answers),
      ...valueFlag(VALUE_FLAG.detail, args.detail),
    ],
    positionals: [args.name],
  }),
  read: {
    name: MCP_TOOL.planGenerateResource,
    title: "Preview generating a resource",
    description: `Lists every file generating the resource would create (table, schemas, repository, service, routes, tests), the barrels it edits, the installs and the answers it would record; writes nothing. Refuses with RESOURCE_EXISTS when a target exists. Same as \`${CLI_BIN} generate resource --dry-run --json\`.`,
    flags: DRY_RUN,
  },
  write: {
    name: MCP_TOOL.generateResource,
    title: "Generate a resource",
    description: `Writes the resource's files, mounts its routes, installs its packages and records it in the manifest; it never overwrites a file. Preview with ${MCP_TOOL.planGenerateResource} first; then run db:generate and db:migrate in the db package.`,
    flags: [BOOLEAN_FLAG.yes],
    behaviour: { effect: TOOL_EFFECT.write, openWorld: true },
    needsConfirmation: NEVER,
  },
});
