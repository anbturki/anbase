import {
  GOOGLE_CLIENT_ID_ENV,
  GOOGLE_CLIENT_SECRET_ENV,
} from "../../modules/auth/env";
import { ask, CHECK_RESULT, type CredentialCheck, fieldOf } from "./port";

const TOKEN_URL = "https://oauth2.googleapis.com/token";

/** RFC 6749 section 5.2: errors raised once the client itself is known. */
const CLIENT_KNOWN: readonly unknown[] = [
  "invalid_grant",
  "unauthorized_client",
];
const CLIENT_REFUSED = "invalid_client";

/**
 * Refreshes a token that does not exist: Google authenticates the client
 * first, so `invalid_client` means a wrong id or secret and `invalid_grant`
 * that both are right, and no token is ever issued.
 */
export const googleCheck: CredentialCheck = {
  name: "Google",
  async check(values, http) {
    const answer = await ask(http, TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: "anbase-setup-check",
        client_id: values[GOOGLE_CLIENT_ID_ENV] ?? "",
        client_secret: values[GOOGLE_CLIENT_SECRET_ENV] ?? "",
      }),
    });
    const error = fieldOf(answer?.body, "error");
    if (error === CLIENT_REFUSED) return CHECK_RESULT.refused;
    if (CLIENT_KNOWN.includes(error)) return CHECK_RESULT.accepted;
    return CHECK_RESULT.unreachable;
  },
};
