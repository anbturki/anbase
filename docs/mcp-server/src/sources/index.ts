import type { DocPage } from "../docs-store";
import { checkoutSource } from "./adapters/checkout";
import { installedSource } from "./adapters/installed";
import type {
  DocsProvider,
  DocsSourceAdapter,
  DocsSourceKind,
  InstalledPackage,
} from "./docs-source-port";

export * from "./docs-source-port";

/** Every source kind's adapter; adding a source is a new file plus one entry. */
export const DOCS_SOURCES = {
  installed: installedSource,
  checkout: checkoutSource,
} as const satisfies Record<DocsSourceKind, DocsSourceAdapter>;

/** `kind: description` for each source, in the order given, from each adapter. */
export function describeSources(kinds: readonly DocsSourceKind[]): string {
  return kinds
    .map((kind) => `${kind}: ${DOCS_SOURCES[kind].description}`)
    .join("; ");
}

/** Several providers read as one: the first to have a page serves it. */
export interface LayeredDocs {
  readonly order: readonly DocsSourceKind[];
  fingerprint(): Promise<string>;
  load(): Promise<DocPage[]>;
}

function withInstalledVersion(
  page: DocPage,
  installed: ReadonlyMap<string, InstalledPackage>,
): DocPage {
  const found = installed.get(page.id);
  const describesAnother =
    found !== undefined && !found.hasDocs && found.version !== page.version;
  return describesAnother ? { ...page, installedVersion: found.version } : page;
}

export function layerProviders(
  providers: readonly DocsProvider[],
): LayeredDocs {
  return {
    order: providers.map((provider) => provider.kind),
    async fingerprint() {
      const parts = await Promise.all(
        providers.map((provider) => provider.fingerprint()),
      );
      return parts.join("\n--\n");
    },
    async load() {
      const loads = await Promise.all(
        providers.map((provider) => provider.load()),
      );
      const installed = new Map(
        loads.flatMap((load) => load.installed).map((item) => [item.id, item]),
      );
      const byId = new Map<string, DocPage>();
      for (const page of loads.flatMap((load) => load.pages)) {
        const kept = byId.get(page.id);
        if (kept === undefined) {
          byId.set(page.id, page);
        } else if (kept.area === "") {
          byId.set(page.id, { ...kept, area: page.area });
        }
      }
      return [...byId.values()].map((page) =>
        withInstalledVersion(page, installed),
      );
    },
  };
}
