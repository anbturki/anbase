import { TOOL_EFFECT } from "@anbase/mcp";
import {
  EJECT_EXPORTS_MODES,
  EJECT_SOURCE,
  EJECT_SOURCES,
  LINK_STRATEGIES,
  WORKSPACE_MANAGERS,
} from "@anbase/scaffold";
import { z } from "zod";
import { BOOLEAN_FLAG } from "../../argv";
import { VALUE_FLAG } from "../../commands/flags";
import { CLI_ERROR_CODE } from "../../contract/codes";
import { CLI_COMMAND } from "../../contract/commands";
import { CLI_BIN } from "../../contract/spelling";
import {
  EJECT_DEFAULTS,
  RANGE_STYLES,
  UPSTREAM_DELIVERIES,
} from "../../eject/constants";
import { EJECT_FLAG } from "../../eject/flags";
import { MCP_TOOL } from "../tool-names";
import { offSwitch, switchFlag, valueFlag } from "./argv";
import { detail, name, projectDir, relativePath, text } from "./schemas";
import { ALWAYS, DRY_RUN, PLAN_FIRST } from "./shared";
import { DIRECTORY_KIND, operation } from "./types";

/** A local clone eject reads from: it must lie inside the server's roots like any directory a tool names. */
function localCheckout(args: {
  source?: string;
  repo?: string;
}): string | undefined {
  return args.source === EJECT_SOURCE.localCheckout ? args.repo : undefined;
}

const packageName = name.describe(
  "The @anbase/* package, e.g. errors or @anbase/errors.",
);

export const eject = operation({
  input: z.object({
    package: packageName,
    source: z
      .enum(EJECT_SOURCES)
      .optional()
      .describe(
        `Where the source is read from (default ${EJECT_DEFAULTS.source}).`,
      ),
    repo: text
      .optional()
      .describe(
        `The anbase git URL, or with source local-checkout a path to a clone (default ${EJECT_DEFAULTS.repo}).`,
      ),
    dir: relativePath
      .optional()
      .describe(
        `Where the copy goes, {{name}} and {{package}} placeholders (default ${EJECT_DEFAULTS.dir}).`,
      ),
    exports: z.enum(EJECT_EXPORTS_MODES).optional(),
    link: z.enum(LINK_STRATEGIES).optional(),
    manager: z.enum(WORKSPACE_MANAGERS).optional(),
    pin: z
      .boolean()
      .optional()
      .describe("false leaves the package out of the manifest's pins."),
    install: z.boolean().optional().describe("false skips the final install."),
    projectDir,
  }),
  directory: DIRECTORY_KIND.project,
  argv: (args) => ({
    command: [CLI_COMMAND.eject],
    flags: [
      ...valueFlag(EJECT_FLAG.source, args.source),
      ...valueFlag(EJECT_FLAG.repo, args.repo),
      ...valueFlag(EJECT_FLAG.dir, args.dir),
      ...valueFlag(EJECT_FLAG.exports, args.exports),
      ...valueFlag(EJECT_FLAG.link, args.link),
      ...valueFlag(EJECT_FLAG.manager, args.manager),
      ...offSwitch(BOOLEAN_FLAG.noPin, args.pin),
      ...offSwitch(BOOLEAN_FLAG.noInstall, args.install),
    ],
    positionals: [args.package],
  }),
  projectPaths: (args) => [args.dir],
  rootPaths: (args) => [localCheckout(args)],
  read: {
    name: MCP_TOOL.planEject,
    title: "Preview ejecting a package",
    description: `Fetches the installed release's source and prints what ejecting would copy and rewrite; writes nothing. Reach for eject last: a package's options, adapters and hooks usually cover the change. Same as \`${CLI_BIN} eject --dry-run --json\`.`,
    flags: DRY_RUN,
    openWorld: true,
  },
  write: {
    name: MCP_TOOL.eject,
    title: "Eject a package into the project",
    description: `Copies an @anbase/* package's source into the workspace under the same name, points every dependent at it and installs. ${PLAN_FIRST}`,
    flags: [],
    behaviour: { effect: TOOL_EFFECT.destructive, openWorld: true },
    needsConfirmation: ALWAYS,
  },
});

export const upstream = operation({
  input: z.object({
    package: packageName,
    delivery: z
      .enum(UPSTREAM_DELIVERIES)
      .optional()
      .describe(
        `How the change reaches anbase (default ${EJECT_DEFAULTS.delivery}).`,
      ),
    upstreamRepo: text
      .optional()
      .describe("OWNER/REPO the pull request or issue opens on."),
    pushRepo: text
      .optional()
      .describe("OWNER/REPO the branch is pushed to, e.g. a fork."),
    baseBranch: text.optional(),
    branch: text.optional(),
    title: text.optional(),
    body: text.optional(),
    patchDir: relativePath
      .optional()
      .describe(
        `patch-file delivery: where the patch goes (default ${EJECT_DEFAULTS.patchDir}).`,
      ),
    patchFile: text.optional(),
    githubHost: text.optional(),
    detail,
    projectDir,
  }),
  directory: DIRECTORY_KIND.project,
  argv: (args) => ({
    command: [CLI_COMMAND.upstream],
    flags: [
      ...valueFlag(EJECT_FLAG.delivery, args.delivery),
      ...valueFlag(EJECT_FLAG.upstreamRepo, args.upstreamRepo),
      ...valueFlag(EJECT_FLAG.pushRepo, args.pushRepo),
      ...valueFlag(EJECT_FLAG.baseBranch, args.baseBranch),
      ...valueFlag(EJECT_FLAG.branch, args.branch),
      ...valueFlag(EJECT_FLAG.title, args.title),
      ...valueFlag(EJECT_FLAG.body, args.body),
      ...valueFlag(EJECT_FLAG.patchDir, args.patchDir),
      ...valueFlag(EJECT_FLAG.patchFile, args.patchFile),
      ...valueFlag(EJECT_FLAG.githubHost, args.githubHost),
      ...valueFlag(VALUE_FLAG.detail, args.detail),
    ],
    positionals: [args.package],
  }),
  projectPaths: (args) => [args.patchDir],
  read: {
    name: MCP_TOOL.planUpstream,
    title: "Preview sending an ejected package's change to anbase",
    description: `Diffs the ejected copy against the release it came from and lists the commands delivery would run; sends nothing. detail full adds the diff text. Same as \`${CLI_BIN} upstream --dry-run --json\`.`,
    flags: DRY_RUN,
    openWorld: true,
  },
  write: {
    name: MCP_TOOL.upstream,
    title: "Send an ejected package's change to anbase",
    description: `Delivers the diff as a pull request (pushing a branch with your git credentials), an issue or a patch file. ${PLAN_FIRST}`,
    flags: [],
    behaviour: { effect: TOOL_EFFECT.write, openWorld: true },
    needsConfirmation: ALWAYS,
  },
});

export const reattach = operation({
  input: z.object({
    package: packageName,
    to: text
      .optional()
      .describe(
        `The release to depend on (default ${EJECT_DEFAULTS.reattachTo}).`,
      ),
    range: z.enum(RANGE_STYLES).optional(),
    force: z
      .boolean()
      .optional()
      .describe(
        "Reattach even when the release lacks local changes; they are dropped.",
      ),
    detail,
    projectDir,
  }),
  directory: DIRECTORY_KIND.project,
  argv: (args) => ({
    command: [CLI_COMMAND.reattach],
    flags: [
      ...valueFlag(EJECT_FLAG.to, args.to),
      ...valueFlag(EJECT_FLAG.range, args.range),
      ...switchFlag(BOOLEAN_FLAG.force, args.force),
      ...valueFlag(VALUE_FLAG.detail, args.detail),
    ],
    positionals: [args.package],
  }),
  read: {
    name: MCP_TOOL.planReattach,
    title: "Preview returning to the published package",
    description: `Checks that the target release holds every local change in the ejected copy and prints the plan; changes nothing. ok is false with ${CLI_ERROR_CODE.RELEASE_MISSING_CHANGES} when it does not. Same as \`${CLI_BIN} reattach --dry-run --json\`.`,
    flags: DRY_RUN,
    openWorld: true,
  },
  write: {
    name: MCP_TOOL.reattach,
    title: "Return to the published package",
    description: `Deletes the ejected copy and depends on the release again. ${PLAN_FIRST}`,
    flags: [],
    behaviour: { effect: TOOL_EFFECT.destructive, openWorld: true },
    needsConfirmation: ALWAYS,
  },
});
