"use client";
import { Button } from "@anbase/components";
import {
  FormInputField,
  FormProvider,
  FormSelectField,
  useZodForm,
} from "@anbase/forms";
import { useState } from "react";
import { z } from "zod";

const ROLES = ["owner", "editor", "viewer"] as const;
const invite = z.object({
  email: z.email("Enter an email address"),
  role: z.enum(ROLES),
});
export function FormDemo() {
  const form = useZodForm(invite, {
    defaultValues: { email: "", role: "editor" },
    mode: "onTouched",
  });
  const [sent, setSent] = useState("");
  return (
    <FormProvider {...form}>
      <form
        className="flex w-full max-w-72 flex-col gap-3"
        noValidate
        onSubmit={form.handleSubmit((v) => setSent(v.email))}
      >
        <FormInputField
          control={form.control}
          name="email"
          label="Email"
          placeholder="mona@example.com"
          size="sm"
        />
        <FormSelectField
          control={form.control}
          name="role"
          label="Role"
          size="sm"
          options={ROLES.map((r) => ({
            value: r,
            label: r[0]?.toUpperCase() + r.slice(1),
          }))}
        />
        <div className="flex items-center gap-3">
          <Button size="sm" type="submit">
            Send invite
          </Button>
          {sent ? (
            <span className="truncate text-xs text-muted-foreground">
              Invited {sent}
            </span>
          ) : null}
        </div>
      </form>
    </FormProvider>
  );
}
