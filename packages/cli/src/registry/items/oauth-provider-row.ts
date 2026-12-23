import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import { type AuthPort, useAuthConfig, useAuthMethod } from "@anbase/auth-ui";
import { Button, GoogleIcon } from "@anbase/components";
import type { ReactNode } from "react";
import { useState } from "react";

type SocialMethod = NonNullable<AuthPort["social"]>;

export interface OAuthProvider {
  id: string;
  label: string;
  icon?: ReactNode;
}

export interface OAuthProviderRowProps {
  providers: OAuthProvider[];
  callbackUrl: string;
}

// Apple needs no entry here - lucide-react's own \`Apple\` icon already
// renders Apple's mark, so callers pass it as \`icon\` directly.
const DEFAULT_PROVIDER_ICONS: Record<string, ReactNode> = {
  google: <GoogleIcon className="size-4" />,
};

function resolveIcon(provider: OAuthProvider): ReactNode {
  return provider.icon ?? DEFAULT_PROVIDER_ICONS[provider.id];
}

/** Renders nothing without providers, or unless the AuthPort implements social sign-in and the AuthConfig allows it. */
export function OAuthProviderRow({
  providers,
  callbackUrl,
}: OAuthProviderRowProps) {
  const social = useAuthMethod("social");
  if (!social || !providers.length) return null;
  return (
    <OAuthButtons
      callbackUrl={callbackUrl}
      providers={providers}
      social={social}
    />
  );
}

function OAuthButtons({
  providers,
  callbackUrl,
  social,
}: OAuthProviderRowProps & { social: SocialMethod }) {
  const { messages, errorMessage } = useAuthConfig();
  const [pendingProvider, setPendingProvider] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function start(provider: string) {
    setPendingProvider(provider);
    setError(null);
    // A successful call navigates the browser away - nothing more to do
    // here on success. Only a failure ever returns control to this row.
    const result = await social.start({ provider, callbackUrl });
    setPendingProvider(null);
    if (result.error) {
      setError(errorMessage(result.error));
    }
  }

  return (
    <div className="grid gap-2">
      {providers.map((provider) => (
        <Button
          disabled={pendingProvider !== null}
          key={provider.id}
          onClick={() => start(provider.id)}
          type="button"
          variant="outline"
        >
          {resolveIcon(provider)}
          {messages.continueWith.replace("{provider}", provider.label)}
        </Button>
      ))}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
`;

const oauthProviderRowItem: RegistryItem = {
  id: "oauth-provider-row",
  name: "OAuthProviderRow",
  description:
    "One outline button per social provider on the AuthPort's social.start (@anbase/auth-ui) - providers is a plain prop, never a closed set on the component's own type. Defaults to @anbase/components' GoogleIcon for id \"google\" when no icon override is given; Apple is already covered by lucide-react's own Apple icon.",
  dependencies: [],
  requiresModules: ["auth"],
  files: [
    { target: "src/components/auth/oauth-provider-row.tsx", content: CONTENT },
  ],
};

export default oauthProviderRowItem;
