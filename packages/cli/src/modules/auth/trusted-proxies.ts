import { isIP } from "node:net";

// net.isIP answers 4, 6, or 0 for anything else
// (nodejs.org/api/net.html#netisipinput).
const IPV4 = 4;
const IPV4_PREFIX_MAX = 32;
const IPV6_PREFIX_MAX = 128;
const PREFIX = /^\d{1,3}$/;

// better-auth only warns about an invalid entry and drops it (better-auth
// context/create-context.mjs:91-94, @better-auth/core utils/ip.mjs:177-179),
// so a typo would silently leave the chain untrusted: refused here instead.
function entryProblem(entry: string): string | undefined {
  const [address = "", prefix, ...rest] = entry.split("/");
  const version = isIP(address);
  if (version === 0 || rest.length) {
    return `${entry} is not an IP address or CIDR range`;
  }
  if (prefix === undefined) return undefined;
  const max = version === IPV4 ? IPV4_PREFIX_MAX : IPV6_PREFIX_MAX;
  const bits = Number(prefix);
  if (!PREFIX.test(prefix) || bits > max) {
    return `${entry} has a prefix outside 0-${max}`;
  }
  // A /0 range trusts every hop, so the leftmost, client-written address wins.
  if (bits === 0) {
    return `${entry} trusts every address, so any client could name its own IP`;
  }
  return undefined;
}

/** Why a trustedProxies answer is refused, or undefined when every entry is valid. */
export function trustedProxiesProblem(text: string): string | undefined {
  if (text === "") return undefined;
  for (const entry of text.split(",")) {
    const problem = entryProblem(entry);
    if (problem !== undefined) return problem;
  }
  return undefined;
}
