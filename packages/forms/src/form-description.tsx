"use client";

import { cn } from "@anbase/ui";
import type { HTMLAttributes } from "react";
import { forwardRef, useLayoutEffect } from "react";
import { useFormField } from "./form-context";

export type FormDescriptionProps = HTMLAttributes<HTMLParagraphElement>;

export const FormDescription = forwardRef<
  HTMLParagraphElement,
  FormDescriptionProps
>(({ className, ...props }, ref) => {
  const { formDescriptionId, registerDescription } = useFormField();

  useLayoutEffect(registerDescription, [registerDescription]);

  return (
    <p
      ref={ref}
      id={formDescriptionId}
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
});
FormDescription.displayName = "FormDescription";
