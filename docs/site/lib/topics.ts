import { OVERVIEW } from "./rehype-compact";
import { docsRoute } from "./shared";
import { source } from "./source";

type Page = (typeof source)["$inferPage"];
type Heading = { id: string; title: string };
export type Topic = Heading & {
  slug: string;
  note?: string;
  href: string;
  headings: Heading[];
  /** Every heading inside, down to the smallest. */
  parts: string[];
  description: string;
};

const LONG_INTRO = 400;
const ASIDE = /\s(?:-\s|\()/;

/** Written for agents only. They read it in the Markdown of the page. */
const FOR_AGENTS = /^Don't hand-roll/;

const plain = (markdown: string) => markdown.replace(/[`*]/g, "").trim();

function splitTitle(text: string) {
  const title = plain(text);
  const at = title.search(ASIDE);
  if (at <= 0) return { title };
  return {
    title: title.slice(0, at),
    note: title.slice(at).replace(/^\s(-\s)?/, ""),
  };
}

const slugify = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function textUnder(page: Page, id: string | undefined) {
  return page.data.structuredData.contents
    .filter((entry) => entry.heading === id)
    .map((entry) => plain(entry.content));
}

function readTopics(page: Page): Topic[] {
  const depth = new Map(page.data.toc.map((item) => [item.url, item.depth]));
  const topics: Topic[] = [];

  function add(id: string, text: string, under: string | undefined) {
    const { title, note } = splitTitle(text);
    const slug = slugify(title);
    const isTaken = topics.some((topic) => topic.slug === slug);
    const unique = isTaken ? slugify(id) : slug;
    topics.push({
      id,
      title,
      note,
      slug: unique,
      href: `${page.url}/${unique}`,
      headings: [],
      parts: [],
      description: textUnder(page, under)[0] ?? title,
    });
  }

  const intro = textUnder(page, undefined).join(" ");
  if (intro.length > LONG_INTRO) add(OVERVIEW, "Overview", undefined);

  for (const { id, content } of page.data.structuredData.headings) {
    const level = depth.get(`#${id}`);
    if (level === 2) add(id, content, id);
    else topics.at(-1)?.parts.push(id);
    if (level === 3) {
      topics.at(-1)?.headings.push({ id, title: splitTitle(content).title });
    }
  }
  return topics.filter((topic) => !FOR_AGENTS.test(topic.title));
}

const cache = new Map<string, Topic[]>();

/** The small pages one generated page is read as: one for each `##` section. */
export function topicsOf(page: Page): Topic[] {
  if (page.slugs.length === 0) return [];
  const known = cache.get(page.url);
  if (known) return known;
  const topics = readTopics(page);
  cache.set(page.url, topics);
  return topics;
}

/** Finds the page of an address, and the topic when the address names one. */
export function findDoc(slugs: string[] = []) {
  const page = source.getPage(slugs);
  if (page) return { page, topic: undefined };
  const parent = source.getPage(slugs.slice(0, -1));
  const topic =
    parent && topicsOf(parent).find(({ slug }) => slug === slugs.at(-1));
  return parent && topic ? { page: parent, topic } : undefined;
}

/** Where each old `#section` link of a page leads now. */
export function movedAnchors(page: Page): Record<string, string> {
  return Object.fromEntries(
    topicsOf(page).flatMap((topic) => [
      [topic.id, topic.href],
      ...topic.parts.map((id) => [id, `${topic.href}#${id}`]),
    ]),
  );
}

/** Points a link inside the reference text at the topic page that holds it now. */
export function currentHref(href: string, from: Page): string {
  const [path = "", hash] = href.split("#");
  if (!hash || (path !== "" && !path.startsWith(docsRoute))) return href;
  const slugs = path.slice(docsRoute.length).split("/").filter(Boolean);
  const page = path === "" ? from : source.getPage(slugs);
  return (page && movedAnchors(page)[hash]) ?? href;
}
