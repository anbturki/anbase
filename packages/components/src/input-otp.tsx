"use client";

import {
  CONTROL_FONT_CLASSES,
  CONTROL_SQUARE_CLASSES,
  cn,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import { OTPInput, OTPInputContext } from "input-otp";
import { Minus } from "lucide-react";
import { type ComponentProps, useContext } from "react";
import type { ComponentSize } from "./lib/variants";

export type InputOTPProps = ComponentProps<typeof OTPInput> & {
  containerClassName?: string;
};

export function InputOTP({
  className,
  containerClassName,
  ...props
}: InputOTPProps) {
  return (
    <OTPInput
      data-slot="input-otp"
      containerClassName={cn(
        "flex items-center gap-2 has-disabled:opacity-50",
        containerClassName,
      )}
      className={cn("disabled:cursor-not-allowed", className)}
      {...props}
    />
  );
}

export function InputOTPGroup({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="input-otp-group"
      className={cn("flex items-center", className)}
      {...props}
    />
  );
}

export type InputOTPSlotProps = ComponentProps<"div"> & {
  index: number;
  size?: ComponentSize;
};

export function InputOTPSlot({
  index,
  size = "md",
  className,
  ...props
}: InputOTPSlotProps) {
  const inputOTPContext = useContext(OTPInputContext);
  const { char, hasFakeCaret, isActive } = inputOTPContext?.slots[index] ?? {};

  return (
    <div
      data-slot="input-otp-slot"
      data-active={isActive}
      className={cn(
        `relative flex items-center justify-center border-y border-r border-input shadow-xs transition-all outline-hidden first:rounded-l-md first:border-l last:rounded-r-md aria-invalid:border-destructive data-[active=true]:z-10 data-[active=true]:border-ring data-[active=true]:aria-invalid:border-destructive ${RING_WIDTH_CLASSES.focusVisible} data-[active=true]:ring-ring/50 data-[active=true]:aria-invalid:ring-destructive/20`,
        CONTROL_SQUARE_CLASSES[size],
        CONTROL_FONT_CLASSES[size],
        className,
      )}
      {...props}
    >
      {char}
      {hasFakeCaret && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-4 w-px animate-caret-blink bg-foreground duration-1000" />
        </div>
      )}
    </div>
  );
}

export function InputOTPSeparator(props: ComponentProps<"div">) {
  return (
    <div data-slot="input-otp-separator" aria-hidden="true" {...props}>
      <Minus />
    </div>
  );
}
