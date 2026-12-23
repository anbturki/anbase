"use client";

import {
  SwitchRoot,
  type SwitchRootProps,
  SwitchThumb,
} from "@anbase/primitives";
import {
  BORDER_WIDTH_CLASSES,
  cn,
  DISABLED_OPACITY_CLASSES,
  FOCUS_BORDER_CLASSES,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import {
  type ForwardRefExoticComponent,
  forwardRef,
  type RefAttributes,
} from "react";
import { SWITCH_THUMB_CLASSES, SWITCH_TRACK_CLASSES } from "./lib/variants";

const switchVariants = cva(
  `peer inline-flex shrink-0 cursor-pointer items-center rounded-full ${BORDER_WIDTH_CLASSES.all} border-transparent transition-colors focus-visible:outline-hidden ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_BORDER_CLASSES.focusVisible} disabled:cursor-not-allowed ${DISABLED_OPACITY_CLASSES.disabled} data-[state=checked]:bg-primary data-[state=unchecked]:bg-input`,
  {
    variants: {
      size: SWITCH_TRACK_CLASSES,
    },
    defaultVariants: {
      size: "md",
    },
  },
);

const switchThumbVariants = cva(
  "pointer-events-none block rounded-full bg-background shadow-sm ring-0 transition-transform data-[state=unchecked]:translate-x-0",
  {
    variants: {
      size: SWITCH_THUMB_CLASSES,
    },
    defaultVariants: {
      size: "md",
    },
  },
);

export type SwitchProps = SwitchRootProps & VariantProps<typeof switchVariants>;

export const Switch: ForwardRefExoticComponent<
  SwitchProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, SwitchProps>(
  ({ className, size, ...props }, ref) => (
    <SwitchRoot
      ref={ref}
      className={cn(switchVariants({ size, className }))}
      {...props}
    >
      <SwitchThumb className={switchThumbVariants({ size })} />
    </SwitchRoot>
  ),
);
Switch.displayName = "Switch";
