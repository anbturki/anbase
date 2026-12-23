"use client";

import { type AuthResult, useAuthPort } from "./auth-port";

/** The signed-in session behind the auth library. */
export interface SessionPort {
  /** Ends the session and clears its cookie; never throws. */
  signOut(): AuthResult;
}

/** The port's session group; throws when the port has none, which is a wiring mistake. */
export function useSessionPort(): SessionPort {
  const { session } = useAuthPort();
  if (!session) {
    throw new Error(
      "useSessionPort: the AuthPort has no session group; add session.signOut to the auth wiring.",
    );
  }
  return session;
}
