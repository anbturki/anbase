import { cn } from "@anbase/ui";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface DetailRowProps {
  icon?: LucideIcon;
  label: string;
  children: ReactNode;
}

export function DetailRow({ icon: Icon, label, children }: DetailRowProps) {
  return (
    <div
      className={cn(
        "grid items-center gap-3 rounded-md bg-muted/50 px-3 py-2",
        Icon && "grid-cols-[2rem_1fr]",
      )}
    >
      {Icon && <Icon className="size-4 text-muted-foreground" />}
      <div className="grid">
        <span className="text-muted-foreground text-xs">{label}</span>
        <span className="text-sm">{children}</span>
      </div>
    </div>
  );
}
