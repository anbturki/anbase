import { cn } from "@anbase/ui";
import type { ReactNode } from "react";

export interface InfoFieldProps {
  label: ReactNode;
  value: ReactNode;
  className?: string;
}

export function InfoField({ label, value, className }: InfoFieldProps) {
  return (
    <div className={cn(className)}>
      <h4 className="mb-1 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
        {label}
      </h4>
      <div className="text-sm">{value}</div>
    </div>
  );
}
