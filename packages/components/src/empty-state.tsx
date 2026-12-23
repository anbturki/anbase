import { cn } from "@anbase/ui";
import type { ComponentType, ReactNode } from "react";

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  /** Rendered in place of `icon` when given, for a custom SVG, image, or snippet. */
  illustration?: ReactNode;
  action?: ReactNode;
  /** Secondary note below the action, e.g. a hint about a related location. */
  footer?: ReactNode;
  className?: string;
}

/**
 * Fills its parent rather than a fixed height, per this repo's dynamic-layout
 * rule - give it `h-full` (or a `flex-1` flex parent) from the container that
 * actually knows the available space, e.g. a table's empty body or a Card.
 */
export function EmptyState({
  title,
  description,
  icon: Icon,
  illustration,
  action,
  footer,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex h-full min-h-48 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border p-8 text-center",
        className,
      )}
    >
      <EmptyStateVisual icon={Icon} illustration={illustration} />
      <p className="font-medium text-sm">{title}</p>
      {description ? (
        <p className="max-w-sm text-muted-foreground text-xs">{description}</p>
      ) : null}
      {action ? <div className="mt-3">{action}</div> : null}
      {footer}
    </div>
  );
}

function EmptyStateVisual({
  icon: Icon,
  illustration,
}: Pick<EmptyStateProps, "icon" | "illustration">) {
  if (illustration) {
    return <div className="mb-2">{illustration}</div>;
  }
  if (!Icon) {
    return null;
  }
  return (
    <div className="mb-2 rounded-full bg-muted p-2 text-muted-foreground">
      <Icon className="size-5" />
    </div>
  );
}
