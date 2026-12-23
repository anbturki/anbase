import { cn } from "@anbase/ui";
import type { HTMLAttributes } from "react";

export type RowTitleProps = HTMLAttributes<HTMLSpanElement>;

export function RowTitle({ className, ...props }: RowTitleProps) {
  return (
    <span
      className={cn("min-w-0 flex-1 truncate font-medium", className)}
      {...props}
    />
  );
}
