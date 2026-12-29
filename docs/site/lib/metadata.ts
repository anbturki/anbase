import type { Metadata } from "next";
import { appName, markdownUrl, pageUrl, siteOrigin } from "./shared";

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 155;
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

type PageInput = {
  route: string;
  title: string;
  description: string;
  image: { path: string; alt: string };
  type: "website" | "article";
};

export function pageMetadata(page: PageInput): Metadata {
  const url = pageUrl(page.route);
  // The path already carries the base path.
  const image = {
    url: `${siteOrigin}${page.image.path}`,
    alt: page.image.alt,
    type: "image/png",
    ...SHARE_IMAGE_SIZE,
  };

  return {
    title: page.title,
    description: page.description,
    alternates: {
      canonical: url,
      types:
        page.type === "article"
          ? { "text/markdown": markdownUrl(page.route) }
          : undefined,
    },
    openGraph: {
      type: page.type,
      siteName: appName,
      locale: "en_US",
      url,
      title: page.title,
      description: page.description,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: page.title,
      description: page.description,
      images: [image],
    },
  };
}

function plainText(markdown: string): string {
  return markdown.replaceAll("`", "");
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 3);
  const words = cut.slice(0, cut.lastIndexOf(" "));
  return `${words.replace(/[\s,:;.(-]+$/, "")}...`;
}

export function clipDescription(text: string): string {
  return clip(plainText(text), DESCRIPTION_MAX);
}

export function fitTitle(heading: string): string {
  const title = plainText(heading);
  const branded = `${title} | ${appName}`;
  if (branded.length <= TITLE_MAX) return branded;
  return clip(title, TITLE_MAX);
}
