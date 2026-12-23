"use client";

import { Menubar as MenubarPrimitive } from "radix-ui";
import type { FunctionComponent } from "react";

export const MenubarRoot = MenubarPrimitive.Root;
export const MenubarMenu: FunctionComponent<MenubarPrimitive.MenubarMenuProps> =
  MenubarPrimitive.Menu;
export const MenubarTrigger = MenubarPrimitive.Trigger;
export const MenubarPortal = MenubarPrimitive.Portal;
export const MenubarContent = MenubarPrimitive.Content;
export const MenubarGroup = MenubarPrimitive.Group;
export const MenubarLabel = MenubarPrimitive.Label;
export const MenubarItem = MenubarPrimitive.Item;
export const MenubarCheckboxItem = MenubarPrimitive.CheckboxItem;
export const MenubarItemIndicator = MenubarPrimitive.ItemIndicator;
export const MenubarRadioGroup = MenubarPrimitive.RadioGroup;
export const MenubarRadioItem = MenubarPrimitive.RadioItem;
export const MenubarSeparator = MenubarPrimitive.Separator;
export const MenubarArrow = MenubarPrimitive.Arrow;
export const MenubarSub = MenubarPrimitive.Sub;
export const MenubarSubTrigger = MenubarPrimitive.SubTrigger;
export const MenubarSubContent = MenubarPrimitive.SubContent;

export type MenubarRootProps = MenubarPrimitive.MenubarProps;
export type MenubarMenuProps = MenubarPrimitive.MenubarMenuProps;
export type MenubarTriggerProps = MenubarPrimitive.MenubarTriggerProps;
export type MenubarPortalProps = MenubarPrimitive.MenubarPortalProps;
export type MenubarContentProps = MenubarPrimitive.MenubarContentProps;
export type MenubarGroupProps = MenubarPrimitive.MenubarGroupProps;
export type MenubarLabelProps = MenubarPrimitive.MenubarLabelProps;
export type MenubarItemProps = MenubarPrimitive.MenubarItemProps;
export type MenubarCheckboxItemProps =
  MenubarPrimitive.MenubarCheckboxItemProps;
export type MenubarItemIndicatorProps =
  MenubarPrimitive.MenubarItemIndicatorProps;
export type MenubarRadioGroupProps = MenubarPrimitive.MenubarRadioGroupProps;
export type MenubarRadioItemProps = MenubarPrimitive.MenubarRadioItemProps;
export type MenubarSeparatorProps = MenubarPrimitive.MenubarSeparatorProps;
export type MenubarArrowProps = MenubarPrimitive.MenubarArrowProps;
export type MenubarSubProps = MenubarPrimitive.MenubarSubProps;
export type MenubarSubTriggerProps = MenubarPrimitive.MenubarSubTriggerProps;
export type MenubarSubContentProps = MenubarPrimitive.MenubarSubContentProps;
