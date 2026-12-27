import {
  CLOUDFLARE_ACCOUNT_ID_ENV,
  CLOUDFLARE_EMAIL_API_TOKEN_ENV,
} from "../../modules/email/env";
import {
  ask,
  CHECK_RESULT,
  type CheckResult,
  type CredentialCheck,
  fieldOf,
  type HttpFetch,
} from "./port";

const API = "https://api.cloudflare.com/client/v4";
const ACTIVE = "active";
const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR = 500;

async function verify(
  http: HttpFetch,
  path: string,
  token: string,
): Promise<CheckResult> {
  const answer = await ask(http, `${API}${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (answer === undefined) return CHECK_RESULT.unreachable;
  if (fieldOf(fieldOf(answer.body, "result"), "status") === ACTIVE) {
    return CHECK_RESULT.accepted;
  }
  const busy =
    answer.status === TOO_MANY_REQUESTS || answer.status >= SERVER_ERROR;
  return busy ? CHECK_RESULT.unreachable : CHECK_RESULT.refused;
}

/**
 * Account tokens and user tokens are verified at different endpoints, and
 * each refuses the other kind. Neither says whether the token may send mail.
 */
export const cloudflareCheck: CredentialCheck = {
  name: "Cloudflare",
  async check(values, http) {
    const token = values[CLOUDFLARE_EMAIL_API_TOKEN_ENV] ?? "";
    const account = encodeURIComponent(values[CLOUDFLARE_ACCOUNT_ID_ENV] ?? "");
    const asAccount = await verify(
      http,
      `/accounts/${account}/tokens/verify`,
      token,
    );
    if (asAccount !== CHECK_RESULT.refused) return asAccount;
    return await verify(http, "/user/tokens/verify", token);
  },
};
