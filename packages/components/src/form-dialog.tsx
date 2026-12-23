"use client";

import { cn } from "@anbase/ui";
import type { ReactNode } from "react";
import { Button } from "./button";
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from "./dialog";

export const FORM_DIALOG_MAX_WIDTHS = ["sm", "md", "lg", "xl", "2xl"] as const;
export type FormDialogMaxWidth = (typeof FORM_DIALOG_MAX_WIDTHS)[number];

const MAX_WIDTH_CLASSES: Record<FormDialogMaxWidth, string> = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-lg",
  xl: "sm:max-w-xl",
  "2xl": "sm:max-w-2xl",
};

type FormDialogOpenProps =
  | {
      open: boolean;
      onOpenChange: (open: boolean) => void;
      trigger?: ReactNode;
    }
  | {
      open?: never;
      /** Notified of open changes; the dialog manages its own open state. */
      onOpenChange?: (open: boolean) => void;
      /** Rendered through `DialogTrigger asChild`, so it must be a single element that accepts a ref, e.g. a `Button`. */
      trigger: ReactNode;
    };

export type FormDialogProps = FormDialogOpenProps & {
  title: ReactNode;
  description?: ReactNode;
  /** The form body. Scrolls independently so the footer stays visible on a tall form. */
  children: ReactNode;
  /** The `<form>` element's own `id` - the submit button targets it via `form={formId}` from outside the scrollable body. */
  formId: string;
  pending?: boolean;
  submitLabel?: string;
  /** Shown on the submit button in place of `submitLabel` while `pending`. */
  pendingLabel?: string;
  cancelLabel?: string;
  maxWidth?: FormDialogMaxWidth;
  /** Disables submit independent of `pending`, e.g. while the form is invalid. */
  submitDisabled?: boolean;
  hideSubmit?: boolean;
};

export function FormDialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  formId,
  pending = false,
  submitLabel = "Save",
  pendingLabel,
  cancelLabel = "Cancel",
  maxWidth = "lg",
  submitDisabled = false,
  hideSubmit = false,
}: FormDialogProps) {
  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent
        className={cn(
          "flex max-h-[var(--form-dialog-max-height,90vh)] flex-col overflow-hidden",
          MAX_WIDTH_CLASSES[maxWidth],
        )}
      >
        <DialogTitle>{title}</DialogTitle>
        {description ? (
          <DialogDescription>{description}</DialogDescription>
        ) : null}
        <div className="-mx-(--dialog-padding) flex-1 overflow-y-auto px-(--dialog-padding)">
          {children}
        </div>
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={pending}>
              {cancelLabel}
            </Button>
          </DialogClose>
          {hideSubmit ? null : (
            <Button
              type="submit"
              form={formId}
              disabled={pending || submitDisabled}
            >
              {pending && pendingLabel ? pendingLabel : submitLabel}
            </Button>
          )}
        </div>
      </DialogContent>
    </DialogRoot>
  );
}
