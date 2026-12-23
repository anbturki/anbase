"use client";

import { cn } from "@anbase/ui";
import {
  type ComponentProps,
  Fragment,
  type ReactNode,
  useMemo,
  useState,
} from "react";
import { CopyButton } from "./copy-button";
import {
  DEFAULT_JSON_CODE_BLOCK_LABELS,
  DEFAULT_JSON_MAX_HEIGHT_CLASS,
  DEFAULT_JSON_MAX_RENDERED_LINES,
  DEFAULT_JSON_OVERFLOW,
  DEFAULT_JSON_REVEAL,
  DEFAULT_JSON_ROUNDED,
  DEFAULT_JSON_TRUNCATE_INDICATOR,
  type JsonCodeBlockLabels,
  type JsonOverflowMode,
  type JsonRevealOptions,
  type JsonTruncateOptions,
  type ResolvedJsonReveal,
} from "./json-code-block-options";
import { JSON_ELLIPSIS, JsonValueReveal } from "./json-value-reveal";
import {
  JSON_TOKEN_COLOR,
  type JsonLine,
  type JsonSpan,
  jsonLines,
} from "./lib/json-highlight";
import {
  formatJsonPath,
  jsonLinePaths,
  matchesJsonPath,
} from "./lib/json-paths";
import { shortenJsonString } from "./lib/json-truncate";
import { type Rounded, roundedClassName } from "./lib/variants";

const OVERFLOW_CLASSES: Record<
  JsonOverflowMode,
  { grid: string; line: string }
> = {
  wrap: { grid: "", line: "whitespace-pre-wrap" },
  scroll: { grid: "w-max min-w-full", line: "whitespace-pre" },
};

const SCROLLER_CLASSES = {
  defaultCap: DEFAULT_JSON_MAX_HEIGHT_CLASS,
  fill: "min-h-0 flex-1",
  base: "overflow-auto p-3",
} as const;

export interface JsonCodeBlockProps
  extends Omit<ComponentProps<"div">, "children" | "dangerouslySetInnerHTML"> {
  value: unknown;
  /** `wrap` breaks long lines; `scroll` keeps each line whole and scrolls sideways. */
  overflow?: JsonOverflowMode;
  /** Shortens long string values in place. Off unless set. */
  truncate?: JsonTruncateOptions | false;
  /** How a shortened value is shown whole. Read only when `truncate` is set. */
  reveal?: JsonRevealOptions;
  /** Accessible names and button copy; each key falls back to its default. */
  labels?: Partial<JsonCodeBlockLabels>;
  /**
   * Tallest the scroller grows before it scrolls, as a CSS length;
   * `DEFAULT_JSON_MAX_HEIGHT` when unset. `"none"` lets it fill a flex column root instead.
   */
  maxHeight?: string;
  /**
   * Gives the scroller `min-h-0 flex-1` so it fills a flex column root. Defaults to
   * whether `maxHeight` is set; `false` keeps a `maxHeight` cap without filling.
   */
  fill?: boolean;
  /** Rows drawn before the rest is cut behind a footer; rounded down, never below 0. */
  maxRenderedLines?: number;
  /** Corner radius of the root, on the shared radius scale. */
  rounded?: Rounded;
  /** Merged onto the scrolling element (padding `p-3` by default). */
  scrollerClassName?: string;
  /** Merged onto the footer shown past `maxRenderedLines` (`px-3 py-2` by default). */
  footerClassName?: string;
  /** Merged onto the copy button (`absolute top-2 right-2` by default). */
  copyButtonClassName?: string;
}

interface ShortenedValue {
  spanKey: number;
  head: string;
  full: string;
  encoded: string;
  path: string;
}

export function JsonCodeBlock({
  value,
  className,
  overflow = DEFAULT_JSON_OVERFLOW,
  truncate = false,
  reveal,
  labels,
  maxHeight,
  fill,
  maxRenderedLines = DEFAULT_JSON_MAX_RENDERED_LINES,
  rounded = DEFAULT_JSON_ROUNDED,
  scrollerClassName,
  footerClassName,
  copyButtonClassName,
  ...props
}: JsonCodeBlockProps) {
  const text =
    value === null || value === undefined
      ? "null"
      : JSON.stringify(value, null, 2);
  const lines = useMemo(() => jsonLines(text), [text]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(
    () => new Set(),
  );
  const [expandedValues, setExpandedValues] = useState<ReadonlySet<number>>(
    () => new Set(),
  );

  const renderedLines = Math.min(
    lines.length,
    clampRenderedLines(maxRenderedLines),
  );
  const truncated = lines.length > renderedLines;
  const visible = useVisibleLines(lines, collapsed, renderedLines);
  const shortened = useShortenedValues(lines, truncate);
  const resolvedLabels = resolveLabels(labels);
  const resolvedReveal = resolveReveal(reveal);
  const overflowClasses = OVERFLOW_CLASSES[overflow];
  const sized = maxHeight !== undefined;
  const fills = fill ?? sized;

  const toggle = (index: number) =>
    setCollapsed((current) => flip(current, index));
  const toggleValue = (index: number) =>
    setExpandedValues((current) => flip(current, index));

  const valueNode = (index: number): ReactNode => {
    const entry = shortened.get(index);
    if (!entry || !truncate) return undefined;
    return (
      <JsonValueReveal
        head={entry.head}
        full={entry.full}
        encoded={entry.encoded}
        path={entry.path}
        indicator={truncate.indicator ?? DEFAULT_JSON_TRUNCATE_INDICATOR}
        icon={truncate.icon}
        reveal={resolvedReveal}
        labels={resolvedLabels}
        expanded={expandedValues.has(index)}
        onToggle={() => toggleValue(index)}
      />
    );
  };

  return (
    <div
      className={cn(
        "relative",
        roundedClassName(rounded),
        "border border-border bg-muted/30 font-mono text-xs",
        className,
      )}
      {...props}
    >
      <CopyButton
        text={text}
        iconOnly
        label={resolvedLabels.copy}
        copiedLabel={resolvedLabels.copied}
        className={cn("absolute top-2 right-2", copyButtonClassName)}
      />
      <div
        className={cn(
          !sized && SCROLLER_CLASSES.defaultCap,
          fills && SCROLLER_CLASSES.fill,
          SCROLLER_CLASSES.base,
          scrollerClassName,
        )}
        style={sized ? { maxHeight } : undefined}
      >
        <div
          className={cn(
            "grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5",
            overflowClasses.grid,
          )}
        >
          {visible.map((index) => {
            const line = lines[index];
            if (!line) return null;
            return (
              <Row
                key={index}
                number={index + 1}
                line={line}
                lineClassName={overflowClasses.line}
                labels={resolvedLabels}
                closer={closerFor(line, lines, collapsed.has(index))}
                collapsed={collapsed.has(index)}
                onToggle={
                  line.closesAt != null ? () => toggle(index) : undefined
                }
                valueSpanKey={shortened.get(index)?.spanKey}
                value={valueNode(index)}
              />
            );
          })}
        </div>
      </div>
      {truncated && (
        <div
          className={cn(
            "border-border border-t px-3 py-2 text-muted-foreground",
            footerClassName,
          )}
        >
          {resolvedLabels.moreLines(lines.length - renderedLines)}
        </div>
      )}
    </div>
  );
}

function clampRenderedLines(limit: number): number {
  if (Number.isNaN(limit)) return DEFAULT_JSON_MAX_RENDERED_LINES;
  return Math.max(0, Math.floor(limit));
}

function resolveLabels(
  labels: Partial<JsonCodeBlockLabels> = {},
): JsonCodeBlockLabels {
  return {
    copy: labels.copy ?? DEFAULT_JSON_CODE_BLOCK_LABELS.copy,
    copied: labels.copied,
    reveal: labels.reveal ?? DEFAULT_JSON_CODE_BLOCK_LABELS.reveal,
    collapse: labels.collapse ?? DEFAULT_JSON_CODE_BLOCK_LABELS.collapse,
    copyValue: labels.copyValue ?? DEFAULT_JSON_CODE_BLOCK_LABELS.copyValue,
    expandLine: labels.expandLine ?? DEFAULT_JSON_CODE_BLOCK_LABELS.expandLine,
    collapseLine:
      labels.collapseLine ?? DEFAULT_JSON_CODE_BLOCK_LABELS.collapseLine,
    moreLines: labels.moreLines ?? DEFAULT_JSON_CODE_BLOCK_LABELS.moreLines,
  };
}

function resolveReveal(reveal: JsonRevealOptions = {}): ResolvedJsonReveal {
  return {
    ...reveal,
    trigger: reveal.trigger ?? DEFAULT_JSON_REVEAL.trigger,
    surface: reveal.surface ?? DEFAULT_JSON_REVEAL.surface,
    maxHeight: reveal.maxHeight ?? DEFAULT_JSON_REVEAL.maxHeight,
    copyValue: reveal.copyValue ?? DEFAULT_JSON_REVEAL.copyValue,
    delay: reveal.delay ?? DEFAULT_JSON_REVEAL.delay,
    closeDelay: reveal.closeDelay ?? DEFAULT_JSON_REVEAL.closeDelay,
  };
}

function flip(
  current: ReadonlySet<number>,
  index: number,
): ReadonlySet<number> {
  const next = new Set(current);
  if (!next.delete(index)) next.add(index);
  return next;
}

// Keyed on the limits rather than the options object, which a caller usually
// writes inline and so changes identity on every render.
function useShortenedValues(
  lines: JsonLine[],
  truncate: JsonTruncateOptions | false,
): ReadonlyMap<number, ShortenedValue> {
  const enabled = truncate !== false;
  const maxLength = enabled ? truncate.maxLength : undefined;
  const maxLines = enabled ? truncate.maxLines : undefined;
  const patterns = enabled ? truncate.paths : undefined;
  const patternsKey = patterns?.join("\n");

  // biome-ignore lint/correctness/useExhaustiveDependencies: patternsKey stands in for patterns
  return useMemo(() => {
    const found = new Map<number, ShortenedValue>();
    if (!enabled) return found;

    const paths = jsonLinePaths(lines);
    for (const [index, line] of lines.entries()) {
      const segments = paths[index];
      const span = line.spans.find((candidate) => candidate.kind === "str");
      if (!segments || !span) continue;
      if (patterns && !matchesJsonPath(segments, patterns)) continue;

      const short = shortenJsonString(span.text, { maxLength, maxLines });
      if (!short) continue;
      found.set(index, {
        spanKey: span.key,
        head: short.head,
        full: short.full,
        encoded: span.text,
        path: formatJsonPath(segments),
      });
    }
    return found;
  }, [lines, enabled, maxLength, maxLines, patternsKey]);
}

// Drops the rows inside a collapsed block. Ranges nest, so a line hidden by
// an outer fold must stay hidden even when the inner one is open.
function useVisibleLines(
  lines: JsonLine[],
  collapsed: ReadonlySet<number>,
  limit: number,
): number[] {
  return useMemo(() => {
    const visible: number[] = [];

    for (let i = 0; i < limit; i++) {
      visible.push(i);
      const closesAt = lines[i]?.closesAt;
      if (collapsed.has(i) && closesAt != null) i = closesAt;
    }
    return visible;
  }, [lines, collapsed, limit]);
}

// A folded line borrows the bracket of the line that closes it, so what is
// left still reads as balanced JSON rather than as a dangling opening brace.
function closerFor(
  line: JsonLine,
  lines: JsonLine[],
  collapsed: boolean,
): JsonSpan[] {
  if (!collapsed || line.closesAt == null) return [];
  return lines[line.closesAt]?.spans ?? [];
}

function Row({
  number,
  line,
  lineClassName,
  labels,
  closer,
  collapsed,
  onToggle,
  valueSpanKey,
  value,
}: {
  number: number;
  line: JsonLine;
  lineClassName: string;
  labels: JsonCodeBlockLabels;
  closer: JsonSpan[];
  collapsed: boolean;
  onToggle?: () => void;
  valueSpanKey?: number;
  value?: ReactNode;
}) {
  return (
    <>
      <span className="select-none text-right text-muted-foreground">
        {number}
      </span>
      <span className={cn("flex min-w-0 items-start", lineClassName)}>
        <span className="mr-1 inline-flex w-3.5 shrink-0 justify-center">
          {onToggle && (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground"
              aria-label={
                collapsed
                  ? labels.expandLine(number)
                  : labels.collapseLine(number)
              }
              aria-expanded={!collapsed}
              onClick={onToggle}
            >
              {collapsed ? "+" : "-"}
            </button>
          )}
        </span>
        {Array.from({ length: line.indent }, (_, depth) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: static per-line indent depth, never reordered
            key={depth}
            className="inline-block w-3 shrink-0 border-border/50 border-l"
          />
        ))}
        <Spans
          spans={line.spans}
          replaceKey={valueSpanKey}
          replacement={value}
        />
        {collapsed && (
          <>
            <span className="text-muted-foreground">{JSON_ELLIPSIS}</span>
            <Spans spans={closer} />
          </>
        )}
      </span>
    </>
  );
}

function Spans({
  spans,
  replaceKey,
  replacement,
}: {
  spans: JsonSpan[];
  replaceKey?: number;
  replacement?: ReactNode;
}) {
  return (
    <>
      {spans.map((span) =>
        span.key === replaceKey ? (
          <Fragment key={span.key}>{replacement}</Fragment>
        ) : (
          <span
            key={span.key}
            style={{
              color: JSON_TOKEN_COLOR[span.kind],
              fontWeight: span.kind === "bool" ? 500 : undefined,
              fontStyle: span.kind === "null" ? "italic" : undefined,
            }}
          >
            {span.text}
          </span>
        ),
      )}
    </>
  );
}
