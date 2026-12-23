import type { CommandRunner } from "../run";

/** Everything the deliveries read, resolved once from flags and defaults. */
export interface UpstreamConfig {
  /** Runs git. */
  run: CommandRunner;
  /** Runs `gh`, with `GH_HOST` set for a host other than github.com. */
  ghRun: CommandRunner;
  /** The project root; `patchDir` is relative to it. */
  cwd: string;
  /** OWNER/REPO the issue or pull request is opened on. */
  repo: string;
  /** OWNER/REPO the branch is pushed to: `repo` itself, or a fork of it. */
  pushRepo: string;
  /** Where the branch is pushed: `pushRepo` over the transport the copy was fetched with. */
  pushUrl: string;
  baseBranch: string;
  branch: string;
  title: string;
  body: string;
  patchDir: string;
  patchFile: string;
  issueBodyLimit: number;
}

export const GH = "gh";
/** gh's variable for the host of commands it cannot infer one for (`gh help environment`). */
export const GH_HOST_ENV = "GH_HOST";
