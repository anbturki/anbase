"use client";

import {
  ToggleGroupItem as ToggleGroupItemPrimitive,
  type ToggleGroupItemProps,
  ToggleGroupRoot,
  type ToggleGroupRootProps,
} from "@anbase/primitives";
import { cn } from "@anbase/ui";
import type { VariantProps } from "class-variance-authority";
import {
  createContext,
  type ForwardRefExoticComponent,
  forwardRef,
  type RefAttributes,
  useContext,
} from "react";
import type { ComponentSize } from "./lib/variants";
import { type ToggleVariant, toggleVariants } from "./toggle";

type ToggleGroupContextValue = VariantProps<typeof toggleVariants>;

const ToggleGroupContext = createContext<ToggleGroupContextValue>({
  variant: "default",
  size: "md",
});

export type ToggleGroupProps = ToggleGroupRootProps & {
  variant?: ToggleVariant;
  size?: ComponentSize;
};

export const ToggleGroup: ForwardRefExoticComponent<
  ToggleGroupProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ToggleGroupProps>(
  ({ className, variant, size, children, ...props }, ref) => (
    <ToggleGroupRoot
      ref={ref}
      className={cn("flex items-center justify-center gap-1", className)}
      {...props}
    >
      <ToggleGroupContext.Provider value={{ variant, size }}>
        {children}
      </ToggleGroupContext.Provider>
    </ToggleGroupRoot>
  ),
);
ToggleGroup.displayName = "ToggleGroup";

export const ToggleGroupItem: ForwardRefExoticComponent<
  ToggleGroupItemProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, ToggleGroupItemProps>(
  ({ className, children, ...props }, ref) => {
    const context = useContext(ToggleGroupContext);
    return (
      <ToggleGroupItemPrimitive
        ref={ref}
        className={cn(
          toggleVariants({
            variant: context.variant,
            size: context.size,
          }),
          className,
        )}
        {...props}
      >
        {children}
      </ToggleGroupItemPrimitive>
    );
  },
);
ToggleGroupItem.displayName = "ToggleGroupItem";
