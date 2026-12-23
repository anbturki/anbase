"use client";

import { useCallback } from "react";
import { useAuthConfig } from "./auth-config";
import type { AuthFlowError } from "./auth-port";
import type { AuthMessages } from "./messages";
import { PASSKEY_ERROR_CODES } from "./passkey";

const REFUSAL_MESSAGES = {
  [PASSKEY_ERROR_CODES.emailNotVerified]: "passkeyEmailNotVerified",
  [PASSKEY_ERROR_CODES.userNotVerified]: "passkeyUserNotVerified",
} as const satisfies Record<string, keyof AuthMessages>;

function isRefusal(code: string): code is keyof typeof REFUSAL_MESSAGES {
  return Object.hasOwn(REFUSAL_MESSAGES, code);
}

/** The text for a passkey failure: the config's copy for a known refusal, else `errorMessage`. */
export function usePasskeyErrorText(): (error: AuthFlowError) => string {
  const { messages, errorMessage } = useAuthConfig();
  return useCallback(
    (error: AuthFlowError) => {
      const code = error.code ?? "";
      if (isRefusal(code)) return messages[REFUSAL_MESSAGES[code]];
      return errorMessage(error);
    },
    [messages, errorMessage],
  );
}
