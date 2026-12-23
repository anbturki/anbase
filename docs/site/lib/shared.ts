export const appName = "anbase";
export const appDescription =
  "A TypeScript framework for building full-stack apps with AI coding agents.";
export const docsRoute = "/docs";
export const docsImageRoute = "/og/docs";
export const docsContentRoute = "/llms.mdx/docs";

/** Where the build is served: the origin, and a path when it is not the root. */
export const siteOrigin = process.env.DOCS_ORIGIN ?? "http://localhost:3000";
export const basePath = process.env.DOCS_BASE_PATH ?? "";

export const gitConfig = {
  user: "anbturki",
  repo: "anbase",
  branch: "main",
};

export const githubUrl = `https://github.com/${gitConfig.user}/${gitConfig.repo}`;

/** A path for places Next.js does not prefix itself: fetches, metadata, text files. */
export function withBasePath(path: string): string {
  return `${basePath}${path}`;
}
