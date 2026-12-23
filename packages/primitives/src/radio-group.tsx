"use client";

import { RadioGroup as RadioGroupPrimitive } from "radix-ui";

export const RadioGroupRoot = RadioGroupPrimitive.Root;
export const RadioGroupItem = RadioGroupPrimitive.Item;
export const RadioGroupIndicator = RadioGroupPrimitive.Indicator;

export type RadioGroupRootProps = RadioGroupPrimitive.RadioGroupProps;
export type RadioGroupItemProps = RadioGroupPrimitive.RadioGroupItemProps;
export type RadioGroupIndicatorProps =
  RadioGroupPrimitive.RadioGroupIndicatorProps;
