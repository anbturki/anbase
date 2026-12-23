"use client";

import { Textarea, type TextareaProps } from "@anbase/components";
import type { FieldPath, FieldValues } from "react-hook-form";
import { FormControl } from "./form-control";
import {
  type FieldBoundProp,
  type FormComposedFieldProps,
  FormFieldShell,
  toTextValue,
} from "./form-field-shell";

export type FormTextareaFieldProps<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues,
> = FormComposedFieldProps<TFieldValues, TName, TTransformedValues> &
  Omit<TextareaProps, FieldBoundProp>;

export function FormTextareaField<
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
  ...textareaProps
}: FormTextareaFieldProps<TFieldValues, TName, TTransformedValues>) {
  return (
    <FormFieldShell
      name={name}
      control={control}
      rules={rules}
      label={label}
      description={description}
      renderControl={(field) => (
        <FormControl>
          <Textarea
            {...textareaProps}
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
