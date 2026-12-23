import { lookup as dnsLookup } from "node:dns/promises";
import { isIP, isIPv4, isIPv6 } from "node:net";
import { type AddressPolicy, isAllowedByPolicy } from "./address-policy";
import { type AddressClass, classifyAddress } from "./classify-address";

export class EgressBlockedError extends Error {
  constructor(hostname: string) {
    super(`Outbound request to "${hostname}" is blocked by egress policy.`);
    this.name = "EgressBlockedError";
  }
}

export interface ResolvedAddress {
  address: string;
  addressClass: AddressClass;
}

export type Lookup = (
  hostname: string,
) => Promise<{ address: string; family: number }[]>;

const defaultLookup: Lookup = (hostname) => dnsLookup(hostname, { all: true });

/**
 * `first_allowed` returns the first address the policy allows - right for a
 * caller that connects to exactly that address. `all_allowed` rejects the
 * hostname if any answer is disallowed - required when the caller cannot pin
 * the address (a Cloudflare Workers `fetch` only takes URLs), since the real
 * connection may resolve to any of them.
 */
export const RESOLUTION_MODES = ["first_allowed", "all_allowed"] as const;
export type ResolutionMode = (typeof RESOLUTION_MODES)[number];

const DEFAULT_RESOLUTION_MODE: ResolutionMode = "first_allowed";

export interface ResolveEgressOptions {
  lookup?: Lookup;
  mode?: ResolutionMode;
}

function classified(results: { address: string }[]): ResolvedAddress[] {
  return results.map((result) => ({
    address: result.address,
    addressClass: classifyAddress(result.address),
  }));
}

/**
 * With `first_allowed`, the caller must connect directly to the returned
 * `address` and never re-resolve `hostname` afterward - keep `hostname` only
 * for TLS SNI / the Host header. Re-resolving later reopens the DNS-rebinding
 * race this function exists to close: the name could answer differently
 * between this check and the real connection.
 */
export async function resolveEgressAddress(
  hostname: string,
  policy: AddressPolicy,
  options: ResolveEgressOptions = {},
): Promise<ResolvedAddress> {
  const lookup = options.lookup ?? defaultLookup;
  const mode = options.mode ?? DEFAULT_RESOLUTION_MODE;

  if (isIPv4(hostname) || isIPv6(hostname)) {
    const addressClass = classifyAddress(hostname);
    if (!isAllowedByPolicy(addressClass, policy)) {
      throw new EgressBlockedError(hostname);
    }
    return { address: hostname, addressClass };
  }

  // workerd's resolver lists a CNAME's target name among the addresses
  // (cloudflare/workerd#6886); only real IPs can be classified.
  const addresses = classified(
    (await lookup(hostname)).filter((result) => isIP(result.address) !== 0),
  );
  const allowed = addresses.filter((address) =>
    isAllowedByPolicy(address.addressClass, policy),
  );
  const [first] = allowed;
  if (!first) throw new EgressBlockedError(hostname);

  const everyAllowed = allowed.length === addresses.length;
  if (mode === "all_allowed" && !everyAllowed) {
    throw new EgressBlockedError(hostname);
  }
  return first;
}
