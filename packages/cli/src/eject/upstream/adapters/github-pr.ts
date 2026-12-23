import { join } from "node:path";
import { UPSTREAM_DELIVERY, UPSTREAM_STEP } from "../../constants";
import { git } from "../../git";
import { displayCommand, runQuiet } from "../../run";
import { GH, type UpstreamConfig } from "../config";
import type { UpstreamDeliveryPort } from "../port";

const BODY_FILE = ".git/anbase-upstream-pr.md";

function headRef(config: UpstreamConfig): string {
  if (config.pushRepo === config.repo) return config.branch;
  const [owner] = config.pushRepo.split("/");
  return `${owner}:${config.branch}`;
}

/**
 * Commits the change on top of the release commit it was ejected from, pushes
 * it with the user's git credentials and opens a pull request with `gh`, so
 * GitHub merges it onto the base branch.
 */
export function githubPrDelivery(config: UpstreamConfig): UpstreamDeliveryPort {
  const { pushUrl } = config;
  const refspec = `HEAD:refs/heads/${config.branch}`;
  const prArgs = (bodyFile: string) => [
    "pr",
    "create",
    "--repo",
    config.repo,
    "--base",
    config.baseBranch,
    "--head",
    headRef(config),
    "--title",
    config.title,
    "--body-file",
    bodyFile,
  ];
  return {
    kind: UPSTREAM_DELIVERY.githubPr,
    target: {
      delivery: UPSTREAM_DELIVERY.githubPr,
      repo: config.repo,
      pushRepo: config.pushRepo,
      branch: config.branch,
      baseBranch: config.baseBranch,
    },
    plan: () => [
      {
        step: UPSTREAM_STEP.commit,
        command: displayCommand("git", ["commit", "--message", config.title]),
      },
      {
        step: UPSTREAM_STEP.push,
        command: displayCommand("git", ["push", pushUrl, refspec]),
      },
      {
        step: UPSTREAM_STEP.openPr,
        command: displayCommand(GH, prArgs("<body>")),
      },
    ],
    async deliver(change) {
      const root = change.checkout.root;
      await git(
        config.run,
        "Committing the change",
        ["commit", "--quiet", "--message", config.title],
        root,
      );
      await git(
        config.run,
        `Pushing to ${config.pushRepo}`,
        ["push", "--quiet", "--end-of-options", pushUrl, refspec],
        root,
      );
      const bodyFile = join(root, BODY_FILE);
      await Bun.write(bodyFile, `${config.body}\n`);
      const out = await runQuiet(
        config.ghRun,
        "Opening the pull request",
        GH,
        prArgs(bodyFile),
        root,
      );
      return out.trim();
    },
  };
}
