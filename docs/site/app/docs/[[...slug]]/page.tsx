import { buttonVariants } from "fumadocs-ui/components/ui/button";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  MarkdownCopyButton,
} from "fumadocs-ui/layouts/docs/page";
import { createRelativeLink } from "fumadocs-ui/mdx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/json-ld";
import { getMDXComponents } from "@/components/mdx";
import { clipDescription, fitTitle, pageMetadata } from "@/lib/metadata";
import {
  appName,
  docsRoute,
  gitConfig,
  githubUrl,
  pageUrl,
  withBasePath,
} from "@/lib/shared";
import { getPageImageUrl, getPageMarkdownUrl, source } from "@/lib/source";

const linkClass = buttonVariants({ color: "secondary", size: "sm" });

export default async function Page(props: PageProps<"/docs/[[...slug]]">) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const MDX = page.data.body;
  const markdownUrl = getPageMarkdownUrl(page).url;

  return (
    <DocsPage toc={page.data.toc} full={page.data.full}>
      <JsonLd data={structuredData(page)} />
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription className="mb-0">
        {page.data.description}
      </DocsDescription>
      <div className="flex flex-row gap-2 items-center border-b pb-6">
        <MarkdownCopyButton markdownUrl={markdownUrl} />
        <a href={withBasePath(markdownUrl)} className={linkClass}>
          View Markdown
        </a>
        <a
          href={`${githubUrl}/blob/${gitConfig.branch}/docs/site/content/docs/${page.path}`}
          className={linkClass}
        >
          View on GitHub
        </a>
      </div>
      <DocsBody>
        <MDX
          components={getMDXComponents({
            // this allows you to link to other pages with relative file paths
            a: createRelativeLink(source, page),
          })}
        />
      </DocsBody>
    </DocsPage>
  );
}

export async function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(
  props: PageProps<"/docs/[[...slug]]">,
): Promise<Metadata> {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const isIndex = page.slugs.length === 0;
  const title = isIndex
    ? `${appName} documentation and package reference`
    : fitTitle(page.data.title);

  return pageMetadata({
    route: page.url,
    title,
    description: clipDescription(page.data.description ?? title),
    image: { path: getPageImageUrl(page).url, alt: page.data.title },
    type: "article",
  });
}

function structuredData(page: (typeof source)["$inferPage"]) {
  const trail = [
    { name: appName, route: "/" },
    { name: "Docs", route: docsRoute },
  ];
  if (page.slugs.length > 0) {
    trail.push({ name: page.data.title, route: page.url });
  }

  return [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: trail.map((crumb, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: crumb.name,
        item: pageUrl(crumb.route),
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: page.data.title,
      description: page.data.description,
      url: pageUrl(page.url),
      isPartOf: { "@type": "WebSite", name: appName, url: pageUrl("/") },
    },
  ];
}
