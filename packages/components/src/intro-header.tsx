import { cn } from "@anbase/ui";
import type { ReactNode } from "react";
import type { HeaderTitleElement } from "./compact-page-header";

export interface IntroHeaderProps {
  eyebrow: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  titleAs?: HeaderTitleElement;
  className?: string;
}

/** Eyebrow line over a title and description that introduces a page or panel. */
export function IntroHeader({
  eyebrow,
  title,
  description,
  titleAs: Title = "h1",
  className,
}: IntroHeaderProps) {
  return (
    <header className={cn("space-y-1", className)}>
      <p className="font-mono text-primary-text text-xs uppercase tracking-widest">
        {eyebrow}
      </p>
      <Title className="font-semibold text-2xl tracking-tight">{title}</Title>
      {description ? (
        <p className="text-muted-foreground text-sm">{description}</p>
      ) : null}
    </header>
  );
}
