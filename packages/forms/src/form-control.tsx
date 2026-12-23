"use client";

import { Slot, type SlotProps } from "@anbase/primitives";
import { forwardRef } from "react";
import { useFormField } from "./form-context";

export type FormControlProps = SlotProps;

export const FormControl = forwardRef<HTMLElement, FormControlProps>(
  (props, ref) => {
    const {
      error,
      formItemId,
      formDescriptionId,
      formMessageId,
      hasDescription,
    } = useFormField();
    const describedBy: string[] = [];
    if (hasDescription) {
      describedBy.push(formDescriptionId);
    }
    if (error) {
      describedBy.push(formMessageId);
    }

    return (
      <Slot
        ref={ref}
        id={formItemId}
        aria-describedby={describedBy.join(" ") || undefined}
        aria-invalid={!!error}
        {...props}
      />
    );
  },
);
FormControl.displayName = "FormControl";
