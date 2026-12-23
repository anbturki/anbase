import { cn } from "@anbase/ui";
import type { ComponentProps } from "react";

export type InlineCodeProps = ComponentProps<"code">;

export function InlineCode({ className, ...props }: InlineCodeProps) {
  return (
    <code
      className={cn(
        "rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.875em]",
        className,
      )}
      {...props}
    />
  );
}
