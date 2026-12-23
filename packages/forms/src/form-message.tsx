"use client";

import { cn } from "@anbase/ui";
import type { HTMLAttributes } from "react";
import { forwardRef } from "react";
import { useFormField } from "./form-context";

export type FormMessageProps = HTMLAttributes<HTMLParagraphElement>;

export const FormMessage = forwardRef<HTMLParagraphElement, FormMessageProps>(
  ({ className, children, ...props }, ref) => {
    const { error, formMessageId } = useFormField();
    const body = error ? String(error.message ?? "") : children;

    if (!body) {
      return null;
    }

    return (
      <p
        ref={ref}
        id={formMessageId}
        className={cn("text-sm font-medium text-destructive", className)}
        {...props}
      >
        {body}
      </p>
    );
  },
);
FormMessage.displayName = "FormMessage";
