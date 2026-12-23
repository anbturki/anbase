"use client";

import {
  TooltipArrow,
  TooltipContent as TooltipContentPrimitive,
  type TooltipContentProps,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  type TooltipRootProps,
  TooltipTrigger,
} from "@anbase/primitives";
import { BORDER_WIDTH_CLASSES, cn } from "@anbase/ui";
import type {
  ForwardRefExoticComponent,
  ReactNode,
  RefAttributes,
} from "react";
import { forwardRef } from "react";

export {
  TooltipArrow,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
};

export const TooltipContent: ForwardRefExoticComponent<
  TooltipContentProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, TooltipContentProps>(
  ({ className, sideOffset = 4, ...props }, ref) => (
    <TooltipContentPrimitive
      ref={ref}
      sideOffset={sideOffset}
      className={cn(
        `z-50 overflow-hidden rounded-md ${BORDER_WIDTH_CLASSES.all} border-border bg-popover px-3 py-1.5 text-xs text-popover-foreground shadow-md`,
        className,
      )}
      {...props}
    />
  ),
);
TooltipContent.displayName = "TooltipContent";

export type TooltipProps = TooltipRootProps & {
  content: ReactNode;
  children: ReactNode;
  contentClassName?: string;
  /**
   * Forwarded to the content. Without these the convenience component cannot
   * be placed, so anything needing a tooltip anywhere but the default side -
   * an icon rail wanting one on the right - had to drop to the primitives.
   */
  side?: TooltipContentProps["side"];
  align?: TooltipContentProps["align"];
  sideOffset?: TooltipContentProps["sideOffset"];
};

export function Tooltip({
  content,
  children,
  contentClassName,
  side,
  align,
  sideOffset,
  ...rootProps
}: TooltipProps) {
  return (
    <TooltipProvider>
      <TooltipRoot {...rootProps}>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipPortal>
          <TooltipContent
            className={contentClassName}
            side={side}
            align={align}
            sideOffset={sideOffset}
          >
            {content}
          </TooltipContent>
        </TooltipPortal>
      </TooltipRoot>
    </TooltipProvider>
  );
}
