"use client";

import { Accordion as AccordionPrimitive } from "radix-ui";

export const AccordionRoot = AccordionPrimitive.Root;
export const AccordionItem = AccordionPrimitive.Item;
export const AccordionHeader = AccordionPrimitive.Header;
export const AccordionTrigger = AccordionPrimitive.Trigger;
export const AccordionContent = AccordionPrimitive.Content;

export type AccordionRootProps =
  | AccordionPrimitive.AccordionSingleProps
  | AccordionPrimitive.AccordionMultipleProps;
export type AccordionItemProps = AccordionPrimitive.AccordionItemProps;
export type AccordionHeaderProps = AccordionPrimitive.AccordionHeaderProps;
export type AccordionTriggerProps = AccordionPrimitive.AccordionTriggerProps;
export type AccordionContentProps = AccordionPrimitive.AccordionContentProps;
