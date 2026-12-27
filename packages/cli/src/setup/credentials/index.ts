import { cloudflareCheck } from "./cloudflare";
import { googleCheck } from "./google";
import {
  CREDENTIAL_PROVIDER,
  type CredentialCheck,
  type CredentialProvider,
} from "./port";

export {
  CHECK_RESULT,
  type CheckResult,
  CREDENTIAL_PROVIDER,
  type CredentialProvider,
  type HttpFetch,
} from "./port";

const CHECKS: Readonly<Record<CredentialProvider, CredentialCheck>> = {
  [CREDENTIAL_PROVIDER.google]: googleCheck,
  [CREDENTIAL_PROVIDER.cloudflare]: cloudflareCheck,
};

export function credentialCheck(provider: CredentialProvider): CredentialCheck {
  return CHECKS[provider];
}
