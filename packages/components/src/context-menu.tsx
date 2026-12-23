"use client";

import {
  ContextMenuCheckboxItem as ContextMenuCheckboxItemPrimitive,
  type ContextMenuCheckboxItemProps,
  ContextMenuContent as ContextMenuContentPrimitive,
  type ContextMenuContentProps,
  ContextMenuGroup,
  ContextMenuItemIndicator,
  ContextMenuItem as ContextMenuItemPrimitive,
  type ContextMenuItemProps,
  ContextMenuLabel as ContextMenuLabelPrimitive,
  type ContextMenuLabelProps,
  ContextMenuPortal,
  ContextMenuRadioGroup,
  ContextMenuRadioItem as ContextMenuRadioItemPrimitive,
  type ContextMenuRadioItemProps,
  ContextMenuRoot,
  ContextMenuSeparator as ContextMenuSeparatorPrimitive,
  type ContextMenuSeparatorProps,
  ContextMenuSub,
  ContextMenuSubContent as ContextMenuSubContentPrimitive,
  type ContextMenuSubContentProps,
  ContextMenuSubTrigger as ContextMenuSubTriggerPrimitive,
  type ContextMenuSubTriggerProps,
  ContextMenuTrigger,
} from "@anbase/primitives";
import {
  BORDER_WIDTH_CLASSES,
  cn,
  DISABLED_OPACITY_CLASSES,
  SEPARATOR_THICKNESS_CLASSES,
  SURFACE_ANIMATION_CLASSES,
} from "@anbase/ui";
import { Check, ChevronRight, Circle } from "lucide-react";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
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
  ContextMenuGroup,
  ContextMenuPortal,
  ContextMenuRadioGroup,
  ContextMenuRoot as ContextMenu,
  ContextMenuSub,
  ContextMenuTrigger,
};

const MENU_ITEM_CLASSES = `relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-hidden transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none ${DISABLED_OPACITY_CLASSES.dataDisabled} ${MENU_ITEM_ICON_CLASSES}`;

export type ContextMenuContentWithIndicatorProps = ContextMenuContentProps & {
  /**
   * Which side selectable rows put their tick on. Set here rather than per
   * item so one menu cannot mix sides, and so the row padding moves with the
   * indicator instead of letting the label run underneath it.
   */
  indicatorSide?: MenuIndicatorSide;
};

export const ContextMenuContent: ForwardRefExoticComponent<
  ContextMenuContentWithIndicatorProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ContextMenuContentWithIndicatorProps>(
  ({ className, indicatorSide = "left", ...props }, ref) => (
    <MenuIndicatorSideContext.Provider value={indicatorSide}>
      <ContextMenuPortal>
        <ContextMenuContentPrimitive
          ref={ref}
          className={cn(
            `z-50 max-h-(--radix-context-menu-content-available-height) min-w-32 overflow-x-hidden overflow-y-auto rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border bg-popover p-1 text-popover-foreground shadow-md origin-(--radix-context-menu-content-transform-origin) ${SURFACE_ANIMATION_CLASSES}`,
            className,
          )}
          {...props}
        />
      </ContextMenuPortal>
    </MenuIndicatorSideContext.Provider>
  ),
);
ContextMenuContent.displayName = "ContextMenuContent";

export const ContextMenuSubContent: ForwardRefExoticComponent<
  ContextMenuSubContentProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ContextMenuSubContentProps>(
  ({ className, ...props }, ref) => (
    <ContextMenuSubContentPrimitive
      ref={ref}
      className={cn(
        `z-50 max-h-(--radix-context-menu-content-available-height) min-w-32 overflow-x-hidden overflow-y-auto rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border bg-popover p-1 text-popover-foreground shadow-lg origin-(--radix-context-menu-content-transform-origin) ${SURFACE_ANIMATION_CLASSES}`,
        className,
      )}
      {...props}
    />
  ),
);
ContextMenuSubContent.displayName = "ContextMenuSubContent";

export const ContextMenuItem: ForwardRefExoticComponent<
  ContextMenuItemProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ContextMenuItemProps>(
  ({ className, ...props }, ref) => (
    <ContextMenuItemPrimitive
      ref={ref}
      className={cn(MENU_ITEM_CLASSES, className)}
      {...props}
    />
  ),
);
ContextMenuItem.displayName = "ContextMenuItem";

export const ContextMenuSubTrigger: ForwardRefExoticComponent<
  ContextMenuSubTriggerProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ContextMenuSubTriggerProps>(
  ({ className, children, ...props }, ref) => (
    <ContextMenuSubTriggerPrimitive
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
    </ContextMenuSubTriggerPrimitive>
  ),
);
ContextMenuSubTrigger.displayName = "ContextMenuSubTrigger";

export const ContextMenuCheckboxItem: ForwardRefExoticComponent<
  ContextMenuCheckboxItemProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ContextMenuCheckboxItemProps>(
  ({ className, children, checked, ...props }, ref) => {
    const indicatorSide = useMenuIndicatorSide();
    return (
      <ContextMenuCheckboxItemPrimitive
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
          <ContextMenuItemIndicator>
            <Check className="size-4" />
          </ContextMenuItemIndicator>
        </span>
        {children}
      </ContextMenuCheckboxItemPrimitive>
    );
  },
);
ContextMenuCheckboxItem.displayName = "ContextMenuCheckboxItem";

export const ContextMenuRadioItem: ForwardRefExoticComponent<
  ContextMenuRadioItemProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ContextMenuRadioItemProps>(
  ({ className, children, ...props }, ref) => {
    const indicatorSide = useMenuIndicatorSide();
    return (
      <ContextMenuRadioItemPrimitive
        ref={ref}
        className={cn(
          MENU_ITEM_CLASSES,
          MENU_ITEM_INDICATOR_PADDING[indicatorSide],
          className,
        )}
        {...props}
      >
        <span className={MENU_INDICATOR_POSITION[indicatorSide]}>
          <ContextMenuItemIndicator>
            <Circle className="size-2 fill-current" />
          </ContextMenuItemIndicator>
        </span>
        {children}
      </ContextMenuRadioItemPrimitive>
    );
  },
);
ContextMenuRadioItem.displayName = "ContextMenuRadioItem";

export const ContextMenuLabel: ForwardRefExoticComponent<
  ContextMenuLabelProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ContextMenuLabelProps>(
  ({ className, ...props }, ref) => (
    <ContextMenuLabelPrimitive
      ref={ref}
      className={cn(
        "px-2 py-1.5 text-sm font-semibold text-foreground",
        className,
      )}
      {...props}
    />
  ),
);
ContextMenuLabel.displayName = "ContextMenuLabel";

export const ContextMenuSeparator: ForwardRefExoticComponent<
  ContextMenuSeparatorProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, ContextMenuSeparatorProps>(
  ({ className, ...props }, ref) => (
    <ContextMenuSeparatorPrimitive
      ref={ref}
      className={cn(
        `-mx-1 my-1 ${SEPARATOR_THICKNESS_CLASSES.horizontal} bg-border`,
        className,
      )}
      {...props}
    />
  ),
);
ContextMenuSeparator.displayName = "ContextMenuSeparator";
