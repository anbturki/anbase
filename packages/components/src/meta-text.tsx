import { cn } from "@anbase/ui";
import type { HTMLAttributes } from "react";

export type MetaTextProps = HTMLAttributes<HTMLSpanElement>;

export function MetaText({ className, ...props }: MetaTextProps) {
  return (
    <span
      className={cn(
        "font-mono text-muted-foreground text-xs tabular-nums",
        className,
      )}
      {...props}
    />
  );
}
