"use client";

import { cn } from "@anbase/ui";
import type { HTMLAttributes } from "react";
import { forwardRef, useCallback, useId, useMemo, useState } from "react";
import { FormItemContext } from "./form-context";

export type FormItemProps = HTMLAttributes<HTMLDivElement> & {
  hasDescription?: boolean;
};

export const FormItem = forwardRef<HTMLDivElement, FormItemProps>(
  ({ className, hasDescription = false, ...props }, ref) => {
    const id = useId();
    const [mountedDescriptions, setMountedDescriptions] = useState(0);

    const registerDescription = useCallback(() => {
      setMountedDescriptions((count) => count + 1);
      return () => setMountedDescriptions((count) => count - 1);
    }, []);

    const context = useMemo(
      () => ({
        id,
        hasDescription: hasDescription || mountedDescriptions > 0,
        registerDescription,
      }),
      [id, hasDescription, mountedDescriptions, registerDescription],
    );

    return (
      <FormItemContext.Provider value={context}>
        <div ref={ref} className={cn("grid gap-2", className)} {...props} />
      </FormItemContext.Provider>
    );
  },
);
FormItem.displayName = "FormItem";
