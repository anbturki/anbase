import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface SectionHeaderProps {
  icon?: LucideIcon;
  title: string;
  action?: ReactNode;
}

export function SectionHeader({
  icon: Icon,
  title,
  action,
}: SectionHeaderProps) {
  return (
    <div className="mb-2 flex items-center justify-between px-1">
      <h3 className="flex items-center gap-2 font-medium text-muted-foreground text-xs">
        {Icon ? <Icon className="size-3" /> : null}
        {title}
      </h3>
      {action}
    </div>
  );
}
