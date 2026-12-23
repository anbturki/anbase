"use client";

import {
  DropdownMenuCheckboxItem as DropdownMenuCheckboxItemPrimitive,
  type DropdownMenuCheckboxItemProps,
  DropdownMenuContent as DropdownMenuContentPrimitive,
  type DropdownMenuContentProps,
  DropdownMenuGroup,
  DropdownMenuItemIndicator,
  DropdownMenuItem as DropdownMenuItemPrimitive,
  type DropdownMenuItemProps,
  DropdownMenuLabel as DropdownMenuLabelPrimitive,
  type DropdownMenuLabelProps,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem as DropdownMenuRadioItemPrimitive,
  type DropdownMenuRadioItemProps,
  DropdownMenuRoot,
  DropdownMenuSeparator as DropdownMenuSeparatorPrimitive,
  type DropdownMenuSeparatorProps,
  DropdownMenuSub,
  DropdownMenuSubContent as DropdownMenuSubContentPrimitive,
  type DropdownMenuSubContentProps,
  DropdownMenuSubTrigger as DropdownMenuSubTriggerPrimitive,
  type DropdownMenuSubTriggerProps,
  DropdownMenuTrigger,
} from "@anbase/primitives";
import {
  BORDER_WIDTH_CLASSES,
  cn,
  DISABLED_OPACITY_CLASSES,
  SEPARATOR_THICKNESS_CLASSES,
  SURFACE_ANIMATION_CLASSES,
} from "@anbase/ui";
import { Check, ChevronRight, Circle } from "lucide-react";
import type {
  ComponentProps,
  ForwardRefExoticComponent,
  RefAttributes,
} from "react";
import { forwardRef } from "react";
import {
  MENU_INDICATOR_POSITION,
  MENU_ITEM_ICON_CLASSES,
  MENU_ITEM_INDICATOR_PADDING,
  type MenuIndicatorSide,
  MenuIndicatorSideContext,
  useMenuIndicatorSide,
} from "./lib/menu-indicator";

export {
  DropdownMenuGroup,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRoot as DropdownMenu,
  DropdownMenuSub,
  DropdownMenuTrigger,
};

const MENU_ITEM_CLASSES = `group/dropdown-menu-item relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-hidden transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none ${DISABLED_OPACITY_CLASSES.dataDisabled} ${MENU_ITEM_ICON_CLASSES}`;

export const DROPDOWN_MENU_ITEM_VARIANTS = ["default", "destructive"] as const;
export type DropdownMenuItemVariant =
  (typeof DROPDOWN_MENU_ITEM_VARIANTS)[number];

const MENU_ITEM_DESTRUCTIVE_CLASSES =
  "data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 dark:data-[variant=destructive]:focus:bg-destructive/20 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:text-destructive!";

export type DropdownMenuContentWithIndicatorProps = DropdownMenuContentProps & {
  /**
   * Which side selectable rows put their tick on. Set here rather than per
   * item so one menu cannot mix sides, and so the row padding moves with the
   * indicator instead of letting the label run underneath it.
   *
   * `right` is what aligns leading icons across selectable and plain rows,
   * which is the usual reason to change it.
   */
  indicatorSide?: MenuIndicatorSide;
};

export const DropdownMenuContent: ForwardRefExoticComponent<
  DropdownMenuContentWithIndicatorProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, DropdownMenuContentWithIndicatorProps>(
  ({ className, sideOffset = 4, indicatorSide = "left", ...props }, ref) => (
    <MenuIndicatorSideContext.Provider value={indicatorSide}>
      <DropdownMenuPortal>
        <DropdownMenuContentPrimitive
          ref={ref}
          sideOffset={sideOffset}
          className={cn(
            `z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-32 overflow-x-hidden overflow-y-auto rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border bg-popover p-1 text-popover-foreground shadow-md origin-(--radix-dropdown-menu-content-transform-origin) ${SURFACE_ANIMATION_CLASSES}`,
            className,
          )}
          {...props}
        />
      </DropdownMenuPortal>
    </MenuIndicatorSideContext.Provider>
  ),
);
DropdownMenuContent.displayName = "DropdownMenuContent";

export const DropdownMenuSubContent: ForwardRefExoticComponent<
  DropdownMenuSubContentProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, DropdownMenuSubContentProps>(
  ({ className, ...props }, ref) => (
    <DropdownMenuSubContentPrimitive
      ref={ref}
      className={cn(
        `z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-32 overflow-x-hidden overflow-y-auto rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border bg-popover p-1 text-popover-foreground shadow-lg origin-(--radix-dropdown-menu-content-transform-origin) ${SURFACE_ANIMATION_CLASSES}`,
        className,
      )}
      {...props}
    />
  ),
);
DropdownMenuSubContent.displayName = "DropdownMenuSubContent";

export type DropdownMenuItemWithVariantProps = DropdownMenuItemProps & {
  variant?: DropdownMenuItemVariant;
};

export const DropdownMenuItem: ForwardRefExoticComponent<
  DropdownMenuItemWithVariantProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, DropdownMenuItemWithVariantProps>(
  ({ className, variant = "default", ...props }, ref) => (
    <DropdownMenuItemPrimitive
      ref={ref}
      data-variant={variant}
      className={cn(
        MENU_ITEM_CLASSES,
        MENU_ITEM_DESTRUCTIVE_CLASSES,
        className,
      )}
      {...props}
    />
  ),
);
DropdownMenuItem.displayName = "DropdownMenuItem";

export const DropdownMenuSubTrigger: ForwardRefExoticComponent<
  DropdownMenuSubTriggerProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, DropdownMenuSubTriggerProps>(
  ({ className, children, ...props }, ref) => (
    <DropdownMenuSubTriggerPrimitive
      ref={ref}
      className={cn(
        MENU_ITEM_CLASSES,
        "data-[state=open]:bg-accent",
        className,
      )}
      {...props}
    >
      {children}
      <ChevronRight className="ml-auto size-4" />
    </DropdownMenuSubTriggerPrimitive>
  ),
);
DropdownMenuSubTrigger.displayName = "DropdownMenuSubTrigger";

export const DropdownMenuCheckboxItem: ForwardRefExoticComponent<
  DropdownMenuCheckboxItemProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, DropdownMenuCheckboxItemProps>(
  ({ className, children, checked, ...props }, ref) => {
    const indicatorSide = useMenuIndicatorSide();
    return (
      <DropdownMenuCheckboxItemPrimitive
        ref={ref}
        className={cn(
          MENU_ITEM_CLASSES,
          MENU_ITEM_INDICATOR_PADDING[indicatorSide],
          className,
        )}
        checked={checked}
        {...props}
      >
        <span className={MENU_INDICATOR_POSITION[indicatorSide]}>
          <DropdownMenuItemIndicator>
            <Check className="size-4" />
          </DropdownMenuItemIndicator>
        </span>
        {children}
      </DropdownMenuCheckboxItemPrimitive>
    );
  },
);
DropdownMenuCheckboxItem.displayName = "DropdownMenuCheckboxItem";

export const DropdownMenuRadioItem: ForwardRefExoticComponent<
  DropdownMenuRadioItemProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, DropdownMenuRadioItemProps>(
  ({ className, children, ...props }, ref) => {
    const indicatorSide = useMenuIndicatorSide();
    return (
      <DropdownMenuRadioItemPrimitive
        ref={ref}
        className={cn(
          MENU_ITEM_CLASSES,
          MENU_ITEM_INDICATOR_PADDING[indicatorSide],
          className,
        )}
        {...props}
      >
        <span className={MENU_INDICATOR_POSITION[indicatorSide]}>
          <DropdownMenuItemIndicator>
            <Circle className="size-2 fill-current" />
          </DropdownMenuItemIndicator>
        </span>
        {children}
      </DropdownMenuRadioItemPrimitive>
    );
  },
);
DropdownMenuRadioItem.displayName = "DropdownMenuRadioItem";

export const DropdownMenuLabel: ForwardRefExoticComponent<
  DropdownMenuLabelProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, DropdownMenuLabelProps>(
  ({ className, ...props }, ref) => (
    <DropdownMenuLabelPrimitive
      ref={ref}
      className={cn("px-2 py-1.5 text-sm font-semibold", className)}
      {...props}
    />
  ),
);
DropdownMenuLabel.displayName = "DropdownMenuLabel";

export function DropdownMenuShortcut({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn(
        "ml-auto text-xs tracking-widest text-muted-foreground group-focus/dropdown-menu-item:text-accent-foreground",
        className,
      )}
      {...props}
    />
  );
}

export const DropdownMenuSeparator: ForwardRefExoticComponent<
  DropdownMenuSeparatorProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, DropdownMenuSeparatorProps>(
  ({ className, ...props }, ref) => (
    <DropdownMenuSeparatorPrimitive
      ref={ref}
      className={cn(
        `-mx-1 my-1 ${SEPARATOR_THICKNESS_CLASSES.horizontal} bg-border`,
        className,
      )}
      {...props}
    />
  ),
);
DropdownMenuSeparator.displayName = "DropdownMenuSeparator";
