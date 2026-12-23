"use client";

import {
  CheckboxIndicator,
  CheckboxRoot,
  type CheckboxRootProps,
} from "@anbase/primitives";
import {
  BORDER_WIDTH_CLASSES,
  cn,
  DISABLED_OPACITY_CLASSES,
  FOCUS_BORDER_CLASSES,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import { Check } from "lucide-react";
import {
  type ForwardRefExoticComponent,
  forwardRef,
  type RefAttributes,
} from "react";
import {
  CHECKBOX_ICON_CLASSES,
  CHECKBOX_SIZE_CLASSES,
  roundedVariantMap,
} from "./lib/variants";

const checkboxVariants = cva(
  `peer shrink-0 ${BORDER_WIDTH_CLASSES.all} border-input bg-background text-current transition-colors focus-visible:outline-hidden ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_BORDER_CLASSES.focusVisible} disabled:cursor-not-allowed ${DISABLED_OPACITY_CLASSES.disabled} data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground`,
  {
    variants: {
      size: CHECKBOX_SIZE_CLASSES,
      rounded: roundedVariantMap(),
    },
    defaultVariants: {
      size: "md",
      rounded: "lg",
    },
  },
);

export type CheckboxProps = CheckboxRootProps &
  VariantProps<typeof checkboxVariants>;

export const Checkbox: ForwardRefExoticComponent<
  CheckboxProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, CheckboxProps>(
  ({ className, size, rounded, ...props }, ref) => (
    <CheckboxRoot
      ref={ref}
      className={cn(checkboxVariants({ size, rounded, className }))}
      {...props}
    >
      <CheckboxIndicator className="flex items-center justify-center text-current">
        <Check className={CHECKBOX_ICON_CLASSES[size ?? "md"]} />
      </CheckboxIndicator>
    </CheckboxRoot>
  ),
);
Checkbox.displayName = "Checkbox";
