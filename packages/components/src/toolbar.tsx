import { cn } from "@anbase/ui";
import type { ReactNode } from "react";

export interface ToolbarProps {
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function Toolbar({ children, actions, className }: ToolbarProps) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-2 border-b px-4 py-2",
        className,
      )}
    >
      {children}
      {actions ? (
        <div className="ml-auto flex items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}
