"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  type SelectTriggerStyledProps,
  SelectValue,
} from "@anbase/components";
import type { ReactNode } from "react";
import type { FieldPath, FieldValues } from "react-hook-form";
import { FormControl } from "./form-control";
import {
  type FormComposedFieldProps,
  FormFieldShell,
  toSelectValue,
} from "./form-field-shell";

export type FormSelectOption = {
  value: string;
  label: ReactNode;
};

export type FormSelectFieldProps<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues,
> = FormComposedFieldProps<TFieldValues, TName, TTransformedValues> &
  Pick<
    SelectTriggerStyledProps,
    "variant" | "size" | "rounded" | "className"
  > & {
    options: readonly FormSelectOption[];
    placeholder?: string;
    disabled?: boolean;
  };

export function FormSelectField<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues,
>({
  name,
  control,
  rules,
  label,
  description,
  options,
  placeholder,
  disabled,
  variant,
  size,
  rounded,
  className,
}: FormSelectFieldProps<TFieldValues, TName, TTransformedValues>) {
  return (
    <FormFieldShell
      name={name}
      control={control}
      rules={rules}
      label={label}
      description={description}
      renderControl={(field) => (
        <Select
          name={field.name}
          value={toSelectValue(field.value)}
          onValueChange={field.onChange}
          disabled={disabled || field.disabled}
        >
          <FormControl>
            <SelectTrigger
              ref={field.ref}
              onBlur={field.onBlur}
              variant={variant}
              size={size}
              rounded={rounded}
              className={className}
            >
              <SelectValue placeholder={placeholder} />
            </SelectTrigger>
          </FormControl>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    />
  );
}
