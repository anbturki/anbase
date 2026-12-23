import { cn } from "@anbase/ui";
import type { ComponentProps } from "react";
import type { MarkdownDirection } from "./constants";
import { resolveMarkdownDirection } from "./text-direction";

const LINE_ENDINGS = /\r\n?/g;
const BLANK_LINES = /\n\s*\n/;
// Keeps the text's own line breaks and runs of spaces.
const PLAIN_TEXT_CLASS = "whitespace-pre-wrap";

export interface MarkdownPlainTextProps
  extends Omit<ComponentProps<"div">, "children" | "dir" | "className"> {
  text: string;
  dir?: MarkdownDirection;
  /** Merged onto every paragraph. */
  className?: string;
}

// Markdown shown as its own characters, one paragraph per blank-line block:
// nothing in it is read as syntax, so no link or image can come out of it.
// The wrapper is the transparent `[data-prose-block]` a rendered block uses,
// so props land once and prose spacing holds. Under pre-wrap a lone CR shows
// as a space, hence the line-ending normalisation.
export function MarkdownPlainText({
  text,
  dir,
  className,
  ...props
}: MarkdownPlainTextProps) {
  const blocks = text
    .replace(LINE_ENDINGS, "\n")
    .split(BLANK_LINES)
    .filter((block) => block.trim() !== "");
  return (
    <div data-prose-block="" {...props}>
      {blocks.map((block, index) => (
        <p
          // biome-ignore lint/suspicious/noArrayIndexKey: positional blocks of one text, recomputed wholesale on change
          key={index}
          dir={
            dir === undefined ? undefined : resolveMarkdownDirection(block, dir)
          }
          className={cn(PLAIN_TEXT_CLASS, className)}
        >
          {block}
        </p>
      ))}
    </div>
  );
}
