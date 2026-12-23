"use client";

import {
  AccordionContent as AccordionContentPrimitive,
  type AccordionContentProps,
  AccordionHeader,
  AccordionItem as AccordionItemPrimitive,
  type AccordionItemProps,
  AccordionRoot,
  AccordionTrigger as AccordionTriggerPrimitive,
  type AccordionTriggerProps,
} from "@anbase/primitives";
import {
  BORDER_WIDTH_CLASSES,
  cn,
  FOCUS_OUTLINE_CLASS,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import { ChevronDown } from "lucide-react";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { forwardRef } from "react";

export { AccordionRoot as Accordion };

export const AccordionItem: ForwardRefExoticComponent<
  AccordionItemProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, AccordionItemProps>(
  ({ className, ...props }, ref) => (
    <AccordionItemPrimitive
      ref={ref}
      className={cn(`${BORDER_WIDTH_CLASSES.bottom} border-border`, className)}
      {...props}
    />
  ),
);
AccordionItem.displayName = "AccordionItem";

export const AccordionTrigger: ForwardRefExoticComponent<
  AccordionTriggerProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, AccordionTriggerProps>(
  ({ className, children, ...props }, ref) => (
    <AccordionHeader className="flex">
      <AccordionTriggerPrimitive
        ref={ref}
        className={cn(
          `flex flex-1 items-center justify-between py-4 text-sm font-medium transition-[transform,color,background-color] ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_OUTLINE_CLASS} hover:underline [&[data-state=open]>svg]:rotate-180`,
          className,
        )}
        {...props}
      >
        {children}
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200" />
      </AccordionTriggerPrimitive>
    </AccordionHeader>
  ),
);
AccordionTrigger.displayName = "AccordionTrigger";

export const AccordionContent: ForwardRefExoticComponent<
  AccordionContentProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, AccordionContentProps>(
  ({ className, children, ...props }, ref) => (
    <AccordionContentPrimitive
      ref={ref}
      className="overflow-hidden text-sm data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down"
      {...props}
    >
      <div className={cn("pb-4 pt-0", className)}>{children}</div>
    </AccordionContentPrimitive>
  ),
);
AccordionContent.displayName = "AccordionContent";
