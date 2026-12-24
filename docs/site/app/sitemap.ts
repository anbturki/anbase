import type { MetadataRoute } from "next";
import { lastChange } from "@/lib/last-change";
import { pageUrl } from "@/lib/shared";
import { source } from "@/lib/source";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const docs = source.getPages().map((page) => ({
    url: pageUrl(page.url),
    lastModified: lastChange(`content/docs/${page.path}`),
  }));

  return [
    { url: pageUrl("/"), lastModified: lastChange("app/(home)/page.tsx") },
    ...docs,
  ];
}
