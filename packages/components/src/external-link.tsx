import { cn } from "@anbase/ui";
import { ExternalLinkIcon } from "lucide-react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { forwardRef } from "react";

export const DEFAULT_NEW_TAB_HINT = "(opens in new tab)";

export interface ExternalLinkProps
  extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "target" | "rel"> {
  href: string;
  icon?: ReactNode;
  newTabHint?: string;
}

export const ExternalLink = forwardRef<HTMLAnchorElement, ExternalLinkProps>(
  (
    {
      icon = <ExternalLinkIcon className="size-3.5" />,
      newTabHint = DEFAULT_NEW_TAB_HINT,
      className,
      children,
      ...props
    },
    ref,
  ) => (
    <a
      ref={ref}
      {...props}
      target="_blank"
      rel="noreferrer noopener"
      className={cn(
        "inline-flex items-center gap-1.5 text-primary-text underline-offset-4 hover:underline",
        className,
      )}
    >
      <span aria-hidden="true" className="inline-flex shrink-0">
        {icon}
      </span>
      {children}
      <span className="sr-only">{newTabHint}</span>
    </a>
  ),
);
ExternalLink.displayName = "ExternalLink";
