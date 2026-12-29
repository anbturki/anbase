import type { MetadataRoute } from "next";
import { lastChange } from "@/lib/last-change";
import { pageUrl } from "@/lib/shared";
import { source } from "@/lib/source";
import { topicsOf } from "@/lib/topics";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const docs = source.getPages().flatMap((page) => {
    const lastModified = lastChange(`content/docs/${page.path}`);
    const routes = [page.url, ...topicsOf(page).map(({ href }) => href)];
    return routes.map((route) => ({ url: pageUrl(route), lastModified }));
  });

  return [
    { url: pageUrl("/"), lastModified: lastChange("app/(home)/page.tsx") },
    ...docs,
  ];
}
