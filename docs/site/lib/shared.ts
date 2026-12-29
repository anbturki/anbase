export const appName = "anbase";
export const appDescription =
  "A TypeScript framework for building full-stack apps with AI coding agents.";
export const homeTitle =
  "anbase: TypeScript full-stack framework for AI coding agents";
export const homeDescription =
  "TypeScript framework for full-stack apps built with AI coding agents: small @anbase/* packages, a scaffolding CLI, an MCP server and a Claude Code plugin.";
export const startCommand = "bunx @anbase/cli init my-app";
export const licenseName = "Apache-2.0";
export const licenseUrl = "https://www.apache.org/licenses/LICENSE-2.0";
export const homeImageRoute = "/og/home.png";
export const docsRoute = "/docs";
export const docsImageRoute = "/og/docs";
export const docsContentRoute = "/llms.mdx/docs";

/** The live site, for text that leaves the page, such as a prompt for an agent. */
export const liveSite = "https://anbase.aliturki.com";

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

/** The full address of a page or file, as published. */
export function absoluteUrl(path: string): string {
  return `${siteOrigin}${withBasePath(path)}`;
}

/** A page address in the form the host answers with 200. */
export function pageUrl(route: string): string {
  return absoluteUrl(route.endsWith("/") ? route : `${route}/`);
}

/** The Markdown of a docs page, at the address of the page plus `.md`. */
export function markdownFile(route: string): string {
  return `${route.replace(/\/+$/, "")}.md`;
}

export function markdownUrl(route: string): string {
  return absoluteUrl(markdownFile(route));
}
