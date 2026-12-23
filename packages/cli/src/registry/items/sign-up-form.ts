import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import {
  type AuthPort,
  resolveRedirect,
  useAuthConfig,
  useAuthMethod,
} from "@anbase/auth-ui";
import { Button, Input, PasswordInput } from "@anbase/components";
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormProvider,
  useZodForm,
} from "@anbase/forms";
import { useMemo } from "react";
import { z } from "zod";

type PasswordMethod = NonNullable<AuthPort["password"]>;

/** Renders nothing unless the AuthPort implements password sign-up and the AuthConfig allows it. */
export function SignUpForm() {
  const password = useAuthMethod("password");
  if (!password) return null;
  return <SignUpFields password={password} />;
}

function SignUpFields({ password }: { password: PasswordMethod }) {
  const { messages, errorMessage, redirect } = useAuthConfig();
  const schema = useMemo(
    () =>
      z.object({
        name: z.string().min(1, messages.nameRequired),
        identifier: z.email(messages.invalidEmail),
        password: z.string().min(8, messages.passwordTooShort),
      }),
    [messages],
  );
  const form = useZodForm(schema, {
    defaultValues: { name: "", identifier: "", password: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    const { error } = await password.signUp(values);
    if (error) {
      form.setError("root", { message: errorMessage(error) });
      return;
    }
    window.location.assign(
      resolveRedirect(redirect, new URL(window.location.href)),
    );
  });

  return (
    <FormProvider {...form}>
      <form className="grid gap-4" onSubmit={onSubmit}>
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{messages.nameLabel}</FormLabel>
              <FormControl>
                <Input autoComplete="name" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="identifier"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{messages.emailLabel}</FormLabel>
              <FormControl>
                <Input autoComplete="email" type="email" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{messages.passwordLabel}</FormLabel>
              <FormControl>
                <PasswordInput autoComplete="new-password" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {form.formState.errors.root && (
          <p className="text-sm text-destructive">
            {form.formState.errors.root.message}
          </p>
        )}
        <Button disabled={form.formState.isSubmitting} type="submit">
          {messages.signUp}
        </Button>
      </form>
    </FormProvider>
  );
}
`;

const signUpFormItem: RegistryItem = {
  id: "sign-up-form",
  name: "SignUpForm",
  description:
    "Name/email/password sign-up on the AuthPort (@anbase/auth-ui); renders nothing when password is disabled. Labels, errors and the redirect come from useAuthConfig().",
  dependencies: [],
  requiresModules: ["auth", "forms"],
  files: [{ target: "src/components/auth/sign-up-form.tsx", content: CONTENT }],
};

export default signUpFormItem;
