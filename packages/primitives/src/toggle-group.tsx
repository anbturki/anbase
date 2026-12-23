"use client";

import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";

export const ToggleGroupRoot = ToggleGroupPrimitive.Root;
export const ToggleGroupItem = ToggleGroupPrimitive.Item;

export type ToggleGroupRootProps =
  | ToggleGroupPrimitive.ToggleGroupSingleProps
  | ToggleGroupPrimitive.ToggleGroupMultipleProps;
export type ToggleGroupItemProps = ToggleGroupPrimitive.ToggleGroupItemProps;
