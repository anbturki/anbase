"use client";

import { cn, FOCUS_OUTLINE_CLASS } from "@anbase/ui";
import { ArrowDown, ArrowUp, type LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { StatusDot } from "./status-dot";

export const STAT_TRENDS = ["up", "down"] as const;
export type StatTrend = (typeof STAT_TRENDS)[number];

const STAT_TREND_CLASSES: Record<StatTrend, string> = {
  up: "text-success",
  down: "text-destructive",
};

const STAT_TREND_ICONS: Record<StatTrend, LucideIcon> = {
  up: ArrowUp,
  down: ArrowDown,
};

const STAT_TREND_LABELS: Record<StatTrend, string> = {
  up: "Trending up",
  down: "Trending down",
};

export interface StatTile {
  key: string;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: string;
  trend?: StatTrend;
  active?: boolean;
}

export interface StatTileGridProps {
  tiles: StatTile[];
  columns?: number;
  onSelect?: (key: string) => void;
  className?: string;
}

type StatGridStyle = CSSProperties & Record<"--stat-cols", string>;
type StatTileStyle = CSSProperties & Record<"--stat-tone", string>;

const TILE_CLASS = "flex min-w-0 flex-col gap-1.5 bg-card px-4 py-3 text-left";
const ACTIVE_TILE_CLASS = "ring-2 ring-(--stat-tone) ring-inset";

function TrendMark({ trend }: { trend: StatTrend }) {
  const Icon = STAT_TREND_ICONS[trend];
  return (
    <>
      <Icon aria-hidden="true" className="size-3 shrink-0" />
      <span className="sr-only">{STAT_TREND_LABELS[trend]}</span>
    </>
  );
}

function StatTileBody({ tile }: { tile: StatTile }) {
  return (
    <>
      <span className="flex min-w-0 items-center gap-1.5 font-medium text-muted-foreground text-xs">
        {tile.tone ? <StatusDot tone={tile.tone} /> : null}
        <span className="truncate">{tile.label}</span>
      </span>
      <span className="font-semibold text-2xl text-foreground leading-none tabular-nums">
        {tile.value}
      </span>
      {tile.sub || tile.trend ? (
        <span
          className={cn(
            "flex min-w-0 items-center gap-1 text-muted-foreground text-xs tabular-nums",
            tile.trend && STAT_TREND_CLASSES[tile.trend],
          )}
        >
          {tile.trend ? <TrendMark trend={tile.trend} /> : null}
          <span className="truncate">{tile.sub}</span>
        </span>
      ) : null}
    </>
  );
}

function StatTileCell({
  tile,
  onSelect,
}: {
  tile: StatTile;
  onSelect?: (key: string) => void;
}) {
  const style: StatTileStyle = { "--stat-tone": tile.tone ?? "var(--ring)" };
  const active = tile.active ?? false;

  if (!onSelect) {
    return (
      <div
        data-active={active}
        className={cn(TILE_CLASS, active && ACTIVE_TILE_CLASS)}
        style={style}
      >
        <StatTileBody tile={tile} />
      </div>
    );
  }

  return (
    <button
      type="button"
      aria-pressed={active}
      data-active={active}
      onClick={() => onSelect(tile.key)}
      className={cn(
        TILE_CLASS,
        "cursor-pointer transition-colors hover:bg-accent/50",
        FOCUS_OUTLINE_CLASS,
        active && ACTIVE_TILE_CLASS,
      )}
      style={style}
    >
      <StatTileBody tile={tile} />
    </button>
  );
}

export function StatTileGrid({
  tiles,
  columns = 4,
  onSelect,
  className,
}: StatTileGridProps) {
  const style: StatGridStyle = {
    "--stat-cols": `repeat(${columns}, minmax(0, 1fr))`,
  };

  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-(--stat-cols)",
        className,
      )}
      style={style}
    >
      {tiles.map((tile) => (
        <StatTileCell key={tile.key} tile={tile} onSelect={onSelect} />
      ))}
    </div>
  );
}
