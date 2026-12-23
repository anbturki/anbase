import { isSentLinkForward, SENT_LINK_FORWARDS } from "./forward-modes";
import { paramNames, patternsOverlap } from "./path-pattern";
import type { SentLink, SentLinkTable } from "./sent-link";

const ROOT = "/";

function checkPath(key: string, side: string, path: string): void {
  if (!path.startsWith(ROOT)) {
    throw new Error(
      `Sent link "${key}": ${side} path "${path}" must start with "${ROOT}".`,
    );
  }
  const repeated = paramNames(path).find(
    (name, index, names) => names[index + 1] === name,
  );
  if (repeated !== undefined) {
    throw new Error(`Sent link "${key}": ${path} names ${repeated} twice.`);
  }
}

function sameParams(link: SentLink, internal: string): boolean {
  const published = paramNames(link.published);
  const forwarded = paramNames(internal);
  if (published.length !== forwarded.length) return false;
  return published.every((name, index) => name === forwarded[index]);
}

function checkForward(key: string, link: SentLink): void {
  if (link.forward === undefined) return;
  if (link.internal === null) {
    throw new Error(
      `Sent link "${key}" is a page, so it takes no forward mode; remove forward or give it an internal path.`,
    );
  }
  if (!isSentLinkForward(link.forward)) {
    throw new Error(
      `Sent link "${key}": forward must be one of ${SENT_LINK_FORWARDS.join(", ")}, not "${link.forward}".`,
    );
  }
}

function checkLink(key: string, link: SentLink): void {
  checkPath(key, "published", link.published);
  checkForward(key, link);
  if (link.internal === null) return;
  checkPath(key, "internal", link.internal);
  if (!sameParams(link, link.internal)) {
    throw new Error(
      `Sent link "${key}": ${link.published} and ${link.internal} must name the same :params.`,
    );
  }
}

function checkOverlap(table: SentLinkTable): void {
  const entries = Object.entries(table);
  for (const [index, [key, link]] of entries.entries()) {
    const clash = entries
      .slice(index + 1)
      .find(([, other]) => patternsOverlap(link.published, other.published));
    if (clash !== undefined) {
      const [otherKey, other] = clash;
      throw new Error(
        `Sent links "${key}" and "${otherKey}" publish overlapping paths ${link.published} and ${other.published}.`,
      );
    }
  }
}

/** Throws on the first entry that could not be served or mapped both ways. */
export function validateSentLinkTable(table: SentLinkTable): void {
  for (const [key, link] of Object.entries(table)) checkLink(key, link);
  checkOverlap(table);
}
