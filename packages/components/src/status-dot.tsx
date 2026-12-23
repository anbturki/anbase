import { cn } from "@anbase/ui";
import type { CSSProperties } from "react";

export const STATUS_DOT_SIZES = ["sm", "md"] as const;
export type StatusDotSize = (typeof STATUS_DOT_SIZES)[number];

const STATUS_DOT_SIZE_CLASSES: Record<StatusDotSize, string> = {
  sm: "size-1.5",
  md: "size-2",
};

export interface StatusDotProps {
  tone: string;
  size?: StatusDotSize;
  label?: string;
  className?: string;
}

export function StatusDot({
  tone,
  size = "md",
  label,
  className,
}: StatusDotProps) {
  const style: CSSProperties = { background: tone };
  const classes = cn(
    "inline-block shrink-0 rounded-full",
    STATUS_DOT_SIZE_CLASSES[size],
    className,
  );

  if (label === undefined) {
    return <span aria-hidden="true" className={classes} style={style} />;
  }
  return (
    <span role="img" aria-label={label} className={classes} style={style} />
  );
}
