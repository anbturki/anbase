// Kept free of imports: the package build loads this file to write each
// tarball's llms.txt while sibling packages may be mid-build.

export interface DocSection {
  /** `<pageId>#<key>`: stable while the headings above it keep their text. */
  id: string;
  pageId: string;
  /** Dot-joined heading slugs, e.g. `upgrading.first-upgrade`. */
  key: string;
  /** The heading with its parents, e.g. `Upgrading > First upgrade`. */
  heading: string;
  level: number;
  /** Where the section's heading line starts in the page content. */
  offset: number;
  /** Where the next section starts, or the content's length. */
  end: number;
  /** The section's text without its heading line, trimmed. */
  content: string;
}

export interface SplitOptions {
  /** The deepest heading level that starts a section of its own. */
  maxLevel?: number;
}

export const DEFAULT_SECTION_MAX_LEVEL = 3;
export const SECTION_MIN_LEVEL = 2;
export const OVERVIEW_HEADING = "Overview";
export const OVERVIEW_KEY = "overview";
export const HEADING_PATH_SEPARATOR = " > ";
export const SECTION_KEY_SEPARATOR = ".";

const SLUG_MAX_LENGTH = 80;
const NON_SLUG_RUN = /[^a-z0-9]+/g;
const EDGE_HYPHENS = /^-+|-+$/g;
const EMPTY_SLUG = "section";
const ATX_HEADING_RE = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
const COMMENT_OPEN = "<!--";
const COMMENT_CLOSE = "-->";
/** Joins a repeated key to its count; `~` is a character no slug holds. */
const DUPLICATE_SEPARATOR = "~";

interface Heading {
  level: number;
  text: string;
  offset: number;
  bodyStart: number;
}

/** A block whose lines are never headings: fenced code or an HTML comment. */
type Opaque = { fence: string; length: number } | { comment: true };

function opens(line: string): Opaque | undefined {
  const marker = FENCE_RE.exec(line)?.[1];
  if (marker !== undefined) {
    return { fence: marker.charAt(0), length: marker.length };
  }
  const trimmed = line.trim();
  const unclosedComment =
    trimmed.startsWith(COMMENT_OPEN) && !trimmed.includes(COMMENT_CLOSE);
  return unclosedComment ? { comment: true } : undefined;
}

function closes(line: string, block: Opaque): boolean {
  if ("comment" in block) return line.includes(COMMENT_CLOSE);
  const marker = FENCE_RE.exec(line)?.[1];
  if (marker === undefined) return false;
  const onlyMarker = line.trim() === marker;
  return (
    onlyMarker &&
    marker.charAt(0) === block.fence &&
    marker.length >= block.length
  );
}

/** ATX headings outside fenced code and HTML comments, so `## x` in a code sample is not one. */
function findHeadings(content: string, maxLevel: number): Heading[] {
  const headings: Heading[] = [];
  let opaque: Opaque | undefined;
  let nextLine = 0;

  for (const line of content.split("\n")) {
    const lineStart = nextLine;
    nextLine += line.length + 1;

    if (opaque !== undefined) {
      if (closes(line, opaque)) opaque = undefined;
    } else {
      opaque = opens(line);
      const match = opaque === undefined ? ATX_HEADING_RE.exec(line) : null;
      const level = match?.[1]?.length ?? 0;
      const splits = level >= SECTION_MIN_LEVEL && level <= maxLevel;
      if (match && splits) {
        headings.push({
          level,
          text: (match[2] ?? "").trim(),
          offset: lineStart,
          bodyStart: Math.min(nextLine, content.length),
        });
      }
    }
  }

  return headings;
}

function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(NON_SLUG_RUN, "-")
    .slice(0, SLUG_MAX_LENGTH)
    .replace(EDGE_HYPHENS, "");
  return slug === "" ? EMPTY_SLUG : slug;
}

function uniqueKey(key: string, taken: Set<string>): string {
  let candidate = key;
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = `${key}${DUPLICATE_SEPARATOR}${suffix}`;
    suffix += 1;
  }
  taken.add(candidate);
  return candidate;
}

/**
 * Splits a page at its `##` headings and, down to `maxLevel`, the headings
 * under them. A nested section's heading carries its parents
 * (`Parent > Child`), so a search hit keeps its context. Empty sections (a
 * heading straight followed by a sub-heading) are dropped.
 */
export function splitSections(
  pageId: string,
  content: string,
  options: SplitOptions = {},
): DocSection[] {
  const maxLevel = options.maxLevel ?? DEFAULT_SECTION_MAX_LEVEL;
  const headings = findHeadings(content, maxLevel);
  const taken = new Set<string>();
  const sections: DocSection[] = [];

  const leadingEnd = headings[0]?.offset ?? content.length;
  const leading = content.slice(0, leadingEnd).trim();
  if (leading !== "") {
    const key = uniqueKey(OVERVIEW_KEY, taken);
    sections.push({
      id: `${pageId}#${key}`,
      pageId,
      key,
      heading: OVERVIEW_HEADING,
      level: SECTION_MIN_LEVEL,
      offset: 0,
      end: leadingEnd,
      content: leading,
    });
  }

  const ancestors: Heading[] = [];
  for (const [index, heading] of headings.entries()) {
    while (
      ancestors.length &&
      (ancestors.at(-1)?.level ?? 0) >= heading.level
    ) {
      ancestors.pop();
    }
    const path = [...ancestors, heading];
    ancestors.push(heading);

    const end = headings[index + 1]?.offset ?? content.length;
    const body = content.slice(heading.bodyStart, end).trim();
    if (body === "") continue;

    const slugs = path.map((part) => slugify(part.text));
    const key = uniqueKey(slugs.join(SECTION_KEY_SEPARATOR), taken);
    sections.push({
      id: `${pageId}#${key}`,
      pageId,
      key,
      heading: path.map((part) => part.text).join(HEADING_PATH_SEPARATOR),
      level: heading.level,
      offset: heading.offset,
      end,
      content: body,
    });
  }

  return sections;
}

/** 1-based line number of a character offset. */
export function lineAt(content: string, offset: number): number {
  return content.slice(0, offset).split("\n").length;
}
