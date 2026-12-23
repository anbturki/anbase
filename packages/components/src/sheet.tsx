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
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import {
  type ComponentProps,
  type ForwardRefExoticComponent,
  forwardRef,
  type RefAttributes,
} from "react";
import { hasChildOfType } from "./lib/has-child-of-type";

export {
  DialogClose as SheetClose,
  DialogDescription as SheetDescription,
  DialogPortal as SheetPortal,
  DialogRoot as SheetRoot,
  DialogTitle as SheetTitle,
  DialogTrigger as SheetTrigger,
};

export const SHEET_SIDES = ["top", "right", "bottom", "left"] as const;
export type SheetSide = (typeof SHEET_SIDES)[number];

export const SheetOverlay: ForwardRefExoticComponent<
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
SheetOverlay.displayName = "SheetOverlay";

const sheetVariants = cva(
  "fixed z-50 flex flex-col gap-4 border-border bg-popover p-(--sheet-padding) text-popover-foreground shadow-lg",
  {
    variants: {
      side: {
        top: `inset-x-0 top-0 ${BORDER_WIDTH_CLASSES.bottom}`,
        bottom: `inset-x-0 bottom-0 ${BORDER_WIDTH_CLASSES.top}`,
        left: `inset-y-0 left-0 h-full w-3/4 ${BORDER_WIDTH_CLASSES.right} sm:max-w-sm`,
        right: `inset-y-0 right-0 h-full w-3/4 ${BORDER_WIDTH_CLASSES.left} sm:max-w-sm`,
      },
    },
    defaultVariants: {
      side: "right",
    },
  },
);

export type SheetContentProps = DialogContentProps &
  VariantProps<typeof sheetVariants> & {
    /** Restyles the scrim rendered behind this content, e.g. to lighten or darken it. */
    overlayClassName?: string;
    showCloseButton?: boolean;
    /** Any CSS length, e.g. `"50%"`. Caps the sheet (useful for `top`/`bottom`) and scrolls the children inside it. With a direct `SheetBody` child, only that body scrolls and the header/footer stay pinned. */
    maxHeight?: string;
  };

const SHEET_BODY_CLASSES =
  "-mx-(--sheet-padding) flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-(--sheet-padding)";

const SHEET_STATIC_BODY_CLASSES =
  "-mx-(--sheet-padding) flex min-h-0 flex-1 flex-col gap-4 px-(--sheet-padding)";

export const SheetContent: ForwardRefExoticComponent<
  SheetContentProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, SheetContentProps>(
  (
    {
      className,
      side,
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
        <SheetOverlay className={overlayClassName} />
        <DialogContentPrimitive
          ref={ref}
          className={cn(
            sheetVariants({ side }),
            bounded && "overflow-hidden",
            className,
          )}
          style={bounded ? { ...style, maxHeight } : style}
          {...props}
        >
          {bounded && !hasChildOfType(children, SheetBody) ? (
            <div data-slot="sheet-body" className={SHEET_BODY_CLASSES}>
              {children}
            </div>
          ) : (
            children
          )}
          {showCloseButton ? (
            <DialogClose
              className={`absolute right-[var(--sheet-close-right,var(--sheet-close-offset))] top-[var(--sheet-close-top,var(--sheet-close-offset))] opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-hidden ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring disabled:pointer-events-none`}
            >
              <X className="size-[var(--sheet-close-icon-size,calc(var(--spacing)*4))]" />
              <span className="sr-only">Close</span>
            </DialogClose>
          ) : null}
        </DialogContentPrimitive>
      </DialogPortal>
    );
  },
);
SheetContent.displayName = "SheetContent";

export function SheetHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn(
        "flex flex-col gap-[var(--sheet-header-gap,calc(var(--spacing)*1.5))] p-[var(--sheet-header-padding,var(--sheet-section-padding))]",
        className,
      )}
      {...props}
    />
  );
}

export function SheetFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        "mt-auto flex flex-col gap-[var(--sheet-footer-gap,calc(var(--spacing)*2))] p-[var(--sheet-footer-padding,var(--sheet-section-padding))]",
        className,
      )}
      {...props}
    />
  );
}

export type SheetBodyProps = ComponentProps<"div"> & {
  scrollable?: boolean;
};

export function SheetBody({
  className,
  scrollable = true,
  ...props
}: SheetBodyProps) {
  return (
    <div
      data-slot="sheet-body"
      className={cn(
        scrollable ? SHEET_BODY_CLASSES : SHEET_STATIC_BODY_CLASSES,
        className,
      )}
      {...props}
    />
  );
}
