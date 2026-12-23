"use client";

import { BORDER_WIDTH_CLASSES, cn } from "@anbase/ui";
import type { ComponentProps, ReactNode } from "react";
import { ContentSurface, contentWrapClassName } from "./content-surface";
import { CopyButton } from "./copy-button";

export const DEFAULT_CODE_BLOCK_COPY_LABEL = "Copy code";

export interface CodeBlockProps
  extends Omit<ComponentProps<"div">, "children"> {
  code: string;
  language?: string;
  filename?: ReactNode;
  showCopy?: boolean;
  copyLabel?: string;
  maxHeight?: string;
  wrap?: boolean;
  headerClassName?: string;
}

export function CodeBlock({
  code,
  language,
  filename,
  showCopy = true,
  copyLabel = DEFAULT_CODE_BLOCK_COPY_LABEL,
  maxHeight,
  wrap = false,
  className,
  headerClassName,
  ...props
}: CodeBlockProps) {
  const hasHeader = filename != null;
  const copy = showCopy && (
    <CopyButton
      text={code}
      iconOnly
      size="icon-sm"
      label={copyLabel}
      className={cn(!hasHeader && "absolute top-2 right-2")}
    />
  );

  return (
    <div
      className={cn(
        `relative overflow-hidden rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border`,
        className,
      )}
      {...props}
    >
      {hasHeader && (
        <div
          data-slot="code-block-header"
          className={cn(
            `flex items-center justify-between gap-2 ${BORDER_WIDTH_CLASSES.bottom} border-border bg-muted/50 px-3 py-1 text-muted-foreground text-xs`,
            headerClassName,
          )}
        >
          <span className="min-w-0 truncate font-mono">{filename}</span>
          {copy}
        </div>
      )}
      <ContentSurface
        tone="muted"
        maxHeight={maxHeight}
        wrap={wrap}
        className="rounded-none border-0"
      >
        <pre className={cn("m-0 font-[inherit]", contentWrapClassName(wrap))}>
          <code data-language={language}>{code}</code>
        </pre>
      </ContentSurface>
      {!hasHeader && copy}
    </div>
  );
}
