import { upstreamCommand } from "../commands/upstream";
import { CLI_COMMAND } from "../contract/commands";
import { type CommandHandler, cwdOf, readFlags } from "./types";

export const upstreamHandler: CommandHandler = async (line, io) => {
  const { values, positional } = readFlags(line, CLI_COMMAND.upstream);
  const {
    cwd,
    delivery,
    "upstream-repo": upstreamRepo,
    "push-repo": pushRepo,
    "base-branch": baseBranch,
    branch,
    title,
    body,
    "patch-dir": patchDir,
    "patch-file": patchFile,
    "github-host": githubHost,
    detail,
    "dry-run": dryRun,
    ...unread
  } = values;
  unread satisfies Record<string, never>;
  return await upstreamCommand(
    {
      packageName: positional[0],
      cwd: cwdOf(cwd),
      delivery,
      upstreamRepo,
      pushRepo,
      baseBranch,
      branch,
      title,
      body,
      patchDir,
      patchFile,
      githubHost,
      detail,
      dryRun: dryRun === true,
    },
    io,
  );
};
