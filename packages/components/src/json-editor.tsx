"use client";

import { cn } from "@anbase/ui";
import { type UIEvent, useMemo, useRef } from "react";
import { JSON_TOKEN_COLOR, tokenizeJson } from "./lib/json-highlight";

const DEFAULT_MIN_ROWS = 6;

// Both layers must lay text out identically or the caret drifts off the
// highlighted glyphs, so they share one class list; the stable scrollbar
// gutter keeps the textarea's scrollbar from narrowing only one of them.
const LAYER_CLASSES =
  "m-0 w-full border-0 p-3 font-mono text-xs leading-5 whitespace-pre-wrap break-words [scrollbar-gutter:stable] [tab-size:2]";

export interface JsonEditorProps {
  value: string;
  onChange?: (next: string) => void;
  readOnly?: boolean;
  invalid?: boolean;
  minRows?: number;
  "aria-label"?: string;
  className?: string;
}

export function JsonEditor({
  value,
  onChange,
  readOnly,
  invalid = false,
  minRows = DEFAULT_MIN_ROWS,
  "aria-label": ariaLabel,
  className,
}: JsonEditorProps) {
  const highlightRef = useRef<HTMLPreElement>(null);
  const spans = useHighlightedSpans(value);
  const isReadOnly = readOnly ?? onChange === undefined;

  const syncScroll = (event: UIEvent<HTMLTextAreaElement>) => {
    const highlight = highlightRef.current;
    if (!highlight) return;
    highlight.scrollTop = event.currentTarget.scrollTop;
    highlight.scrollLeft = event.currentTarget.scrollLeft;
  };

  return (
    <div
      className={cn(
        "relative rounded-lg border bg-muted/30 focus-within:border-ring",
        invalid ? "border-destructive" : "border-border",
        className,
      )}
    >
      <pre
        ref={highlightRef}
        aria-hidden="true"
        className={cn(
          LAYER_CLASSES,
          "pointer-events-none absolute inset-0 overflow-hidden",
        )}
      >
        {spans.map((span) => (
          <span
            key={span.offset}
            style={{ color: JSON_TOKEN_COLOR[span.kind] }}
          >
            {span.text}
          </span>
        ))}
        {value.endsWith("\n") && " "}
      </pre>
      <textarea
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
        onScroll={syncScroll}
        readOnly={isReadOnly}
        rows={minRows}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        className={cn(
          LAYER_CLASSES,
          "relative block resize-y overflow-auto bg-transparent text-transparent caret-foreground outline-hidden selection:bg-primary/25",
        )}
      />
    </div>
  );
}

function useHighlightedSpans(value: string) {
  return useMemo(() => {
    let offset = 0;
    return tokenizeJson(value).map((token) => {
      const span = { ...token, offset };
      offset += token.text.length;
      return span;
    });
  }, [value]);
}
