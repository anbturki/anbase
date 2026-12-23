import { cn } from "@anbase/ui";
import type { LucideIcon } from "lucide-react";

export interface TextDisplayProps {
  icon: LucideIcon;
  text: string;
  subtext?: string;
  mono?: boolean;
  className?: string;
}

export function TextDisplay({
  icon: Icon,
  text,
  subtext,
  mono = false,
  className,
}: TextDisplayProps) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Icon className="size-3.5 text-primary-text/70" />
      <div className="text-sm">
        <p className={cn("text-muted-foreground", mono && "font-mono")}>
          {text}
        </p>
        {subtext ? (
          <p className="text-muted-foreground/70 text-xs">{subtext}</p>
        ) : null}
      </div>
    </div>
  );
}
