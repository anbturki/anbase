"use client";

import {
  DialogClose,
  DialogContent as DialogContentPrimitive,
  type DialogContentProps,
  DialogDescription,
  DialogOverlay as DialogOverlayPrimitive,
  type DialogOverlayProps,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from "@anbase/primitives";
import { BORDER_WIDTH_CLASSES, cn, RING_WIDTH_CLASSES } from "@anbase/ui";
import { X } from "lucide-react";
import {
  type ComponentProps,
  type ForwardRefExoticComponent,
  forwardRef,
  type RefAttributes,
} from "react";
import { hasChildOfType } from "./lib/has-child-of-type";

export type { DialogContentProps, DialogOverlayProps };
export {
  DialogClose,
  DialogDescription,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
};

export type DialogContentStyledProps = DialogContentProps & {
  /** Restyles the scrim rendered behind this content, e.g. to lighten or darken it. */
  overlayClassName?: string;
  showCloseButton?: boolean;
  /** Any CSS length, e.g. `"80%"` or `"32rem"`. Caps the content and scrolls the children inside it while the close button stays put. With a direct `DialogBody` child, only that body scrolls and the header/footer stay pinned. */
  maxHeight?: string;
};

export const DialogOverlay: ForwardRefExoticComponent<
  DialogOverlayProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, DialogOverlayProps>(
  ({ className, ...props }, ref) => (
    <DialogOverlayPrimitive
      ref={ref}
      className={cn(
        "fixed inset-0 z-50 bg-overlay/80 transition-opacity",
        className,
      )}
      {...props}
    />
  ),
);
DialogOverlay.displayName = "DialogOverlay";

const DIALOG_BODY_CLASSES =
  "-mx-(--dialog-padding) grid min-h-0 flex-1 gap-4 overflow-y-auto px-(--dialog-padding)";

const DIALOG_STATIC_BODY_CLASSES =
  "-mx-(--dialog-padding) grid min-h-0 flex-1 gap-4 px-(--dialog-padding)";

export const DialogContent: ForwardRefExoticComponent<
  DialogContentStyledProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, DialogContentStyledProps>(
  (
    {
      className,
      overlayClassName,
      showCloseButton = true,
      maxHeight,
      style,
      children,
      ...props
    },
    ref,
  ) => {
    const bounded = maxHeight !== undefined;
    return (
      <DialogPortal>
        <DialogOverlay className={overlayClassName} />
        <DialogContentPrimitive
          ref={ref}
          className={cn(
            `fixed left-1/2 top-1/2 z-50 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border bg-popover p-(--dialog-padding) text-popover-foreground shadow-lg`,
            bounded && "flex flex-col overflow-hidden",
            className,
          )}
          style={bounded ? { ...style, maxHeight } : style}
          {...props}
        >
          {bounded && !hasChildOfType(children, DialogBody) ? (
            <div data-slot="dialog-body" className={DIALOG_BODY_CLASSES}>
              {children}
            </div>
          ) : (
            children
          )}
          {showCloseButton ? (
            <DialogClose
              className={`absolute right-[var(--dialog-close-right,var(--dialog-close-offset))] top-[var(--dialog-close-top,var(--dialog-close-offset))] opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-hidden ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring disabled:pointer-events-none`}
            >
              <X className="size-[var(--dialog-close-icon-size,calc(var(--spacing)*4))]" />
              <span className="sr-only">Close</span>
            </DialogClose>
          ) : null}
        </DialogContentPrimitive>
      </DialogPortal>
    );
  },
);
DialogContent.displayName = "DialogContent";

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  );
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  );
}

export type DialogBodyProps = ComponentProps<"div"> & {
  scrollable?: boolean;
};

export function DialogBody({
  className,
  scrollable = true,
  ...props
}: DialogBodyProps) {
  return (
    <div
      data-slot="dialog-body"
      className={cn(
        scrollable ? DIALOG_BODY_CLASSES : DIALOG_STATIC_BODY_CLASSES,
        className,
      )}
      {...props}
    />
  );
}
