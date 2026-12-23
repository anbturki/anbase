import { cn } from "@anbase/ui";
import type { ComponentType, ReactNode } from "react";

export interface TimelineProps {
  children: ReactNode;
  className?: string;
}

export function Timeline({ children, className }: TimelineProps) {
  return <ol className={cn("flex flex-col", className)}>{children}</ol>;
}

export interface TimelineItemProps {
  glyph: ComponentType<{ className?: string }>;
  tone?: string;
  spin?: boolean;
  title: ReactNode;
  badge?: ReactNode;
  at?: ReactNode;
  note?: ReactNode;
  className?: string;
}

export function TimelineItem({
  glyph: Glyph,
  tone = "bg-muted text-muted-foreground",
  spin = false,
  title,
  badge,
  at,
  note,
  className,
}: TimelineItemProps) {
  return (
    <li className={cn("group relative flex gap-3 pb-4 last:pb-0", className)}>
      <span
        aria-hidden="true"
        data-slot="timeline-connector"
        className="absolute top-6 bottom-0 left-3 w-px -translate-x-1/2 bg-border group-last:hidden"
      />
      <span
        aria-hidden="true"
        data-slot="timeline-glyph"
        className={cn(
          "relative flex size-6 shrink-0 items-center justify-center rounded-full",
          tone,
        )}
      >
        <Glyph
          className={cn(
            "size-3.5",
            spin && "animate-spin motion-reduce:animate-none",
          )}
        />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-sm">{title}</span>
          {badge}
          {at && (
            <span className="ml-auto shrink-0 text-muted-foreground text-xs">
              {at}
            </span>
          )}
        </div>
        {note && <p className="text-muted-foreground text-xs">{note}</p>}
      </div>
    </li>
  );
}
