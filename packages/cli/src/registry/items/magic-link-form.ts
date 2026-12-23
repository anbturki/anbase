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
import { useMemo, useState } from "react";
import { z } from "zod";

type EmailLinkMethod = NonNullable<AuthPort["emailLink"]>;

export interface MagicLinkFormProps {
  /** Where the emailed link signs the user back in. */
  callbackUrl: string;
}

/** Renders nothing unless the AuthPort implements email links and the AuthConfig allows them. */
export function MagicLinkForm({ callbackUrl }: MagicLinkFormProps) {
  const emailLink = useAuthMethod("emailLink");
  if (!emailLink) return null;
  return <MagicLinkFields callbackUrl={callbackUrl} emailLink={emailLink} />;
}

function MagicLinkFields({
  callbackUrl,
  emailLink,
}: MagicLinkFormProps & { emailLink: EmailLinkMethod }) {
  const { messages, errorMessage } = useAuthConfig();
  const identifierAutoComplete = usePasskeyAutocomplete("email");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const schema = useMemo(
    () => z.object({ identifier: z.email(messages.invalidEmail) }),
    [messages],
  );
  const form = useZodForm(schema, { defaultValues: { identifier: "" } });

  const onSubmit = form.handleSubmit(async ({ identifier }) => {
    const { error } = await emailLink.send({ identifier, callbackUrl });
    if (error) {
      form.setError("root", { message: errorMessage(error) });
      return;
    }
    setSentTo(identifier);
  });

  if (sentTo) {
    const [before, after] = messages.linkSent.split("{email}");
    return (
      <p className="text-sm text-muted-foreground">
        {before}
        <strong>{sentTo}</strong>
        {after}
      </p>
    );
  }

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
          {messages.sendLink}
        </Button>
      </form>
    </FormProvider>
  );
}
`;

const magicLinkFormItem: RegistryItem = {
  id: "magic-link-form",
  name: "MagicLinkForm",
  description:
    "Sends a sign-in link via the AuthPort's emailLink group and flips to a check-your-email state; renders nothing when email links are disabled. Copy comes from useAuthConfig().",
  dependencies: [],
  requiresModules: ["auth", "forms"],
  files: [
    { target: "src/components/auth/magic-link-form.tsx", content: CONTENT },
  ],
};

export default magicLinkFormItem;
