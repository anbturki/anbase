import { cn } from "@anbase/ui";
import type { ReactNode } from "react";

export interface MeterProps {
  label: string;
  /** Clamped to [0, 1]. */
  fraction: number;
  value: ReactNode;
  title?: string;
  /** Overrides the fill color (defaults to `--primary`) - useful when a caller has several distinct series and wants each row's color to stay consistent with the same series elsewhere on the page. */
  color?: string;
  /** Renders before the label, e.g. a small per-row identity mark. */
  icon?: ReactNode;
  className?: string;
}

/** A labeled proportional meter row: label, filled bar, right-aligned value. */
export function Meter({
  label,
  fraction,
  value,
  title,
  color,
  icon,
  className,
}: MeterProps) {
  const width = `${Math.min(1, Math.max(0, fraction)) * 100}%`;

  return (
    <div className={cn("flex items-center gap-3 text-sm", className)}>
      <span
        className="flex w-32 shrink-0 items-center gap-1.5 truncate"
        title={title ?? label}
      >
        {icon}
        {label}
      </span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full rounded-full bg-primary"
          style={{ width, backgroundColor: color }}
        />
      </span>
      <span className="w-16 shrink-0 text-right text-muted-foreground text-xs">
        {value}
      </span>
    </div>
  );
}
