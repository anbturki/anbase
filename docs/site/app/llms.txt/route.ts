import { llms } from "fumadocs-core/source";
import { docsRoute, siteOrigin, withBasePath } from "@/lib/shared";
import { source } from "@/lib/source";

export const revalidate = false;

export function GET() {
  const index = llms(source).index();
  const absolute = `](${siteOrigin}${withBasePath(docsRoute)}`;
  return new Response(index.replaceAll(`](${docsRoute}`, absolute));
}
