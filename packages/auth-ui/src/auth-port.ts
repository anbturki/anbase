"use client";

import { createContext, useContext } from "react";
import type { OrganizationPort } from "./organization";
import type { PasskeyPort } from "./passkey";
import type { SessionPort } from "./session";

export interface AuthFlowError {
  message: string;
  code?: string;
}

export type AuthResult = Promise<{ error: AuthFlowError | null }>;

// Every group is optional: a port supplies only the methods its project
// enables, and screens render nothing for a group it leaves out.
export interface AuthPort {
  password?: {
    signIn(input: { identifier: string; password: string }): AuthResult;
    signUp(input: {
      identifier: string;
      password: string;
      name: string;
    }): AuthResult;
  };
  emailCode?: {
    /**
     * `callbackUrl` is where a sign-in link in the same message lands, when
     * the project sends the code and the link together.
     */
    send(input: { identifier: string; callbackUrl?: string }): AuthResult;
    verify(input: { identifier: string; code: string }): AuthResult;
  };
  emailLink?: {
    send(input: { identifier: string; callbackUrl: string }): AuthResult;
  };
  social?: {
    /**
     * A successful call means the browser is already navigating away - most
     * auth libraries redirect internally once the server responds, so there
     * is no URL for the caller to act on. Every method here returns
     * `{ error }`, never throws, so a UI component only ever needs one
     * branch.
     */
    start(input: { provider: string; callbackUrl: string }): AuthResult;
  };
  passkey?: PasskeyPort;
  organization?: OrganizationPort;
  session?: SessionPort;
}

export const AuthPortContext = createContext<AuthPort | null>(null);

/**
 * Always import this, never a specific auth library's own hooks directly -
 * that's the seam that keeps swapping the underlying library a one-file
 * change (mirrors `useThemePort` in `@anbase/components`).
 */
export function useAuthPort(): AuthPort {
  const context = useContext(AuthPortContext);
  if (!context) {
    throw new Error("useAuthPort must be used within an AuthPortProvider");
  }
  return context;
}

export const AuthPortProvider = AuthPortContext.Provider;
