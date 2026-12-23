import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import {
  type AuthRedirectConfig,
  resolveRedirect,
  useAuthConfig,
  usePasskeySignIn,
} from "@anbase/auth-ui";
import { Button, type ButtonProps } from "@anbase/components";
import { cn } from "@anbase/ui";
import { KeyRound } from "lucide-react";
import type { ReactNode } from "react";

export interface PasskeySignInButtonProps
  extends Omit<ButtonProps, "onClick" | "type"> {
  /** Runs once a passkey signed the user in; default: go to the AuthConfig's redirect. */
  onSignedIn?: () => void;
  /**
   * Offers passkeys in the suggestions of the page's identifier field (its
   * autoComplete from usePasskeyAutocomplete) where the browser supports it.
   */
  autoFill?: boolean;
  /** Autofill failures in a row before it stops; default @anbase/auth-ui's AUTOFILL_REARM_LIMIT. */
  autoFillRetryLimit?: number;
  /** Classes of the wrapper around the button and its error. */
  wrapperClassName?: string;
  /** Shown before the label; default a key icon. */
  icon?: ReactNode;
}

const DEFAULT_ICON = <KeyRound aria-hidden="true" className="size-4" />;

function goToRedirect(redirect: AuthRedirectConfig) {
  window.location.assign(resolveRedirect(redirect, new URL(window.location.href)));
}

/** Renders nothing unless the AuthPort implements passkeys, the AuthConfig allows them and the browser has WebAuthn. */
export function PasskeySignInButton({
  onSignedIn,
  autoFill = true,
  autoFillRetryLimit,
  wrapperClassName,
  icon = DEFAULT_ICON,
  variant = "outline",
  children,
  ...props
}: PasskeySignInButtonProps) {
  const { messages, redirect } = useAuthConfig();
  const passkey = usePasskeySignIn({
    autoFill,
    autoFillRetryLimit,
    onSignedIn: onSignedIn ?? (() => goToRedirect(redirect)),
  });
  if (!passkey.available) return null;

  return (
    <div className={cn("grid gap-2", wrapperClassName)}>
      <Button
        disabled={passkey.pending}
        onClick={() => void passkey.signIn()}
        type="button"
        variant={variant}
        {...props}
      >
        {icon}
        {children ?? messages.passkeySignIn}
      </Button>
      {passkey.error && (
        <p className="text-sm text-destructive" role="alert">
          {passkey.error}
        </p>
      )}
    </div>
  );
}
`;

const passkeySignInButtonItem: RegistryItem = {
  id: "passkey-sign-in-button",
  name: "PasskeySignInButton",
  description:
    "Signs in with a passkey through the AuthPort's passkey group (@anbase/auth-ui's usePasskeySignIn) and arms the browser's passkey autofill for the page's identifier field; renders nothing when passkeys are off or the browser has no WebAuthn. Copy comes from useAuthConfig().",
  dependencies: [],
  requiresModules: ["auth"],
  files: [
    {
      target: "src/components/auth/passkey-sign-in-button.tsx",
      content: CONTENT,
    },
  ],
};

export default passkeySignInButtonItem;
