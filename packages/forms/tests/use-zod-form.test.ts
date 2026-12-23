import { describe, expect, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { z } from "zod";
import { useZodForm } from "../src/use-zod-form";

const signUpSchema = z.object({
  email: z.email("Invalid email"),
  age: z
    .string()
    .transform((value) => Number(value))
    .pipe(z.number().min(18, "Must be at least 18")),
});

describe("useZodForm", () => {
  test("invalid input produces the schema's own error messages", async () => {
    const { result } = renderHook(() => {
      const form = useZodForm(signUpSchema, {
        defaultValues: { email: "not-an-email", age: "5" },
      });
      const { errors } = form.formState;
      return { form, errors };
    });

    await act(async () => {
      await result.current.form.trigger();
    });

    expect(result.current.errors.email?.message).toBe("Invalid email");
    expect(result.current.errors.age?.message).toBe("Must be at least 18");
  });

  test("valid input parses through the resolver into the schema's output type", async () => {
    const { result } = renderHook(() => {
      const form = useZodForm(signUpSchema, {
        defaultValues: { email: "person@example.com", age: "21" },
      });
      const { errors } = form.formState;
      return { form, errors };
    });

    let submitted: z.output<typeof signUpSchema> | undefined;
    await act(async () => {
      await result.current.form.handleSubmit((values) => {
        submitted = values;
      })();
    });

    expect(result.current.errors).toEqual({});
    expect(submitted).toEqual({ email: "person@example.com", age: 21 });
  });
});
