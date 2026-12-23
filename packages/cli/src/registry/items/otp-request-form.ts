import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import {
  type AuthPort,
  useAuthConfig,
  useAuthMethod,
  usePasskeyAutocomplete,
} from "@anbase/auth-ui";
import { Button, Input } from "@anbase/components";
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

type EmailCodeMethod = NonNullable<AuthPort["emailCode"]>;

export interface OtpRequestFormProps {
  /** Called with the email address once a code has been sent to it. */
  onSent: (identifier: string) => void;
}

/** Renders nothing unless the AuthPort implements email codes and the AuthConfig allows them. */
export function OtpRequestForm({ onSent }: OtpRequestFormProps) {
  const emailCode = useAuthMethod("emailCode");
  if (!emailCode) return null;
  return <OtpRequestFields emailCode={emailCode} onSent={onSent} />;
}

function OtpRequestFields({
  emailCode,
  onSent,
}: OtpRequestFormProps & { emailCode: EmailCodeMethod }) {
  const { messages, errorMessage } = useAuthConfig();
  const identifierAutoComplete = usePasskeyAutocomplete("email");
  const schema = useMemo(
    () => z.object({ identifier: z.email(messages.invalidEmail) }),
    [messages],
  );
  const form = useZodForm(schema, { defaultValues: { identifier: "" } });

  const onSubmit = form.handleSubmit(async ({ identifier }) => {
    const { error } = await emailCode.send({ identifier });
    if (error) {
      form.setError("root", { message: errorMessage(error) });
      return;
    }
    onSent(identifier);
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
        {form.formState.errors.root && (
          <p className="text-sm text-destructive">
            {form.formState.errors.root.message}
          </p>
        )}
        <Button disabled={form.formState.isSubmitting} type="submit">
          {messages.sendCode}
        </Button>
      </form>
    </FormProvider>
  );
}
`;

const otpRequestFormItem: RegistryItem = {
  id: "otp-request-form",
  name: "OtpRequestForm",
  description:
    "Requests an email code via the AuthPort's emailCode group, handing the address to onSent; renders nothing when email codes are disabled. Copy comes from useAuthConfig().",
  dependencies: [],
  requiresModules: ["auth", "forms"],
  files: [
    { target: "src/components/auth/otp-request-form.tsx", content: CONTENT },
  ],
};

export default otpRequestFormItem;
