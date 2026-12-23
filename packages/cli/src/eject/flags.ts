/** Value flags of eject, upstream, reattach and the doctor's ejected report. */
export const EJECT_FLAG = {
  source: "source",
  repo: "repo",
  dir: "dir",
  exports: "exports",
  link: "link",
  manager: "manager",
  delivery: "delivery",
  upstreamRepo: "upstream-repo",
  pushRepo: "push-repo",
  baseBranch: "base-branch",
  branch: "branch",
  title: "title",
  body: "body",
  patchDir: "patch-dir",
  patchFile: "patch-file",
  githubHost: "github-host",
  to: "to",
  range: "range",
  failBehind: "fail-behind",
} as const;

export const EJECT_VALUE_FLAGS = Object.values(EJECT_FLAG);
