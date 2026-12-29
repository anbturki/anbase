import { notFound } from "next/navigation";
import { pageMarkdown, topicMarkdown } from "@/lib/markdown";
import { source } from "@/lib/source";
import { findDoc, topicsOf } from "@/lib/topics";

export const revalidate = false;

const FILE = "content.md";

export async function GET(
  _req: Request,
  { params }: RouteContext<"/llms.mdx/docs/[[...slug]]">,
) {
  const { slug } = await params;
  const doc = findDoc(slug?.slice(0, -1));
  if (!doc) notFound();
  const { page, topic } = doc;

  const text = topic
    ? await topicMarkdown(page, topic)
    : await pageMarkdown(page);
  return new Response(text, { headers: { "Content-Type": "text/markdown" } });
}

export function generateStaticParams() {
  return source.getPages().flatMap((page) => [
    { slug: [...page.slugs, FILE] },
    ...topicsOf(page).map(({ slug }) => ({
      slug: [...page.slugs, slug, FILE],
    })),
  ]);
}
