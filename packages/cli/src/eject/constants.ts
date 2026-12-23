import {
  EJECT_EXPORTS_MODE,
  EJECT_SOURCE,
  type EjectExportsMode,
  type EjectSource,
  LINK_STRATEGY,
  type LinkStrategy,
  WORKSPACE_MANAGER,
  type WorkspaceManager,
} from "@anbase/scaffold";

/** Every package's manifest file name. */
export const PACKAGE_MANIFEST = "package.json";

/** The protocol the anbase repository's own package.json files pin siblings with; the published package records versions instead. */
export const SOURCE_WORKSPACE_PROTOCOL = "workspace:";

/** The only scope `anbase eject` takes packages from. */
export const EJECT_SCOPE = "@anbase";

/** How `anbase upstream` hands the change to anbase. */
export const UPSTREAM_DELIVERIES = [
  "github-pr",
  "github-issue",
  "patch-file",
] as const;
export type UpstreamDelivery = (typeof UPSTREAM_DELIVERIES)[number];
export const UPSTREAM_DELIVERY = {
  githubPr: "github-pr",
  githubIssue: "github-issue",
  patchFile: "patch-file",
} as const satisfies Record<string, UpstreamDelivery>;

/** One step a delivery takes, as `anbase upstream --dry-run` lists it. */
export const UPSTREAM_STEPS = [
  "commit",
  "push",
  "open-pr",
  "open-issue",
  "write-patch",
] as const;
export type UpstreamStep = (typeof UPSTREAM_STEPS)[number];
export const UPSTREAM_STEP = {
  commit: "commit",
  push: "push",
  openPr: "open-pr",
  openIssue: "open-issue",
  writePatch: "write-patch",
} as const satisfies Record<string, UpstreamStep>;

/** `require-upstreamed`: reattach only when the target version holds the local changes. */
export const REATTACH_POLICIES = ["require-upstreamed", "force"] as const;
export type ReattachPolicy = (typeof REATTACH_POLICIES)[number];
export const REATTACH_POLICY = {
  requireUpstreamed: "require-upstreamed",
  force: "force",
} as const satisfies Record<string, ReattachPolicy>;

/** How far a copy's base may fall behind the latest release before `anbase doctor --fail-behind` fails. */
export const BEHIND_LEVELS = ["none", "patch", "minor", "major"] as const;
export type BehindLevel = (typeof BEHIND_LEVELS)[number];
export const BEHIND_LEVEL = {
  none: "none",
  patch: "patch",
  minor: "minor",
  major: "major",
} as const satisfies Record<string, BehindLevel>;

/** The range reattach depends on the release with: `^1.2.3`, `~1.2.3` or `1.2.3`. */
export const RANGE_STYLES = ["caret", "tilde", "exact"] as const;
export type RangeStyle = (typeof RANGE_STYLES)[number];
export const RANGE_STYLE = {
  caret: "caret",
  tilde: "tilde",
  exact: "exact",
} as const satisfies Record<string, RangeStyle>;
export const RANGE_PREFIX: Readonly<Record<RangeStyle, string>> = {
  [RANGE_STYLE.caret]: "^",
  [RANGE_STYLE.tilde]: "~",
  [RANGE_STYLE.exact]: "",
};

/** `latest`: reattach to the newest version the registry serves. */
export const LATEST_RELEASE = "latest";

/** The anbase repository on GitHub, as OWNER/REPO. */
export const ANBASE_REPO = "anbturki/anbase";
/** The public GitHub host; `--github-host` names a GitHub Enterprise one instead. */
export const GITHUB_HOST = "github.com";

/** Placeholders the eject directory, branch, title and body templates take, as `{{name}}`. */
export const TEMPLATE_VARIABLES = [
  "package",
  "name",
  "version",
  "ref",
  "patch",
] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

/** Every value eject, upstream and reattach use when no flag overrides it. */
export const EJECT_DEFAULTS = {
  dir: "packages/anbase-{{name}}",
  source: EJECT_SOURCE.gitRef satisfies EjectSource,
  repo: `https://${GITHUB_HOST}/${ANBASE_REPO}.git`,
  manager: WORKSPACE_MANAGER.bun satisfies WorkspaceManager,
  link: LINK_STRATEGY.overrides satisfies LinkStrategy,
  exports: EJECT_EXPORTS_MODE.source satisfies EjectExportsMode,
  pin: true,
  install: true,
  delivery: UPSTREAM_DELIVERY.githubPr satisfies UpstreamDelivery,
  /** Used when the recorded repo is not on GitHub (a local clone). */
  upstreamRepo: ANBASE_REPO,
  githubHost: GITHUB_HOST,
  /** The SSH user GitHub serves git over: `git@<host>:OWNER/REPO.git`. */
  githubSshUser: "git",
  baseBranch: "main",
  branch: "upstream/{{name}}-{{version}}-{{patch}}",
  title: "{{package}}: changes made in a project on {{version}}",
  body: "A project ejected `{{package}}` at {{version}} (commit {{ref}}) and changed it.",
  patchDir: ".anbase/patches",
  patchFile: "{{name}}@{{version}}.patch",
  reattachTo: LATEST_RELEASE,
  reattachRange: RANGE_STYLE.caret satisfies RangeStyle,
  failBehind: BEHIND_LEVEL.none satisfies BehindLevel,
  reattachPolicy: REATTACH_POLICY.requireUpstreamed satisfies ReattachPolicy,
  /** Directories never copied, hashed or diffed: anbase's own `.gitignore` keeps them out of the repo. */
  ignoredDirs: ["node_modules", "dist", ".turbo", "coverage"],
  /** The tag every published version carries in the anbase repo. */
  tag: "{{package}}@{{version}}",
  /** GitHub refuses an issue body longer than this (characters). */
  issueBodyLimit: 65_536,
  /** Characters of the patch hash kept in a branch name. */
  patchHashLength: 12,
} as const;
