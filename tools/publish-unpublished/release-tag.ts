export interface Release {
  readonly name: string;
  readonly version: string;
}

/** `<name>@<version>`, the name `changeset git-tag` gives a workspace package's tag. */
export function releaseTag(release: Release): string {
  return `${release.name}@${release.version}`;
}

export interface ReleaseTagPort {
  exists(tag: string): Promise<boolean>;
  /** An annotated tag whose message is the tag name, as `changeset git-tag` writes it. */
  create(tag: string, commit: string): Promise<void>;
}

export function createGitReleaseTags(cwd: string): ReleaseTagPort {
  return {
    async exists(tag) {
      const result =
        await Bun.$`git rev-parse --verify --quiet ${`refs/tags/${tag}`}`
          .cwd(cwd)
          .quiet()
          .nothrow();
      return result.exitCode === 0;
    },
    async create(tag, commit) {
      await Bun.$`git tag -a ${tag} -m ${tag} ${commit}`.cwd(cwd).quiet();
    },
  };
}
