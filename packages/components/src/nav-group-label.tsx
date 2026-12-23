import type { ReactNode } from "react";

export interface NavGroupLabelProps {
  label: ReactNode;
  count?: number;
  trailing?: ReactNode;
}

export function NavGroupLabel({ label, count, trailing }: NavGroupLabelProps) {
  return (
    <div className="flex items-center gap-1.5 px-2 pb-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">
      <p className="min-w-0 truncate">{label}</p>
      {count === undefined ? null : (
        <span className="text-muted-foreground/70 tabular-nums">{count}</span>
      )}
      {trailing ? (
        <div className="ml-auto flex shrink-0 items-center font-normal normal-case tracking-normal">
          {trailing}
        </div>
      ) : null}
    </div>
  );
}
