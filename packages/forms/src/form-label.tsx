"use client";

import { cn } from "@anbase/ui";
import type { LabelHTMLAttributes } from "react";
import { forwardRef } from "react";
import { useFormField } from "./form-context";

export type FormLabelProps = LabelHTMLAttributes<HTMLLabelElement>;

export const FormLabel = forwardRef<HTMLLabelElement, FormLabelProps>(
  ({ className, children, ...props }, ref) => {
    const { error, formItemId } = useFormField();

    return (
      <label
        ref={ref}
        htmlFor={formItemId}
        className={cn(
          "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
          error && "text-destructive",
          className,
        )}
        {...props}
      >
        {children}
      </label>
    );
  },
);
FormLabel.displayName = "FormLabel";
