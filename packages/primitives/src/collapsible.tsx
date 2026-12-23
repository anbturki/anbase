"use client";

import { Collapsible as CollapsiblePrimitive } from "radix-ui";

export const CollapsibleRoot = CollapsiblePrimitive.Root;
export const CollapsibleTrigger = CollapsiblePrimitive.Trigger;
export const CollapsibleContent = CollapsiblePrimitive.Content;

export type CollapsibleRootProps = CollapsiblePrimitive.CollapsibleProps;
export type CollapsibleTriggerProps =
  CollapsiblePrimitive.CollapsibleTriggerProps;
export type CollapsibleContentProps =
  CollapsiblePrimitive.CollapsibleContentProps;
