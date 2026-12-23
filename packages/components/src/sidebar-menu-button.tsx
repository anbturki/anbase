"use client";

import { Slot, Slottable } from "@anbase/primitives";
import {
  CONTROL_FONT_CLASSES,
  CONTROL_HEIGHT_CLASSES,
  type ControlSize,
  cn,
  DISABLED_OPACITY_CLASSES,
} from "@anbase/ui";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { forwardRef } from "react";
import { CONTROL_ICON_CLASSES } from "./lib/variants";
import { SIDEBAR_RAIL_LABEL, type SidebarRailLabel } from "./sidebar-constants";
import { useSidebar } from "./sidebar-context";
import {
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
} from "./tooltip";

export type SidebarMenuButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  isActive?: boolean;
  asChild?: boolean;
  children?: ReactNode;
  size?: ControlSize;
  /**
   * Shown only on an icon rail whose labels are hidden - the only state where
   * the button has no visible text to identify itself.
   */
  tooltip?: ReactNode;
  /**
   * Any node kept visible on the icon rail: an svg, a tile wrapping one, an
   * `Avatar`. Decorative (`aria-hidden`): `children` is the label and names
   * the button. With `asChild` both land inside the child element.
   */
  icon?: ReactNode;
  /** Merged onto the `icon` slot's wrapper. */
  iconClassName?: string;
  /** Merged onto the label wrapper rendered when `icon` is set. */
  labelClassName?: string;
  /** Overrides the provider's `railLabel` for this button. */
  railLabel?: SidebarRailLabel;
};

const SIZE_CLASSES: Record<ControlSize, string> = {
  xs: `${CONTROL_HEIGHT_CLASSES.xs} ${CONTROL_FONT_CLASSES.xs} ${CONTROL_ICON_CLASSES.xs}`,
  sm: `${CONTROL_HEIGHT_CLASSES.sm} ${CONTROL_FONT_CLASSES.sm} ${CONTROL_ICON_CLASSES.sm}`,
  md: CONTROL_ICON_CLASSES.md,
  lg: `${CONTROL_HEIGHT_CLASSES.lg} ${CONTROL_FONT_CLASSES.lg} ${CONTROL_ICON_CLASSES.lg}`,
};

const BASE_CLASSES = `group/sidebar-menu-button flex w-full items-center gap-(--control-gap) rounded-md [&_svg]:shrink-0 px-(--sidebar-item-padding-x) py-(--sidebar-item-padding-y) text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none ${DISABLED_OPACITY_CLASSES.disabled} data-[active=true]:bg-accent data-[active=true]:font-medium data-[active=true]:text-accent-foreground`;

/**
 * What the rail does with every direct child that is neither a bare svg nor
 * the `icon` slot. `hidden` keeps the label in the accessibility tree
 * (`sr-only`, not `display: none`) so the rail button keeps its name.
 */
const RAIL_LABEL_CLASSES: Record<SidebarRailLabel, string> = {
  hidden:
    "relative justify-center gap-0 px-0 [&>*:not(svg):not([data-slot=sidebar-menu-button-icon])]:sr-only",
  below:
    "h-auto flex-col justify-center gap-(--sidebar-rail-label-gap) px-0 text-center text-[length:var(--sidebar-rail-label-size)] leading-(--sidebar-rail-label-leading) [&>*:not(svg):not([data-slot=sidebar-menu-button-icon])]:max-w-full [&>*:not(svg):not([data-slot=sidebar-menu-button-icon])]:truncate",
};

const ICON_SLOT_CLASS = "flex shrink-0 items-center justify-center";
const ICON_TILE_CLASS = "size-(--sidebar-rail-icon-tile)";
const LABEL_SLOT_CLASS = "min-w-0 truncate";

interface IconSlotOptions {
  icon: ReactNode;
  onRail: boolean;
  iconClassName: string | undefined;
  labelClassName: string | undefined;
}

function withIconSlot(label: ReactNode, options: IconSlotOptions): ReactNode {
  return (
    <>
      <span
        aria-hidden="true"
        data-slot="sidebar-menu-button-icon"
        className={cn(
          ICON_SLOT_CLASS,
          options.onRail && ICON_TILE_CLASS,
          options.iconClassName,
        )}
      >
        {options.icon}
      </span>
      <span
        data-slot="sidebar-menu-button-label"
        className={cn(LABEL_SLOT_CLASS, options.labelClassName)}
      >
        {label}
      </span>
    </>
  );
}

function menuButtonContent(
  children: ReactNode,
  asChild: boolean,
  options: IconSlotOptions,
): ReactNode {
  if (options.icon === undefined) {
    return children;
  }
  if (!asChild) {
    return withIconSlot(children, options);
  }
  return (
    <Slottable child={children}>
      {(childContent: ReactNode) => withIconSlot(childContent, options)}
    </Slottable>
  );
}

function withRailTooltip(
  button: ReactNode,
  tooltip: ReactNode,
  show: boolean,
): ReactNode {
  return (
    <TooltipProvider delayDuration={0}>
      <TooltipRoot>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipPortal>
          <TooltipContent side="right" align="center" hidden={!show}>
            {tooltip}
          </TooltipContent>
        </TooltipPortal>
      </TooltipRoot>
    </TooltipProvider>
  );
}

export const SidebarMenuButton = forwardRef<
  HTMLButtonElement,
  SidebarMenuButtonProps
>(
  (
    {
      className,
      isActive = false,
      asChild = false,
      size = "md",
      tooltip,
      icon,
      iconClassName,
      labelClassName,
      railLabel: railLabelProp,
      children,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : "button";
    const { isIconRail, railLabel: providerRailLabel } = useSidebar();
    const railLabel = railLabelProp ?? providerRailLabel;
    const content = menuButtonContent(children, asChild, {
      icon,
      onRail: isIconRail,
      iconClassName,
      labelClassName,
    });

    const button = (
      <Comp
        ref={ref}
        data-active={isActive}
        className={cn(
          BASE_CLASSES,
          SIZE_CLASSES[size],
          // The rail reshapes the same children, so a caller does not have to
          // render a different tree per collapse state.
          isIconRail && RAIL_LABEL_CLASSES[railLabel],
          className,
        )}
        {...props}
      >
        {content}
      </Comp>
    );

    if (!tooltip) {
      return button;
    }
    const showTooltip = isIconRail && railLabel === SIDEBAR_RAIL_LABEL.hidden;
    return withRailTooltip(button, tooltip, showTooltip);
  },
);
SidebarMenuButton.displayName = "SidebarMenuButton";
