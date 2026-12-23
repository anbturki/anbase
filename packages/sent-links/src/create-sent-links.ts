import { SENT_LINK_FORWARD } from "./forward-modes";
import { movePath } from "./path-pattern";
import { moveLocation } from "./published-location";
import type {
  SentLink,
  SentLinks,
  SentLinkTable,
  SentLinkTarget,
} from "./sent-link";
import { validateSentLinkTable } from "./validate-table";

interface ForwardedLink extends SentLink {
  readonly internal: string;
}

function isForwarded(link: SentLink): link is ForwardedLink {
  return link.internal !== null;
}

function withPath(source: URL, path: string, origin: string): string {
  const target = new URL(path, origin);
  target.search = source.search;
  return target.toString();
}

/**
 * The URL helpers for one table of sent links, typed by its keys. The table is
 * checked here, so a bad entry fails at startup rather than on the first send.
 */
export function createSentLinks<const T extends SentLinkTable>(
  table: T,
): SentLinks<T> {
  validateSentLinkTable(table);
  const links: SentLinkTable = table;
  const forwarded = Object.values(links).filter(isForwarded);

  function sentLink(key: string): SentLink {
    const link = Object.hasOwn(links, key) ? links[key] : undefined;
    if (!link) {
      throw new Error(`No published path for sent link "${key}".`);
    }
    return link;
  }

  function publishedPath(pathname: string): string {
    for (const link of forwarded) {
      const path = movePath(pathname, link.internal, link.published);
      if (path !== null) return path;
    }
    return pathname;
  }

  function publishedUrl(
    key: string,
    internalUrl: string,
    origin: string,
  ): string {
    const link = sentLink(key);
    if (link.internal === null) {
      throw new Error(`Sent link "${key}" is a page; use pageUrl.`);
    }
    const source = new URL(internalUrl, origin);
    const path = movePath(source.pathname, link.internal, link.published);
    if (path === null) {
      throw new Error(
        `${source.pathname} is not sent link "${key}" (${link.internal}).`,
      );
    }
    return withPath(source, path, origin);
  }

  function pageUrl(key: string, origin: string): string {
    const link = sentLink(key);
    if (link.internal !== null) {
      throw new Error(`Sent link "${key}" is forwarded, not a page.`);
    }
    return new URL(link.published, origin).toString();
  }

  function targetFor(
    requestUrl: string,
    apiOrigin: string,
  ): SentLinkTarget | null {
    const source = new URL(requestUrl);
    for (const link of forwarded) {
      const path = movePath(source.pathname, link.published, link.internal);
      if (path === null) continue;
      return {
        internalUrl: withPath(source, path, apiOrigin),
        forward: link.forward ?? SENT_LINK_FORWARD.asRequested,
      };
    }
    return null;
  }

  function internalUrlFor(
    requestUrl: string,
    apiOrigin: string,
  ): string | null {
    return targetFor(requestUrl, apiOrigin)?.internalUrl ?? null;
  }

  function publishedLocation(
    location: string,
    apiOrigins: readonly string[],
    webOrigin: string,
    base: string = webOrigin,
  ): string {
    return moveLocation(location, {
      apiOrigins,
      webOrigin,
      base,
      publishedPath,
    });
  }

  return {
    table,
    publishedUrl,
    pageUrl,
    internalUrlFor,
    targetFor,
    publishedLocation,
  };
}
