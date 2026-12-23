import { cn } from "@anbase/ui";
import type { ReactNode } from "react";

export const DETAIL_GRID_COLUMNS = [2, 3, 4, "responsive"] as const;
export type DetailGridColumns = (typeof DETAIL_GRID_COLUMNS)[number];

export const DETAIL_GRID_DENSITIES = ["default", "compact"] as const;
export type DetailGridDensity = (typeof DETAIL_GRID_DENSITIES)[number];

const COLUMN_CLASSES: Record<DetailGridColumns, string> = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  responsive: "grid-cols-2 md:grid-cols-4",
};

const DENSITY_CLASSES: Record<DetailGridDensity, string> = {
  default: "gap-x-4 gap-y-3 px-4 py-3",
  compact: "gap-x-3 gap-y-2 px-3 py-2",
};

export interface DetailGridProps {
  children: ReactNode;
  columns?: DetailGridColumns;
  density?: DetailGridDensity;
  className?: string;
}

export function DetailGrid({
  children,
  columns = 2,
  density = "default",
  className,
}: DetailGridProps) {
  return (
    <div
      className={cn(
        "grid",
        COLUMN_CLASSES[columns],
        DENSITY_CLASSES[density],
        className,
      )}
    >
      {children}
    </div>
  );
}
