"use client";

import { useCopyToClipboard } from "@anbase/hooks";
import { cn } from "@anbase/ui";
import { Check, Copy } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "./button";

export interface CopyButtonProps
  extends Omit<ComponentProps<typeof Button>, "onClick" | "children"> {
  /** Text written to the clipboard on click. */
  text: string;
  /** Label shown next to the icon. Ignored when `iconOnly`. */
  label?: string;
  /** Label shown briefly in place of `label` after a successful copy. */
  copiedLabel?: string;
  /** Render as a square icon-only button instead of a labeled one. */
  iconOnly?: boolean;
}

export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied",
  variant,
  size,
  iconOnly = false,
  className,
  ...props
}: CopyButtonProps) {
  const { copied, copy } = useCopyToClipboard();
  const Icon = copied ? Check : Copy;

  if (iconOnly) {
    return (
      <Button
        type="button"
        variant={variant ?? "ghost"}
        size={size ?? "icon"}
        onClick={() => copy(text)}
        aria-label={copied ? copiedLabel : label}
        className={cn("text-muted-foreground", className)}
        {...props}
      >
        <Icon />
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant={variant ?? "outline"}
      size={size ?? "sm"}
      onClick={() => copy(text)}
      className={cn("gap-1.5", className)}
      {...props}
    >
      <Icon />
      {copied ? copiedLabel : label}
    </Button>
  );
}
