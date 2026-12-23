"use client";

import {
  SelectContent as SelectContentPrimitive,
  type SelectContentProps,
  SelectGroup,
  SelectIcon,
  SelectItemIndicator,
  SelectItem as SelectItemPrimitive,
  type SelectItemProps,
  SelectItemText,
  SelectLabel as SelectLabelPrimitive,
  type SelectLabelProps,
  SelectPortal,
  SelectRoot,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator as SelectSeparatorPrimitive,
  type SelectSeparatorProps,
  SelectTrigger as SelectTriggerPrimitive,
  type SelectTriggerProps,
  SelectValue,
  SelectViewport,
} from "@anbase/primitives";
import {
  BORDER_WIDTH_CLASSES,
  CONTROL_GAP_CLASS,
  cn,
  DISABLED_OPACITY_CLASSES,
  FOCUS_BORDER_CLASSES,
  RING_WIDTH_CLASSES,
  SEPARATOR_THICKNESS_CLASSES,
  SURFACE_ANIMATION_CLASSES,
} from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import { Check, ChevronDown } from "lucide-react";
import {
  type ForwardRefExoticComponent,
  forwardRef,
  type RefAttributes,
} from "react";
import {
  controlSizeVariantMap,
  FIELD_VARIANT_CLASSES,
  roundedVariantMap,
} from "./lib/variants";

export type {
  SelectContentProps,
  SelectItemProps,
  SelectLabelProps,
  SelectSeparatorProps,
};
export { SelectGroup, SelectRoot as Select, SelectValue };

const selectTriggerVariants = cva(
  `flex w-full items-center justify-between ${CONTROL_GAP_CLASS} text-foreground transition-colors disabled:cursor-not-allowed ${DISABLED_OPACITY_CLASSES.disabled} focus-visible:outline-hidden ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_BORDER_CLASSES.focusVisible} [&>span]:line-clamp-1`,
  {
    variants: {
      variant: FIELD_VARIANT_CLASSES,
      size: controlSizeVariantMap("field"),
      rounded: roundedVariantMap(),
    },
    defaultVariants: {
      variant: "outline",
      size: "md",
      rounded: "lg",
    },
  },
);

export type SelectTriggerStyledProps = SelectTriggerProps &
  VariantProps<typeof selectTriggerVariants>;

export const SelectTrigger: ForwardRefExoticComponent<
  SelectTriggerStyledProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, SelectTriggerStyledProps>(
  ({ className, variant, size, rounded, children, ...props }, ref) => (
    <SelectTriggerPrimitive
      ref={ref}
      className={cn(
        selectTriggerVariants({ variant, size, rounded, className }),
      )}
      {...props}
    >
      {children}
      <SelectIcon asChild>
        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
      </SelectIcon>
    </SelectTriggerPrimitive>
  ),
);
SelectTrigger.displayName = "SelectTrigger";

export const SelectContent: ForwardRefExoticComponent<
  SelectContentProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, SelectContentProps>(
  ({ className, children, position = "popper", ...props }, ref) => (
    <SelectPortal>
      <SelectContentPrimitive
        ref={ref}
        position={position}
        className={cn(
          `relative z-50 max-h-(--radix-select-content-available-height) min-w-32 overflow-x-hidden overflow-y-auto rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border bg-popover text-popover-foreground shadow-md origin-(--radix-select-content-transform-origin) ${SURFACE_ANIMATION_CLASSES}`,
          position === "popper" &&
            "data-[side=bottom]:translate-y-1 data-[side=top]:-translate-y-1",
          className,
        )}
        {...props}
      >
        <SelectScrollUpButton className="flex items-center justify-center py-1" />
        <SelectViewport
          className={cn(
            "p-1",
            position === "popper" &&
              "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]",
          )}
        >
          {children}
        </SelectViewport>
        <SelectScrollDownButton className="flex items-center justify-center py-1" />
      </SelectContentPrimitive>
    </SelectPortal>
  ),
);
SelectContent.displayName = "SelectContent";

export const SelectItem: ForwardRefExoticComponent<
  SelectItemProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, SelectItemProps>(
  ({ className, children, ...props }, ref) => (
    <SelectItemPrimitive
      ref={ref}
      className={cn(
        `relative flex w-full cursor-default select-none items-center rounded-md py-1.5 pl-8 pr-2 text-sm outline-hidden focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none ${DISABLED_OPACITY_CLASSES.dataDisabled}`,
        className,
      )}
      {...props}
    >
      <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
        <SelectItemIndicator>
          <Check className="h-4 w-4" />
        </SelectItemIndicator>
      </span>
      <SelectItemText>{children}</SelectItemText>
    </SelectItemPrimitive>
  ),
);
SelectItem.displayName = "SelectItem";

export const SelectLabel: ForwardRefExoticComponent<
  SelectLabelProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, SelectLabelProps>(
  ({ className, ...props }, ref) => (
    <SelectLabelPrimitive
      ref={ref}
      className={cn(
        "px-2 py-1.5 text-xs font-medium text-muted-foreground",
        className,
      )}
      {...props}
    />
  ),
);
SelectLabel.displayName = "SelectLabel";

export const SelectSeparator: ForwardRefExoticComponent<
  SelectSeparatorProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, SelectSeparatorProps>(
  ({ className, ...props }, ref) => (
    <SelectSeparatorPrimitive
      ref={ref}
      className={cn(
        `-mx-1 my-1 ${SEPARATOR_THICKNESS_CLASSES.horizontal} bg-border`,
        className,
      )}
      {...props}
    />
  ),
);
SelectSeparator.displayName = "SelectSeparator";
