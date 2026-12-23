const DELIMITER = "---";
const CLOSING_DELIMITER = `\n${DELIMITER}`;
const BYTE_ORDER_MARK = "\uFEFF";

export interface FrontMatterSplit {
  /** The raw block between the delimiters, unparsed; empty when there is none. */
  readonly matter: string;
  readonly body: string;
}

/**
 * Splits a leading `---` front-matter block from a Markdown file, with
 * gray-matter 4's boundaries: an unclosed block runs to the end of the file,
 * and one line break after the closing delimiter belongs to it.
 */
export function splitFrontMatter(raw: string): FrontMatterSplit {
  const text = raw.startsWith(BYTE_ORDER_MARK) ? raw.slice(1) : raw;
  const opensBlock =
    text.startsWith(DELIMITER) && text.charAt(DELIMITER.length) !== "-";
  if (!opensBlock) {
    return { matter: "", body: text };
  }
  const afterOpen = text.slice(DELIMITER.length);
  const closeIndex = afterOpen.indexOf(CLOSING_DELIMITER);
  if (closeIndex === -1) {
    return { matter: afterOpen, body: "" };
  }
  const rest = afterOpen.slice(closeIndex + CLOSING_DELIMITER.length);
  return {
    matter: afterOpen.slice(0, closeIndex),
    body: rest.replace(/^\r?\n?/, ""),
  };
}
