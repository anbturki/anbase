"use client";

import { BORDER_WIDTH_CLASSES, cn, RING_WIDTH_CLASSES } from "@anbase/ui";
import { BookOpen, Maximize2, Minimize2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { FormDialogMaxWidth } from "./form-dialog";
import {
  SheetContent,
  SheetDescription,
  SheetRoot,
  type SheetSide,
  SheetTitle,
} from "./sheet";

/**
 * Max width per size preset, reusing `FormDialog`'s five-step scale rather
 * than a duplicate one - a resource sheet just needs roomier values than a
 * modal at the same steps. Only applies to a left/right side: Tailwind has
 * no named max-height scale to cap a top/bottom sheet the same way.
 */
const SIZE_CLASSES: Record<FormDialogMaxWidth, string> = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-xl",
  xl: "sm:max-w-3xl",
  "2xl": "sm:max-w-4xl",
};

const HORIZONTAL_SHEET_SIDES = new Set<SheetSide>(["left", "right"]);

/** Expanded, the panel reaches the opposite inset instead of taking a width
 *  of its own, so it grows inside the same frame it already sits in. */
const EXPANDED_WIDTH_CLASSES = "w-auto sm:max-w-none";

export interface ResourceSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side?: SheetSide;
  /** Sticky header rendered only when set - omit to let `children` supply
   *  their own header (e.g. a form with internal layout). */
  title?: ReactNode;
  description?: ReactNode;
  /** Max width across responsive breakpoints. Defaults to "xl", which fits
   *  the canonical create-form layout. */
  size?: FormDialogMaxWidth;
  /** Shows a "Docs" link in the header that opens in a new tab. */
  docsHref?: string;
  /** Offers the widen-to-full-width control in the header. On by default -
   *  a form long enough to need the room is the common case. */
  expandable?: boolean;
  /** The scrollable body. Owns its own padding and footer, if any - unlike
   *  `FormDialog`, this component renders no Cancel/Save footer of its own. */
  children: ReactNode;
}

/**
 * Generic slide-out shell for create/configure flows: inset a few px from
 * the viewport edges, a sticky header with title/description/docs link, an
 * expand-to-full-width toggle, and a scrollable body. Children own their own
 * internal layout - this is a container, not a form chrome.
 */
export function ResourceSheet({
  open,
  onOpenChange,
  side = "right",
  title,
  description,
  size = "xl",
  docsHref,
  expandable = true,
  children,
}: ResourceSheetProps) {
  const [expanded, setExpanded] = useState(false);
  const wide = expandable && expanded;
  const isHorizontal = HORIZONTAL_SHEET_SIDES.has(side);

  return (
    <SheetRoot open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={side}
        className={cn(
          "flex h-auto flex-col gap-0 overflow-hidden rounded-lg p-0 shadow-xl",
          BORDER_WIDTH_CLASSES.all,
          isHorizontal
            ? cn(
                "inset-y-4 w-full",
                side === "right" ? "right-4" : "left-4",
                SIZE_CLASSES[size],
              )
            : cn("inset-x-4", side === "top" ? "top-4" : "bottom-4"),
          wide &&
            (isHorizontal
              ? cn("inset-x-4", EXPANDED_WIDTH_CLASSES)
              : "inset-y-4"),
        )}
      >
        {expandable ? (
          <button
            type="button"
            onClick={() => setExpanded((current) => !current)}
            className={cn(
              "absolute top-4 right-10 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-hidden disabled:pointer-events-none",
              RING_WIDTH_CLASSES.focusVisible,
              "focus-visible:ring-ring",
            )}
          >
            {wide ? (
              <Minimize2 className="size-4" />
            ) : (
              <Maximize2 className="size-4" />
            )}
            <span className="sr-only">
              {wide ? "Collapse panel" : "Expand panel"}
            </span>
          </button>
        ) : null}
        {title ? (
          <div
            className={cn(
              "flex shrink-0 flex-col gap-0.5 px-5 py-3",
              BORDER_WIDTH_CLASSES.bottom,
              expandable ? "pr-16" : "pr-12",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <SheetTitle className="font-semibold text-base leading-tight">
                {title}
              </SheetTitle>
              {docsHref ? (
                <a
                  href={docsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1.5 text-muted-foreground text-xs hover:text-foreground"
                >
                  <BookOpen className="size-3.5" />
                  Docs
                </a>
              ) : null}
            </div>
            {description ? (
              <SheetDescription className="leading-snug">
                {description}
              </SheetDescription>
            ) : null}
          </div>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {children}
        </div>
      </SheetContent>
    </SheetRoot>
  );
}
