import type { Logger } from "@anbase/logger";
import type { DocPage } from "../docs-store";

/**
 * Where docs pages come from: `installed` reads the `dist/docs` a project's
 * installed `@anbase/*` tarballs ship, `checkout` the anbase repo's
 * generated site content. Earlier sources win page by page.
 */
export const DOCS_SOURCE_KINDS = ["installed", "checkout"] as const;
export type DocsSourceKind = (typeof DOCS_SOURCE_KINDS)[number];

export const INSTALLED_SOURCE = "installed" satisfies DocsSourceKind;
export const CHECKOUT_SOURCE = "checkout" satisfies DocsSourceKind;

export const DEFAULT_SOURCE_ORDER: readonly DocsSourceKind[] = [
  INSTALLED_SOURCE,
  CHECKOUT_SOURCE,
];

/** A package found in the project, with or without docs. */
export interface InstalledPackage {
  /** The page id: the package name without its scope. */
  id: string;
  version: string;
  hasDocs: boolean;
}

export interface DocsLoad {
  pages: DocPage[];
  installed: InstalledPackage[];
}

export interface DocsProvider {
  readonly kind: DocsSourceKind;
  /** Changes whenever `load` would return something different. */
  fingerprint(): Promise<string>;
  load(): Promise<DocsLoad>;
}

export type Env = Readonly<Record<string, string | undefined>>;

/** What every adapter is given once, at startup. */
export interface SourceContext {
  env: Env;
  /** The package scope pages belong to, e.g. `@anbase`. */
  scope: string;
  /** Larger doc files are skipped, with a log line. */
  maxDocBytes: number;
  logger: Logger;
}

/** A source resolved from the environment, ready to read any project. */
export interface ResolvedSource {
  readonly kind: DocsSourceKind;
  create(projectDir: string): DocsProvider;
}

/**
 * One entry per source kind. An adapter reads its own settings from the
 * environment, so adding a source is a new file plus a table entry.
 */
export interface DocsSourceAdapter {
  /** What a page from this source is, for tool descriptions. */
  readonly description: string;
  resolve(context: SourceContext): ResolvedSource;
}
