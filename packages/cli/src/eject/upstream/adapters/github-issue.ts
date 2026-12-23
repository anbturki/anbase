import { join } from "node:path";
import { UPSTREAM_DELIVERY, UPSTREAM_STEP } from "../../constants";
import { EjectError } from "../../errors";
import { displayCommand, runQuiet } from "../../run";
import { GH, type UpstreamConfig } from "../config";
import type { UpstreamDeliveryPort } from "../port";

const BODY_FILE = ".git/anbase-upstream-issue.md";

const BACKTICK_RUN = /`+/g;
const MIN_FENCE = 3;

/** A fence one backtick longer than any run inside the patch, so the patch cannot close it (CommonMark 0.31, 4.5). */
function fenceFor(patch: string): string {
  const runs = [...patch.matchAll(BACKTICK_RUN)].map(
    (match) => match[0].length,
  );
  const longest = Math.max(0, ...runs);
  return "`".repeat(Math.max(MIN_FENCE, longest + 1));
}

export function issueBody(body: string, patch: string): string {
  const fence = fenceFor(patch);
  return `${body}\n\n${fence}diff\n${patch}${fence}\n`;
}

/** Opens an issue on the anbase repository with the patch in its body, through the user's `gh`. */
export function githubIssueDelivery(
  config: UpstreamConfig,
): UpstreamDeliveryPort {
  const args = (bodyFile: string) => [
    "issue",
    "create",
    "--repo",
    config.repo,
    "--title",
    config.title,
    "--body-file",
    bodyFile,
  ];
  return {
    kind: UPSTREAM_DELIVERY.githubIssue,
    target: { delivery: UPSTREAM_DELIVERY.githubIssue, repo: config.repo },
    plan: () => [
      {
        step: UPSTREAM_STEP.openIssue,
        command: displayCommand(GH, args("<body with the patch>")),
      },
    ],
    async deliver(change) {
      const body = issueBody(config.body, change.patch);
      if (body.length > config.issueBodyLimit) {
        throw new EjectError(
          `The patch is too long for an issue body (${body.length} of ${config.issueBodyLimit} characters); use --delivery github-pr or patch-file.`,
        );
      }
      const bodyFile = join(change.checkout.root, BODY_FILE);
      await Bun.write(bodyFile, body);
      const out = await runQuiet(
        config.ghRun,
        "Opening the issue",
        GH,
        args(bodyFile),
        change.checkout.root,
      );
      return out.trim();
    },
  };
}
