"use client";

import { LabelRoot, type LabelRootProps } from "@anbase/primitives";
import { cn, DISABLED_OPACITY_CLASSES } from "@anbase/ui";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { forwardRef } from "react";

export type LabelProps = LabelRootProps;

export const Label: ForwardRefExoticComponent<
  LabelProps & RefAttributes<HTMLLabelElement>
> = forwardRef<HTMLLabelElement, LabelProps>(({ className, ...props }, ref) => (
  <LabelRoot
    ref={ref}
    className={cn(
      `text-sm font-medium leading-none peer-disabled:cursor-not-allowed ${DISABLED_OPACITY_CLASSES.peerDisabled}`,
      className,
    )}
    {...props}
  />
));
Label.displayName = "Label";
