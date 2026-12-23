import { cn } from "@anbase/ui";
import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

export interface ErrorStateProps {
  title: string;
  /** Preformatted message; takes priority over deriving one from `error`. */
  description?: ReactNode;
  /** Used to derive a message when `description` isn't given - `error.message` for an `Error`, a generic fallback otherwise. */
  error?: unknown;
  className?: string;
}

/** Fills its parent rather than a fixed height - see `EmptyState`'s note. */
export function ErrorState({
  title,
  description,
  error,
  className,
}: ErrorStateProps) {
  const message =
    description ??
    (error instanceof Error ? error.message : "Something went wrong.");

  return (
    <div
      className={cn(
        "flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-8 text-center",
        className,
      )}
    >
      <CircleAlert className="size-6 text-destructive" />
      <p className="font-medium text-destructive text-sm">{title}</p>
      <p className="text-muted-foreground text-xs">{message}</p>
    </div>
  );
}
