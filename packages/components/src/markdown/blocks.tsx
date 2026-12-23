"use client";

import { type ComponentProps, useContext, useMemo } from "react";
import { Block, type BlockProps, type ExtraProps } from "streamdown";
import {
  MARKDOWN_DEEPEST_HEADING,
  MARKDOWN_HEADING_TAGS,
  type MarkdownHeadingTag,
} from "./constants";
import { MarkdownElementContext } from "./context";
import { Blocked } from "./link";
import {
  MarkdownTableNumberingProvider,
  useBlockTableNumbering,
  useTableNumber,
} from "./table-index";
import { detectMarkdownDirection } from "./text-direction";

export {
  MARKDOWN_CODE_BLOCK_PROSE_CLASSES,
  MARKDOWN_CODE_BLOCK_WHITE_SPACE_CLASS,
  MarkdownCodeBlock,
  MarkdownInlineCode,
} from "./code";

const LAST_HEADING_INDEX = MARKDOWN_HEADING_TAGS.length - 1;

function headingTag(level: number, offset: number): MarkdownHeadingTag {
  const shift = Number.isFinite(offset) ? Math.trunc(offset) : 0;
  const index = Math.min(Math.max(level + shift, 0), LAST_HEADING_INDEX);
  return MARKDOWN_HEADING_TAGS[index] ?? MARKDOWN_DEEPEST_HEADING;
}

// A transparent wrapper per streamed block; `[data-prose-block]` is the hook
// the prose spacing rules step through. Streamdown passes no `dir` under
// `auto` (see MarkdownBody), so the block reads its own letters.
export function MarkdownBlock({ dir, ...props }: BlockProps) {
  const numberTable = useBlockTableNumbering(props.index, props.content);
  const blockDir = useMemo(
    () => (dir === undefined ? detectMarkdownDirection(props.content) : dir),
    [dir, props.content],
  );
  return (
    <div data-prose-block="" dir={blockDir}>
      <MarkdownTableNumberingProvider value={numberTable}>
        <Block {...props} />
      </MarkdownTableNumberingProvider>
    </div>
  );
}

export function createHeading(level: number) {
  function MarkdownHeading({
    node: _node,
    ...props
  }: ComponentProps<"h1"> & ExtraProps) {
    const { headingOffset } = useContext(MarkdownElementContext);
    const Tag = headingTag(level, headingOffset);
    return <Tag {...props} />;
  }
  return MarkdownHeading;
}

export function MarkdownTable({
  node: _node,
  ...props
}: ComponentProps<"table"> & ExtraProps) {
  const { labels } = useContext(MarkdownElementContext);
  const index = useTableNumber();
  return (
    <section
      data-slot="markdown-table"
      aria-label={labels.table(index)}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard reachable (WCAG 2.1.1); its label names it.
      tabIndex={0}
      className="min-w-0 max-w-full overflow-x-auto"
    >
      <table {...props} />
    </section>
  );
}

export function MarkdownImage({
  node: _node,
  src,
  alt,
  ...props
}: ComponentProps<"img"> & ExtraProps) {
  const { blockedImages } = useContext(MarkdownElementContext);
  if (typeof src !== "string" || src === "") {
    const hasAlt = alt !== undefined && alt !== "";
    if (!hasAlt) return null;
    return <Blocked policy={blockedImages}>{alt}</Blocked>;
  }
  return (
    <img
      loading="lazy"
      decoding="async"
      {...props}
      src={src}
      alt={alt ?? ""}
      referrerPolicy="no-referrer"
    />
  );
}
