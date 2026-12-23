"use client";

import { cn } from "@anbase/ui";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { Label } from "./label";
import { Separator } from "./separator";

export function FieldSet({ className, ...props }: ComponentProps<"fieldset">) {
  return (
    <fieldset
      data-slot="field-set"
      className={cn(
        "flex flex-col gap-6",
        "has-[>[data-slot=checkbox-group]]:gap-3 has-[>[data-slot=radio-group]]:gap-3",
        className,
      )}
      {...props}
    />
  );
}

export const FIELD_LEGEND_VARIANTS = ["legend", "label"] as const;
export type FieldLegendVariant = (typeof FIELD_LEGEND_VARIANTS)[number];

export type FieldLegendProps = ComponentProps<"legend"> & {
  variant?: FieldLegendVariant;
};

export function FieldLegend({
  className,
  variant = "legend",
  ...props
}: FieldLegendProps) {
  return (
    <legend
      data-slot="field-legend"
      data-variant={variant}
      className={cn(
        "mb-3 font-medium",
        "data-[variant=legend]:text-base",
        "data-[variant=label]:text-sm",
        className,
      )}
      {...props}
    />
  );
}

type FieldGroupStyle = CSSProperties &
  Partial<Record<"--field-label-width", string>>;

export type FieldGroupProps = ComponentProps<"div"> & {
  labelWidth?: string;
};

export function FieldGroup({
  className,
  style,
  labelWidth,
  ...props
}: FieldGroupProps) {
  const groupStyle: FieldGroupStyle = {
    ...style,
    "--field-label-width": labelWidth,
  };

  return (
    <div
      data-slot="field-group"
      data-label-width={labelWidth}
      style={groupStyle}
      className={cn(
        "group/field-group @container/field-group flex w-full flex-col gap-7 data-[slot=checkbox-group]:gap-3 [&>[data-slot=field-group]]:gap-4",
        className,
      )}
      {...props}
    />
  );
}

export const FIELD_ORIENTATIONS = [
  "vertical",
  "horizontal",
  "responsive",
] as const;
export type FieldOrientation = (typeof FIELD_ORIENTATIONS)[number];

const fieldVariants = cva(
  "group/field flex w-full gap-3 data-[invalid=true]:text-destructive",
  {
    variants: {
      orientation: {
        vertical: "flex-col [&>*]:w-full [&>.sr-only]:w-auto",
        horizontal: [
          "flex-row items-center",
          "[&>[data-slot=field-label]]:flex-auto",
          "group-data-[label-width]/field-group:[&>[data-slot=field-label]]:w-(--field-label-width) group-data-[label-width]/field-group:[&>[data-slot=field-label]]:flex-none",
          "has-[>[data-slot=field-content]]:items-start has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
        ].join(" "),
        responsive: [
          "flex-col [&>*]:w-full [&>.sr-only]:w-auto @md/field-group:flex-row @md/field-group:items-center @md/field-group:[&>*]:w-auto",
          "@md/field-group:[&>[data-slot=field-label]]:flex-auto",
          "@md/field-group:has-[>[data-slot=field-content]]:items-start @md/field-group:has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
        ].join(" "),
      },
    },
    defaultVariants: {
      orientation: "vertical",
    },
  },
);

export type FieldProps = ComponentProps<"div"> &
  VariantProps<typeof fieldVariants>;

export function Field({
  className,
  orientation = "vertical",
  ...props
}: FieldProps) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a <fieldset> groups multiple controls under one legend - Field wraps a single control, and FieldSet (a real <fieldset>) already owns that role one level up.
    <div
      role="group"
      data-slot="field"
      data-orientation={orientation}
      className={cn(fieldVariants({ orientation }), className)}
      {...props}
    />
  );
}

export function FieldContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="field-content"
      className={cn(
        "group/field-content flex flex-1 flex-col gap-1.5 leading-snug",
        className,
      )}
      {...props}
    />
  );
}

export function FieldLabel({
  className,
  ...props
}: ComponentProps<typeof Label>) {
  return (
    <Label
      data-slot="field-label"
      className={cn(
        "group/field-label peer/field-label flex w-fit gap-2 leading-snug group-data-[disabled=true]/field:opacity-50",
        "has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col has-[>[data-slot=field]]:rounded-md has-[>[data-slot=field]]:border-(length:--border-width) [&>*]:data-[slot=field]:p-4",
        "has-data-[state=checked]:bg-primary/5 has-data-[state=checked]:border-primary dark:has-data-[state=checked]:bg-primary/10",
        className,
      )}
      {...props}
    />
  );
}

export function FieldTitle({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="field-title"
      className={cn(
        "flex w-fit items-center gap-2 text-sm leading-snug font-medium group-data-[disabled=true]/field:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function FieldDescription({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="field-description"
      className={cn(
        "text-sm leading-normal font-normal text-muted-foreground group-has-[[data-orientation=horizontal]]/field:text-balance",
        "last:mt-0 nth-last-2:-mt-1 [[data-variant=legend]+&]:-mt-1.5",
        "[&>a:hover]:text-primary-text [&>a]:underline [&>a]:underline-offset-4",
        className,
      )}
      {...props}
    />
  );
}

export function FieldSeparator({
  children,
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="field-separator"
      data-content={!!children}
      className={cn(
        "relative -my-2 h-5 text-sm group-data-[variant=outline]/field-group:-mb-2",
        className,
      )}
      {...props}
    >
      <Separator className="absolute inset-0 top-1/2" />
      {children && (
        <span
          data-slot="field-separator-content"
          className="relative mx-auto block w-fit bg-background px-2 text-muted-foreground"
        >
          {children}
        </span>
      )}
    </div>
  );
}

export interface FieldErrorMessage {
  message?: string;
}

export type FieldErrorProps = ComponentProps<"div"> & {
  errors?: ReadonlyArray<FieldErrorMessage | undefined>;
};

export function FieldError({
  className,
  children,
  errors,
  ...props
}: FieldErrorProps) {
  const content = fieldErrorContent(children, errors);

  if (!content) {
    return null;
  }

  return (
    <div
      role="alert"
      data-slot="field-error"
      className={cn("text-sm font-normal text-destructive", className)}
      {...props}
    >
      {content}
    </div>
  );
}

function fieldErrorContent(
  children: ReactNode,
  errors: ReadonlyArray<FieldErrorMessage | undefined> | undefined,
): ReactNode {
  if (children) {
    return children;
  }
  if (!errors?.length) {
    return null;
  }

  const uniqueMessages = [
    ...new Set(errors.map((error) => error?.message)),
  ].filter((message): message is string => Boolean(message));

  if (uniqueMessages.length === 1) {
    return uniqueMessages[0];
  }

  return (
    <ul className="ml-4 flex list-disc flex-col gap-1">
      {uniqueMessages.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}
