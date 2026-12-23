import { cn } from "@anbase/ui";
import { Clock } from "lucide-react";
import { formatRelativeTime } from "./lib/relative-time";

export interface DateDisplayProps {
  date: Date | string | null | undefined;
  fallback?: string;
  className?: string;
}

export function DateDisplay({
  date,
  fallback = "-",
  className,
}: DateDisplayProps) {
  const parsed = date ? new Date(date) : null;
  const formatted =
    parsed && !Number.isNaN(parsed.getTime())
      ? formatRelativeTime(parsed)
      : fallback;

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Clock className="size-3.5 text-primary-text/70" />
      <span className="text-muted-foreground text-sm" suppressHydrationWarning>
        {formatted}
      </span>
    </div>
  );
}
