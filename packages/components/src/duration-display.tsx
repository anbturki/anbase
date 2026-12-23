import { cn } from "@anbase/ui";
import { Timer } from "lucide-react";

export interface DurationDisplayProps {
  seconds: number | null | undefined;
  fallback?: string;
  className?: string;
}

function formatDuration(
  seconds: number | null | undefined,
  fallback: string,
): string {
  if (seconds === null || seconds === undefined) return fallback;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

export function DurationDisplay({
  seconds,
  fallback = "-",
  className,
}: DurationDisplayProps) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Timer className="size-3.5 text-primary-text/70" />
      <span className="text-muted-foreground text-sm">
        {formatDuration(seconds, fallback)}
      </span>
    </div>
  );
}
