"use client";

import {
  AlertDialogAction as AlertDialogActionPrimitive,
  type AlertDialogActionProps,
  AlertDialogCancel as AlertDialogCancelPrimitive,
  type AlertDialogCancelProps,
  AlertDialogContent as AlertDialogContentPrimitive,
  type AlertDialogContentProps,
  AlertDialogDescription,
  AlertDialogOverlay as AlertDialogOverlayPrimitive,
  type AlertDialogOverlayProps,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@anbase/primitives";
import { BORDER_WIDTH_CLASSES, cn } from "@anbase/ui";
import type {
  ComponentProps,
  ForwardRefExoticComponent,
  RefAttributes,
} from "react";
import { forwardRef } from "react";
import { buttonVariants } from "./button";

export {
  AlertDialogDescription,
  AlertDialogPortal,
  AlertDialogRoot as AlertDialog,
  AlertDialogTitle,
  AlertDialogTrigger,
};

export type AlertDialogContentStyledProps = AlertDialogContentProps & {
  /** Restyles the scrim rendered behind this content, e.g. to lighten or darken it. */
  overlayClassName?: string;
};

export const AlertDialogOverlay: ForwardRefExoticComponent<
  AlertDialogOverlayProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, AlertDialogOverlayProps>(
  ({ className, ...props }, ref) => (
    <AlertDialogOverlayPrimitive
      ref={ref}
      className={cn(
        "fixed inset-0 z-50 bg-overlay/80 transition-opacity",
        className,
      )}
      {...props}
    />
  ),
);
AlertDialogOverlay.displayName = "AlertDialogOverlay";

export const AlertDialogContent: ForwardRefExoticComponent<
  AlertDialogContentStyledProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, AlertDialogContentStyledProps>(
  ({ className, overlayClassName, ...props }, ref) => (
    <AlertDialogPortal>
      <AlertDialogOverlay className={overlayClassName} />
      <AlertDialogContentPrimitive
        ref={ref}
        className={cn(
          `fixed left-1/2 top-1/2 z-50 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border bg-popover p-(--dialog-padding) text-popover-foreground shadow-lg`,
          className,
        )}
        {...props}
      />
    </AlertDialogPortal>
  ),
);
AlertDialogContent.displayName = "AlertDialogContent";

export function AlertDialogHeader({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  );
}

export function AlertDialogFooter({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  );
}

export const AlertDialogAction: ForwardRefExoticComponent<
  AlertDialogActionProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, AlertDialogActionProps>(
  ({ className, ...props }, ref) => (
    <AlertDialogActionPrimitive
      ref={ref}
      className={cn(buttonVariants({}), className)}
      {...props}
    />
  ),
);
AlertDialogAction.displayName = "AlertDialogAction";

export const AlertDialogCancel: ForwardRefExoticComponent<
  AlertDialogCancelProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, AlertDialogCancelProps>(
  ({ className, ...props }, ref) => (
    <AlertDialogCancelPrimitive
      ref={ref}
      className={cn(
        buttonVariants({ variant: "outline" }),
        "mt-2 sm:mt-0",
        className,
      )}
      {...props}
    />
  ),
);
AlertDialogCancel.displayName = "AlertDialogCancel";
