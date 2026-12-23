import type { CiProvider } from "../constants";
import type { CiProviderAdapter } from "./ci-provider-port";
import { githubProvider } from "./github";

export type { CiProviderAdapter } from "./ci-provider-port";

const CI_PROVIDER_ADAPTERS: Readonly<Record<CiProvider, CiProviderAdapter>> = {
  github: githubProvider,
};

export function ciProviderAdapter(provider: CiProvider): CiProviderAdapter {
  return CI_PROVIDER_ADAPTERS[provider];
}
