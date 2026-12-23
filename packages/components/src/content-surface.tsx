import { BORDER_WIDTH_CLASSES, cn } from "@anbase/ui";
import type { ReactNode } from "react";

export const CONTENT_SURFACE_TONES = ["default", "muted"] as const;
export type ContentSurfaceTone = (typeof CONTENT_SURFACE_TONES)[number];

const TONE_CLASSES: Record<ContentSurfaceTone, string> = {
  default: "bg-card",
  muted: "bg-muted/30",
};

export function contentWrapClassName(wrap: boolean): string {
  if (wrap) return "whitespace-pre-wrap break-words";
  return "whitespace-pre";
}

export interface ContentSurfaceProps {
  tone?: ContentSurfaceTone;
  maxHeight?: string;
  wrap?: boolean;
  children: ReactNode;
  className?: string;
}

export function ContentSurface({
  tone = "default",
  maxHeight,
  wrap = false,
  children,
  className,
}: ContentSurfaceProps) {
  return (
    <div
      data-slot="content-surface"
      className={cn(
        `overflow-auto rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border p-3 font-mono text-xs`,
        TONE_CLASSES[tone],
        contentWrapClassName(wrap),
        className,
      )}
      style={{ maxHeight }}
    >
      {children}
    </div>
  );
}
