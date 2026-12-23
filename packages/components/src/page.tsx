import { cn } from "@anbase/ui";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader } from "./page-header";

export interface PageProps {
  children: ReactNode;
  icon?: LucideIcon;
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Centers `children` in the remaining space, e.g. for a single form or an empty state. */
  centered?: boolean;
  className?: string;
}

/** Full-height page shell: an optional `PageHeader`, then a scrollable content area that fills what's left. */
export function Page({
  children,
  icon,
  title,
  description,
  actions,
  centered = false,
  className,
}: PageProps) {
  const hasHeader = Boolean(title || icon || actions);

  return (
    <div className={cn("flex h-full flex-col", className)}>
      {hasHeader ? (
        <PageHeader
          icon={icon}
          title={title}
          description={description}
          actions={actions}
          className="px-6 py-4"
        />
      ) : null}
      <div
        className={cn(
          "min-h-0 flex-1 overflow-auto p-6",
          centered && "flex items-center justify-center",
        )}
      >
        {children}
      </div>
    </div>
  );
}
