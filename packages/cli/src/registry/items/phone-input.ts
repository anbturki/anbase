import { REGISTRY_DEPENDENCY_SPECS, spec } from "../dependency-specs";
import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import { Input, type InputProps } from "@anbase/components";
import { cn } from "@anbase/ui";
import "react-phone-number-input/style.css";
import RPNInputClass, { type Value } from "react-phone-number-input";
import {
  type ComponentProps,
  type CSSProperties,
  forwardRef,
  type ForwardRefExoticComponent,
  type RefAttributes,
} from "react";

type RPNInputProps = ComponentProps<typeof RPNInputClass>;

// Typed as a class component, but the default export is a forwardRef whose ref
// lands on the <input/> (modules/PhoneInputWithCountry.js, react-phone-number-input 3.4).
const RPNInput = RPNInputClass as unknown as ForwardRefExoticComponent<
  RPNInputProps & RefAttributes<HTMLInputElement>
>;

export type PhoneInputProps = Omit<RPNInputProps, "onChange"> & {
  onChange?: (value: Value | undefined) => void;
};

/**
 * Overrides the library's own CSS custom properties
 * (catamphetamine.gitlab.io/react-phone-number-input) to read off
 * @anbase/ui's tokens, so the flag border and focus outline follow the
 * app's theme instead of the library's hardcoded defaults.
 */
const THEME_STYLE = {
  "--PhoneInputCountryFlag-borderColor": "var(--border)",
  "--PhoneInputCountrySelectArrow-color": "var(--muted-foreground)",
  "--PhoneInput-color--focus": "var(--ring)",
} as CSSProperties;

export const PhoneInput = forwardRef<HTMLInputElement, PhoneInputProps>(
  ({ className, onChange, ...props }, ref) => {
    return (
      <RPNInput
        className={cn("flex items-center gap-2", className)}
        style={THEME_STYLE}
        flagComponent={FlagComponent}
        inputComponent={PhoneInputField}
        ref={ref}
        onChange={(value) => onChange?.(value)}
        {...props}
      />
    );
  },
);
PhoneInput.displayName = "PhoneInput";

const PhoneInputField = forwardRef<HTMLInputElement, InputProps>(({ className, ...props }, ref) => (
  <Input ref={ref} type="tel" className={cn("rounded-l-none", className)} {...props} />
));
PhoneInputField.displayName = "PhoneInputField";

function FlagComponent({ country, countryName }: { country: string; countryName: string }) {
  return (
    <span className="flex h-4 w-6 items-center justify-center overflow-hidden rounded-sm bg-muted text-[0.6rem] uppercase text-muted-foreground" title={countryName}>
      {country}
    </span>
  );
}
`;

const phoneInputItem: RegistryItem = {
  id: "phone-input",
  name: "PhoneInput (react-phone-number-input)",
  description:
    "International phone number input on react-phone-number-input, with the text field swapped for @anbase/components' Input and the flag/focus colors themed off @anbase/ui's tokens.",
  dependencies: [spec(REGISTRY_DEPENDENCY_SPECS.reactPhoneNumberInput)],
  files: [{ target: "src/components/ui/phone-input.tsx", content: CONTENT }],
};

export default phoneInputItem;
