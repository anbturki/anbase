"use client";

import { type ReactNode, useMemo, useState } from "react";
import { Streamdown } from "streamdown";
import {
  createMarkdownLimitsScanner,
  type MarkdownLimits,
  resolveMarkdownLimits,
} from "../markdown-limits";
import { MarkdownBlock } from "./blocks";
import { MARKDOWN_AUTO_DIRECTION, type MarkdownDirection } from "./constants";
import { type MarkdownElementConfig, MarkdownElementContext } from "./context";
import { MarkdownPlainText } from "./plain-text";
import {
  createTableRegistry,
  MarkdownTableRegistryContext,
} from "./table-index";
import type { MarkdownPipeline } from "./use-pipeline";
import { useShallowStable } from "./use-stable";

// Streamdown's root always carries `whitespace-normal`, which a
// `display: contents` element still passes down to its children; inheriting
// (important, since both classes stay) keeps the bubble's own white-space.
const STREAMDOWN_ROOT_CLASS = "contents [white-space:inherit]!";

// Streamdown's own `auto` detection is quadratic on unmatched `[`, so it gets
// no `dir` and MarkdownBlock detects each block's direction in linear time.
function streamdownDirection(dir: MarkdownDirection) {
  if (dir === MARKDOWN_AUTO_DIRECTION) return undefined;
  return dir;
}

export interface MarkdownBodyProps {
  text: string;
  streaming: boolean;
  dir: MarkdownDirection;
  pipeline: MarkdownPipeline;
  elementConfig: MarkdownElementConfig;
  limits: Partial<MarkdownLimits> | false;
  renderFallback?: (text: string) => ReactNode;
}

// One scanner per limits: a streamed reply only grows, so each render reads
// just the lines added since the last one.
function useExceedsLimits(
  text: string,
  limits: Partial<MarkdownLimits> | false,
): boolean {
  const stable = useShallowStable(limits);
  const scanner = useMemo(() => {
    if (stable === false) return null;
    return createMarkdownLimitsScanner(resolveMarkdownLimits(stable));
  }, [stable]);
  return scanner?.(text) ?? false;
}

// Render it with the pipeline's key: streamdown's memo ignores plugin and
// component changes, and a remount must also restart table numbering.
export function MarkdownBody({
  text,
  streaming,
  dir,
  pipeline,
  elementConfig,
  limits,
  renderFallback,
}: MarkdownBodyProps) {
  const [tables] = useState(createTableRegistry);
  const overLimit = useExceedsLimits(text, limits);
  const healing = streaming && pipeline.remend !== undefined;
  if (overLimit && renderFallback) return renderFallback(text);
  if (overLimit) return <MarkdownPlainText text={text} dir={dir} />;
  return (
    <MarkdownElementContext.Provider value={elementConfig}>
      <MarkdownTableRegistryContext.Provider value={tables}>
        <Streamdown
          className={STREAMDOWN_ROOT_CLASS}
          mode="streaming"
          isAnimating={streaming}
          parseIncompleteMarkdown={healing}
          dir={streamdownDirection(dir)}
          BlockComponent={MarkdownBlock}
          {...pipeline}
        >
          {text}
        </Streamdown>
      </MarkdownTableRegistryContext.Provider>
    </MarkdownElementContext.Provider>
  );
}
