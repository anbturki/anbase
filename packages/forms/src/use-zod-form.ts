"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  type UseFormProps,
  type UseFormReturn,
  useForm,
} from "react-hook-form";
import type { z } from "zod";

type ZodFormInput<TShape extends z.ZodRawShape> = z.input<z.ZodObject<TShape>>;
type ZodFormOutput<TShape extends z.ZodRawShape> = z.output<
  z.ZodObject<TShape>
>;

/**
 * Generic over the object's shape, not the schema type: constraining to
 * `z.ZodObject<TShape>` on both sides lets `z4.input<T>`/`z4.output<T>` in
 * zodResolver's own overload unify with useForm's generics without a cast.
 */
export function useZodForm<TShape extends z.ZodRawShape>(
  schema: z.ZodObject<TShape>,
  options?: Omit<
    UseFormProps<ZodFormInput<TShape>, unknown, ZodFormOutput<TShape>>,
    "resolver"
  >,
): UseFormReturn<ZodFormInput<TShape>, unknown, ZodFormOutput<TShape>> {
  return useForm<ZodFormInput<TShape>, unknown, ZodFormOutput<TShape>>({
    ...options,
    resolver: zodResolver(schema),
  });
}
