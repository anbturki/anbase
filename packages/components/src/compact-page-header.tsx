"use client";

import { cn } from "@anbase/ui";
import { ArrowLeft } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { Button } from "./button";

export const COMPACT_PAGE_HEADER_SIZES = ["default", "comfortable"] as const;
export type CompactPageHeaderSize = (typeof COMPACT_PAGE_HEADER_SIZES)[number];

export const HEADER_TITLE_ELEMENTS = ["h1", "h2", "h3", "span"] as const;
export type HeaderTitleElement = (typeof HEADER_TITLE_ELEMENTS)[number];

const SIZE_CLASSES: Record<
  CompactPageHeaderSize,
  { header: string; title: string; meta: string }
> = {
  default: {
    header: "flex h-8 items-center gap-2 text-sm",
    title: "shrink-0 truncate font-semibold",
    meta: "flex min-w-0 flex-1 items-center gap-2",
  },
  comfortable: {
    header: "flex min-h-8 flex-wrap items-center gap-2 text-sm",
    title: "min-w-0 break-words font-semibold",
    meta: "flex min-w-0 flex-1 flex-wrap items-center gap-2",
  },
};

export interface CompactPageHeaderBack {
  href: string;
  /** aria-label for the icon button. Defaults to "Back". */
  label?: string;
}

export interface CompactPageHeaderProps {
  /** Back-to-parent action rendered as a leading icon link. */
  back?: CompactPageHeaderBack;
  /** Primary identifier for the page. */
  title: ReactNode;
  /** Secondary at-a-glance facts shown to the right of the title, separated by vertical pipes. */
  meta?: readonly ReactNode[];
  /** Right-aligned action slot. */
  trailing?: ReactNode;
  /**
   * Sticks to the top of the nearest scrollable ancestor with a solid
   * backdrop so scrolled content doesn't bleed through. The scroll
   * container's own top padding should stay small/zero when using this,
   * since the header only extends its background horizontally.
   */
  sticky?: boolean;
  /** `comfortable` lets a long title or meta list wrap onto more rows instead of clipping at one. */
  size?: CompactPageHeaderSize;
  titleAs?: HeaderTitleElement;
  className?: string;
}

/**
 * Single-row, low-chrome header for a detail page where vertical space is
 * precious and the at-a-glance facts (status, timestamp, id) read inline
 * with the title rather than stacked beneath a large heading. Pair with
 * `PageHeader` for list pages that want the larger heading + description.
 */
export function CompactPageHeader({
  back,
  title,
  meta = [],
  trailing,
  sticky = false,
  size = "default",
  titleAs: Title = "h1",
  className,
}: CompactPageHeaderProps) {
  const classes = SIZE_CLASSES[size];
  return (
    <header
      className={cn(
        classes.header,
        sticky &&
          "sticky top-0 z-10 -mx-6 border-border border-b bg-background/95 px-6 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80",
        className,
      )}
    >
      {back ? (
        <Button
          variant="ghost"
          size="icon"
          asChild
          className="size-7 shrink-0"
          aria-label={back.label ?? "Back"}
        >
          <a href={back.href}>
            <ArrowLeft className="size-4" />
          </a>
        </Button>
      ) : null}
      <Title className={classes.title}>{title}</Title>
      {meta.length > 0 ? (
        <div className={classes.meta}>
          {meta.map((item, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: positional cells, never reordered
            <Fragment key={index}>
              <span className="text-muted-foreground/40" aria-hidden="true">
                |
              </span>
              {item}
            </Fragment>
          ))}
        </div>
      ) : null}
      {trailing ? (
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {trailing}
        </div>
      ) : null}
    </header>
  );
}
