import { createFromSource } from "fumadocs-core/search/server";
import { source } from "@/lib/source";

// The export has no server: the browser downloads this index and searches it.
export const revalidate = false;
export const { staticGET: GET } = createFromSource(source, {
  // Search ranks by relevance; the sort index would add a quarter to the download.
  sort: { enabled: false },
});
