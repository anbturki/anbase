import { OVERVIEW } from "./rehype-compact";
import { absoluteUrl, docsRoute, markdownUrl, pageUrl } from "./shared";
import type { source } from "./source";
import { type Topic, topicsOf } from "./topics";

type Page = (typeof source)["$inferPage"];

const TOPIC_HEADING = /^## .*\[#([^\]]+)\]$/gm;
const HEADING_ID = /^(#{2,6} .*?) \[#[^\]]+\]$/gm;
const TABLE_ROW = /^\|.*$/gm;
const DOCS_LINK = new RegExp(`\\]\\(${docsRoute}(/[^)#]*)?(#[^)]*)?\\)`, "g");

/** The padding that lines up a table is most of the text of a wide one. */
function unpadded(row: string): string {
  return row.replace(/ {2,}/g, " ").replace(/-{4,}/g, "---");
}

/** An agent reads this text away from the site, so its links are full addresses. */
function forAgents(markdown: string): string {
  return markdown
    .replace(HEADING_ID, "$1")
    .replace(TABLE_ROW, unpadded)
    .replace(
      DOCS_LINK,
      (_, path = "") => `](${markdownUrl(`${docsRoute}${path}`)})`,
    )
    .trim();
}

export async function pageMarkdown(page: Page): Promise<string> {
  const text = await page.data.getText("processed");
  const topics = topicsOf(page).map(
    ({ title, href }) => `- [${title}](${markdownUrl(href)})`,
  );
  const contents =
    topics.length > 0
      ? `Each section on its own:\n\n${topics.join("\n")}\n\n`
      : "";
  return `# ${page.data.title}

Page: ${pageUrl(page.url)}
All pages: ${absoluteUrl("/llms.txt")}

${contents}${forAgents(text)}
`;
}

export async function topicMarkdown(page: Page, topic: Topic): Promise<string> {
  const text = await page.data.getText("processed");
  const headings = [...text.matchAll(TOPIC_HEADING)];
  const at = headings.findIndex(([, id]) => id === topic.id);
  if (at < 0 && topic.id !== OVERVIEW) {
    throw new Error(`${topic.href}: no "${topic.id}" section in the Markdown`);
  }
  const body = text.slice(headings[at]?.index ?? 0, headings[at + 1]?.index);
  return `# ${page.data.title}: ${topic.title}

Page: ${pageUrl(topic.href)}
Whole reference: ${markdownUrl(page.url)}

${forAgents(body)}
`;
}
