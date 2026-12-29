import { createRelativeLink } from "fumadocs-ui/mdx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ComponentProps } from "react";
import { DocsHome, HOME_ITEMS } from "@/components/docs/home";
import { MovedAnchor } from "@/components/docs/moved-anchor";
import { OpenLinkedSection } from "@/components/docs/open-section";
import { PackageTop } from "@/components/docs/package-top";
import { PageFooter } from "@/components/docs/page-footer";
import { PageHead, TopicHead } from "@/components/docs/page-head";
import { DocsPanes } from "@/components/docs/panes";
import { TopicList } from "@/components/docs/topic-list";
import { JsonLd } from "@/components/json-ld";
import { getMDXComponents } from "@/components/mdx";
import { clipDescription, fitTitle, pageMetadata } from "@/lib/metadata";
import { ENTRIES, findPackage } from "@/lib/packages";
import { OVERVIEW } from "@/lib/rehype-compact";
import { appName, docsRoute, pageUrl, withBasePath } from "@/lib/shared";
import { getPageImageUrl, source } from "@/lib/source";
import {
  currentHref,
  findDoc,
  movedAnchors,
  type Topic,
  topicsOf,
} from "@/lib/topics";

type DocPage = (typeof source)["$inferPage"];

export default async function Page(props: PageProps<"/docs/[[...slug]]">) {
  const { slug } = await props.params;
  const doc = findDoc(slug);
  if (!doc) notFound();
  const { page, topic } = doc;

  const at = ENTRIES.findIndex(({ href }) => href === page.url);
  const entry = ENTRIES[at];
  if (!entry) {
    return (
      <DocsPanes title="On this page" items={HOME_ITEMS}>
        <JsonLd data={structuredData(page)} />
        <DocsHome />
      </DocsPanes>
    );
  }

  const topics = topicsOf(page);
  const steps = [
    entry,
    ...topics.map(({ title, href }) => ({ name: title, href })),
  ];
  const step = topic ? topics.indexOf(topic) + 1 : 0;
  const items = topics.map(({ title, href, headings }) => ({
    title,
    href,
    parts: headings.map((part) => ({
      title: part.title,
      href: withBasePath(`${href}/#${part.id}`),
    })),
  }));

  return (
    <DocsPanes title={entry.name} items={items}>
      <JsonLd data={structuredData(page, topic)} />
      {topic ? (
        <>
          <OpenLinkedSection />
          <TopicHead topic={topic} parent={entry} />
          <SectionBody page={page} id={topic.id} />
        </>
      ) : (
        <>
          <MovedAnchor to={movedAnchors(page)} />
          <PageHead entry={entry} />
          {topics[0]?.id === OVERVIEW ? null : (
            <SectionBody page={page} id={OVERVIEW} />
          )}
          <PackageTop pkg={findPackage(entry.id)} />
          <TopicList topics={topics} />
        </>
      )}
      <PageFooter
        before={steps[step - 1] ?? ENTRIES[at - 1]}
        after={steps[step + 1] ?? ENTRIES[at + 1]}
      />
    </DocsPanes>
  );
}

/** One section of the generated page. */
function SectionBody({ page, id }: { page: DocPage; id: string }) {
  const MDX = page.data.body;
  const RelativeLink = createRelativeLink(source, page);
  const components = getMDXComponents({
    a: ({ href, ...rest }: ComponentProps<"a">) => (
      <RelativeLink {...rest} href={href && currentHref(href, page)} />
    ),
    section: ({
      "data-topic": section,
      children,
    }: ComponentProps<"section"> & { "data-topic"?: string }) =>
      section === id ? children : null,
  });
  return (
    <div className="docs-body prose max-w-none">
      <MDX components={components} />
    </div>
  );
}

export async function generateStaticParams() {
  return source
    .getPages()
    .flatMap((page) => [
      { slug: page.slugs },
      ...topicsOf(page).map((topic) => ({ slug: [...page.slugs, topic.slug] })),
    ]);
}

export async function generateMetadata(
  props: PageProps<"/docs/[[...slug]]">,
): Promise<Metadata> {
  const { slug } = await props.params;
  const doc = findDoc(slug);
  if (!doc) notFound();
  const { page, topic } = doc;
  const image = { path: getPageImageUrl(page).url, alt: page.data.title };

  if (topic) {
    return pageMetadata({
      route: topic.href,
      title: fitTitle(`${topic.title} - ${page.data.title}`),
      description: clipDescription(topic.description),
      image,
      type: "article",
    });
  }

  const isIndex = page.slugs.length === 0;
  const title = isIndex
    ? `${appName} documentation and package reference`
    : fitTitle(page.data.title);

  return pageMetadata({
    route: page.url,
    title,
    description: clipDescription(page.data.description ?? title),
    image,
    type: "article",
  });
}

function structuredData(page: DocPage, topic?: Topic) {
  const trail = [
    { name: appName, route: "/" },
    { name: "Docs", route: docsRoute },
  ];
  if (page.slugs.length > 0) {
    trail.push({ name: page.data.title, route: page.url });
  }
  if (topic) trail.push({ name: topic.title, route: topic.href });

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
      headline: topic?.title ?? page.data.title,
      description: topic?.description ?? page.data.description,
      url: pageUrl(topic?.href ?? page.url),
      isPartOf: { "@type": "WebSite", name: appName, url: pageUrl("/") },
    },
  ];
}
