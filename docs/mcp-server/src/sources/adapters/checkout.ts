import { join } from "node:path";
import { z } from "zod";
import { CONTENT_GLOB, loadDocPages } from "../../docs-store";
import {
  CHECKOUT_SOURCE,
  type DocsLoad,
  type DocsProvider,
  type DocsSourceAdapter,
} from "../docs-source-port";
import { fingerprintFiles, readPackageVersion } from "../files";

export interface CheckoutSourceConfig {
  /** The generated site content (`docs/site/content/docs`). */
  contentDir: string;
  /** The repo's `packages/`, whose manifests give each page its version. */
  packagesDir: string;
}

// import.meta.dir, not process.cwd(): MCP clients launch this server from
// their own working directory, not from within this package.
const REPO_ROOT = join(import.meta.dir, "..", "..", "..", "..", "..");

export const CHECKOUT_DEFAULTS = {
  contentDir: join(REPO_ROOT, "docs", "site", "content", "docs"),
  packagesDir: join(REPO_ROOT, "packages"),
} as const satisfies CheckoutSourceConfig;

const envSchema = z.object({
  ANBASE_DOCS_CONTENT_DIR: z.string().min(1).optional(),
  ANBASE_DOCS_PACKAGES_DIR: z.string().min(1).optional(),
});

const MANIFEST_GLOB = "*/package.json";

/** The anbase checkout's generated pages, each at the version its `packages/<id>` declares. */
export function createCheckoutProvider(
  config: CheckoutSourceConfig,
): DocsProvider {
  return {
    kind: CHECKOUT_SOURCE,
    async fingerprint() {
      const content = await fingerprintFiles(config.contentDir, CONTENT_GLOB);
      const manifests = await fingerprintFiles(
        config.packagesDir,
        MANIFEST_GLOB,
      );
      return `${content}\n${manifests}`;
    },
    async load(): Promise<DocsLoad> {
      const pages = await loadDocPages(
        config.contentDir,
        CHECKOUT_SOURCE,
        (id) => readPackageVersion(join(config.packagesDir, id)),
      );
      return { pages, installed: [] };
    },
  };
}

export const checkoutSource: DocsSourceAdapter = {
  description:
    "the anbase repo's current docs, at the version its checkout declares",
  resolve({ env }) {
    const parsed = envSchema.parse(env);
    const config: CheckoutSourceConfig = {
      contentDir:
        parsed.ANBASE_DOCS_CONTENT_DIR ?? CHECKOUT_DEFAULTS.contentDir,
      packagesDir:
        parsed.ANBASE_DOCS_PACKAGES_DIR ?? CHECKOUT_DEFAULTS.packagesDir,
    };
    return {
      kind: CHECKOUT_SOURCE,
      create: () => createCheckoutProvider(config),
    };
  },
};
