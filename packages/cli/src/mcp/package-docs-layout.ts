/** Where an installed package keeps the docs of its own version: `<dir>/<index>` inside the package. */
export interface PackageDocsLayout {
  dir: string;
  index: string;
}

/**
 * Where a published `@anbase/*` tarball keeps the docs of its own version.
 * Imports nothing, so the repo's drift test can compare it with the docs build's own constants.
 */
export const PACKAGE_DOCS_LAYOUT = {
  dir: "dist/docs",
  index: "llms.txt",
} as const satisfies PackageDocsLayout;
