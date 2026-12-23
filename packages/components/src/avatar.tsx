"use client";

import {
  AvatarFallback as AvatarFallbackPrimitive,
  type AvatarFallbackProps,
  AvatarImage as AvatarImagePrimitive,
  type AvatarImageProps,
  AvatarRoot,
  type AvatarRootProps,
} from "@anbase/primitives";
import { cn } from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { forwardRef } from "react";
import { squareControlClassName } from "./lib/variants";

const avatarVariants = cva(
  "relative flex shrink-0 overflow-hidden rounded-full",
  {
    variants: {
      size: {
        sm: squareControlClassName("sm"),
        md: squareControlClassName("md"),
        lg: squareControlClassName("lg"),
      },
    },
    defaultVariants: {
      size: "md",
    },
  },
);

export type AvatarProps = AvatarRootProps & VariantProps<typeof avatarVariants>;

export const Avatar: ForwardRefExoticComponent<
  AvatarProps & RefAttributes<HTMLSpanElement>
> = forwardRef<HTMLSpanElement, AvatarProps>(
  ({ className, size, ...props }, ref) => (
    <AvatarRoot
      ref={ref}
      className={cn(avatarVariants({ size, className }))}
      {...props}
    />
  ),
);
Avatar.displayName = "Avatar";

export const AvatarImage: ForwardRefExoticComponent<
  AvatarImageProps & RefAttributes<HTMLImageElement>
> = forwardRef<HTMLImageElement, AvatarImageProps>(
  ({ className, ...props }, ref) => (
    <AvatarImagePrimitive
      ref={ref}
      className={cn("aspect-square h-full w-full", className)}
      {...props}
    />
  ),
);
AvatarImage.displayName = "AvatarImage";

export const AvatarFallback: ForwardRefExoticComponent<
  AvatarFallbackProps & RefAttributes<HTMLSpanElement>
> = forwardRef<HTMLSpanElement, AvatarFallbackProps>(
  ({ className, ...props }, ref) => (
    <AvatarFallbackPrimitive
      ref={ref}
      className={cn(
        "flex h-full w-full items-center justify-center rounded-full bg-muted",
        className,
      )}
      {...props}
    />
  ),
);
AvatarFallback.displayName = "AvatarFallback";
