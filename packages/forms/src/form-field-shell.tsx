"use client";

import type { ReactElement, ReactNode } from "react";
import type {
  ControllerRenderProps,
  FieldPath,
  FieldValues,
  UseControllerProps,
} from "react-hook-form";
import { FormDescription } from "./form-description";
import { FormField } from "./form-field";
import { FormItem } from "./form-item";
import { FormLabel } from "./form-label";
import { FormMessage } from "./form-message";

export type FormComposedFieldProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  TTransformedValues,
> = Pick<
  UseControllerProps<TFieldValues, TName, TTransformedValues>,
  "name" | "control" | "rules"
> & {
  label: ReactNode;
  description?: ReactNode;
};

export type FieldBoundProp =
  | "name"
  | "value"
  | "defaultValue"
  | "onChange"
  | "onBlur";

type FormFieldShellProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  TTransformedValues,
> = FormComposedFieldProps<TFieldValues, TName, TTransformedValues> & {
  renderControl: (
    field: ControllerRenderProps<TFieldValues, TName>,
  ) => ReactElement;
};

export function FormFieldShell<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  TTransformedValues,
>({
  name,
  control,
  rules,
  label,
  description,
  renderControl,
}: FormFieldShellProps<TFieldValues, TName, TTransformedValues>) {
  return (
    <FormField
      name={name}
      control={control}
      rules={rules}
      render={({ field }) => (
        <FormItem hasDescription={Boolean(description)}>
          <FormLabel>{label}</FormLabel>
          {renderControl(field)}
          {description ? (
            <FormDescription>{description}</FormDescription>
          ) : null}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export function toTextValue(value: unknown): string | number {
  if (typeof value === "string" || typeof value === "number") {
    return value;
  }
  return "";
}

export function toSelectValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  return "";
}
