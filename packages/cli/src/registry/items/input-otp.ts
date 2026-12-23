import { REGISTRY_DEPENDENCY_SPECS, spec } from "../dependency-specs";
import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import { cn, RING_WIDTH_CLASSES } from "@anbase/ui";
import { OTPInput, OTPInputContext } from "input-otp";
import { Minus } from "lucide-react";
import { type ComponentProps, useContext } from "react";

export function InputOTP({
  className,
  containerClassName,
  ...props
}: ComponentProps<typeof OTPInput> & { containerClassName?: string }) {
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

export function InputOTPSlot({
  index,
  className,
  ...props
}: ComponentProps<"div"> & { index: number }) {
  const inputOTPContext = useContext(OTPInputContext);
  const { char, hasFakeCaret, isActive } =
    inputOTPContext?.slots[index] ?? {};

  return (
    <div
      data-slot="input-otp-slot"
      data-active={isActive}
      className={cn(
        \`relative flex h-9 w-9 items-center justify-center border-y border-r border-input text-sm shadow-xs transition-all outline-hidden first:rounded-l-md first:border-l last:rounded-r-md aria-invalid:border-destructive data-[active=true]:z-10 data-[active=true]:border-ring data-[active=true]:aria-invalid:border-destructive \${RING_WIDTH_CLASSES.focusVisible} data-[active=true]:ring-ring/50 data-[active=true]:aria-invalid:ring-destructive/20\`,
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

export function InputOTPSeparator({ ...props }: ComponentProps<"div">) {
  return (
    <div data-slot="input-otp-separator" aria-hidden="true" {...props}>
      <Minus />
    </div>
  );
}
`;

const inputOtpItem: RegistryItem = {
  id: "input-otp",
  name: "InputOTP",
  description:
    "One-time-passcode input on the input-otp library, slots styled off @anbase/ui's ring-width token.",
  dependencies: [spec(REGISTRY_DEPENDENCY_SPECS.inputOtp)],
  files: [{ target: "src/components/ui/input-otp.tsx", content: CONTENT }],
};

export default inputOtpItem;
