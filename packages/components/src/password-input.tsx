"use client";

import { cn, FOCUS_OUTLINE_CLASS } from "@anbase/ui";
import { Eye, EyeOff } from "lucide-react";
import { forwardRef, useState } from "react";
import { Input, type InputProps } from "./input";

export const PASSWORD_INPUT_PURPOSES = ["password", "secret"] as const;
export type PasswordInputPurpose = (typeof PASSWORD_INPUT_PURPOSES)[number];

/**
 * `secret` is for an API key or token rather than a credential a person
 * remembers: monospace so character runs stay countable, and autoComplete
 * forced off so a password manager does not offer to fill or save it.
 */
const PURPOSE_CLASSES: Record<PasswordInputPurpose, string> = {
  password: "",
  secret: "font-mono",
};

export type PasswordInputProps = Omit<InputProps, "type"> & {
  purpose?: PasswordInputPurpose;
};

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className, purpose = "password", autoComplete, ...props }, ref) => {
    const [revealed, setRevealed] = useState(false);
    return (
      <div className="relative">
        <Input
          ref={ref}
          type={revealed ? "text" : "password"}
          autoComplete={purpose === "secret" ? "off" : autoComplete}
          className={cn("pr-9", PURPOSE_CLASSES[purpose], className)}
          {...props}
        />
        <button
          type="button"
          onClick={() => setRevealed((current) => !current)}
          aria-label={revealed ? "Hide" : "Show"}
          aria-pressed={revealed}
          className={cn(
            "absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
            FOCUS_OUTLINE_CLASS,
          )}
        >
          {revealed ? (
            <EyeOff className="size-4" aria-hidden="true" />
          ) : (
            <Eye className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = "PasswordInput";
