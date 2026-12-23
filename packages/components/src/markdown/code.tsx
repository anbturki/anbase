"use client";

import { cn } from "@anbase/ui";
import { type ComponentProps, type ReactNode, useContext } from "react";
import { type ExtraProps, useIsCodeFenceIncomplete } from "streamdown";
import { CodeBlock } from "../code-block";
import { MarkdownElementContext } from "./context";
import { hastText } from "./hast";

// The [data-prose] pre knobs, read on CodeBlock's parts. Each fallback is
// CodeBlock's own value and matches the pre rule in @anbase/ui's tokens.css.
export const MARKDOWN_CODE_BLOCK_PROSE_CLASSES = [
  "rounded-[var(--prose-pre-radius,var(--radius))]",
  "border-[length:var(--prose-pre-border-width,var(--border-width))]",
  "border-[color:var(--prose-pre-border-color,var(--border))]",
  "[direction:var(--prose-pre-direction,var(--prose-code-direction,ltr))]",
  "[unicode-bidi:isolate]",
  "text-start",
  "[&_[data-slot=content-surface]]:bg-[var(--prose-pre-bg,color-mix(in_oklab,var(--muted)_30%,transparent))]",
  "[&_[data-slot=content-surface]]:p-[var(--prose-pre-padding,0.75rem)]",
  "[&_[data-slot=content-surface]]:text-[length:var(--prose-pre-font-size,0.75rem)]",
  "[&_[data-slot=content-surface]]:leading-[var(--prose-pre-line-height,calc(1/0.75))]",
  "[&_[data-slot=content-surface]]:text-[color:var(--prose-pre-color,currentColor)]",
  "[&_[data-slot=content-surface]]:font-[family-name:var(--prose-code-font-family)]",
].join(" ");

// Only when the caller leaves `wrap` unset: an explicit prop beats the token.
export const MARKDOWN_CODE_BLOCK_WHITE_SPACE_CLASS =
  "[&_pre]:[white-space:var(--prose-pre-white-space,pre)]";

const LANGUAGE_CLASS = /(?:^|\s)language-(\S+)/;
const TRAILING_NEWLINE = /\n$/;

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return "";
}

export function MarkdownCodeBlock({
  node,
  className,
  children,
}: ComponentProps<"code"> & ExtraProps) {
  const { labels, codeBlockProps } = useContext(MarkdownElementContext);
  const incomplete = useIsCodeFenceIncomplete();
  const language = className?.match(LANGUAGE_CLASS)?.[1];
  const source = node === undefined ? textOf(children) : hastText(node);
  const showCopy = (codeBlockProps.showCopy ?? true) && !incomplete;
  const whiteSpace =
    codeBlockProps.wrap === undefined && MARKDOWN_CODE_BLOCK_WHITE_SPACE_CLASS;
  return (
    <CodeBlock
      data-prose-ignore=""
      {...codeBlockProps}
      className={cn(
        MARKDOWN_CODE_BLOCK_PROSE_CLASSES,
        whiteSpace,
        codeBlockProps.className,
      )}
      copyLabel={labels.copyCode}
      code={source.replace(TRAILING_NEWLINE, "")}
      language={language}
      showCopy={showCopy}
    />
  );
}

export function MarkdownInlineCode({
  node: _node,
  ...props
}: ComponentProps<"code"> & ExtraProps) {
  return <code {...props} />;
}
