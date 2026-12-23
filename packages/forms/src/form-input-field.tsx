"use client";

import { Input, type InputProps } from "@anbase/components";
import type { FieldPath, FieldValues } from "react-hook-form";
import { FormControl } from "./form-control";
import {
  type FieldBoundProp,
  type FormComposedFieldProps,
  FormFieldShell,
  toTextValue,
} from "./form-field-shell";

export type FormInputFieldProps<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues,
> = FormComposedFieldProps<TFieldValues, TName, TTransformedValues> &
  Omit<InputProps, FieldBoundProp>;

export function FormInputField<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues,
>({
  name,
  control,
  rules,
  label,
  description,
  disabled,
  ...inputProps
}: FormInputFieldProps<TFieldValues, TName, TTransformedValues>) {
  return (
    <FormFieldShell
      name={name}
      control={control}
      rules={rules}
      label={label}
      description={description}
      renderControl={(field) => (
        <FormControl>
          <Input
            {...inputProps}
            ref={field.ref}
            name={field.name}
            value={toTextValue(field.value)}
            onChange={field.onChange}
            onBlur={field.onBlur}
            disabled={disabled || field.disabled}
          />
        </FormControl>
      )}
    />
  );
}
