import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import {
  type AuthPort,
  resolveRedirect,
  useAuthConfig,
  useAuthMethod,
  usePasskeyAutocomplete,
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

/** Renders nothing unless the AuthPort implements password sign-in and the AuthConfig allows it. */
export function SignInForm() {
  const password = useAuthMethod("password");
  if (!password) return null;
  return <SignInFields password={password} />;
}

function SignInFields({ password }: { password: PasswordMethod }) {
  const { messages, errorMessage, redirect } = useAuthConfig();
  const identifierAutoComplete = usePasskeyAutocomplete("email");
  const schema = useMemo(
    () =>
      z.object({
        identifier: z.email(messages.invalidEmail),
        password: z.string().min(1, messages.passwordRequired),
      }),
    [messages],
  );
  const form = useZodForm(schema, {
    defaultValues: { identifier: "", password: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    const { error } = await password.signIn(values);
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
          name="identifier"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{messages.emailLabel}</FormLabel>
              <FormControl>
                <Input
                  autoComplete={identifierAutoComplete}
                  type="email"
                  {...field}
                />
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
                <PasswordInput autoComplete="current-password" {...field} />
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
          {messages.signIn}
        </Button>
      </form>
    </FormProvider>
  );
}
`;

const signInFormItem: RegistryItem = {
  id: "sign-in-form",
  name: "SignInForm",
  description:
    "Email/password sign-in on the AuthPort (@anbase/auth-ui); renders nothing when password is disabled. Labels, errors and the ?next= redirect (validated by the AuthConfig's isSafe) come from useAuthConfig().",
  dependencies: [],
  requiresModules: ["auth", "forms"],
  files: [{ target: "src/components/auth/sign-in-form.tsx", content: CONTENT }],
};

export default signInFormItem;
