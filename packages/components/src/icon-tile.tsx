import { cn } from "@anbase/ui";
import type { ComponentType } from "react";

export const ICON_TILE_SIZES = ["sm", "md"] as const;
export type IconTileSize = (typeof ICON_TILE_SIZES)[number];

const TILE_SIZE_CLASSES: Record<IconTileSize, string> = {
  sm: "size-5",
  md: "size-6",
};

const ICON_SIZE_CLASSES: Record<IconTileSize, string> = {
  sm: "size-3",
  md: "size-3.5",
};

export interface IconTileProps {
  icon: ComponentType<{ className?: string }>;
  tone?: string;
  size?: IconTileSize;
  dashed?: boolean;
  className?: string;
}

export function IconTile({
  icon: Icon,
  tone = "bg-muted text-muted-foreground",
  size = "md",
  dashed = false,
  className,
}: IconTileProps) {
  return (
    <span
      data-slot="icon-tile"
      className={cn(
        "grid shrink-0 place-items-center rounded-md",
        TILE_SIZE_CLASSES[size],
        tone,
        dashed && "border border-dashed",
        className,
      )}
    >
      <Icon className={ICON_SIZE_CLASSES[size]} />
    </span>
  );
}
