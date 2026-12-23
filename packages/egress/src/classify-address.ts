import { isIPv4, isIPv6 } from "node:net";

export const ADDRESS_CLASSES = [
  "loopback",
  "private",
  "link_local",
  "shared_address_space",
  "unique_local",
  "multicast",
  "reserved",
  "public",
] as const;

export type AddressClass = (typeof ADDRESS_CLASSES)[number];

export class InvalidAddressError extends Error {
  constructor(ip: string) {
    super(`Not a valid IPv4 or IPv6 address: ${ip}`);
    this.name = "InvalidAddressError";
  }
}

type Octets = readonly [number, number, number, number];

export function classifyAddress(ip: string): AddressClass {
  if (isIPv4(ip)) return classifyIpv4(parseIpv4(ip));
  if (isIPv6(ip)) return classifyIpv6(parseIpv6(ip));
  throw new InvalidAddressError(ip);
}

function parseIpv4(ip: string): Octets {
  const parts = ip.split(".").map(Number);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 0];
}

function classifyIpv4([a, b, c]: Octets): AddressClass {
  if (a === 127) return "loopback"; // RFC 5735 127.0.0.0/8
  if (a === 10) return "private"; // RFC 1918
  if (a === 172 && b >= 16 && b <= 31) return "private"; // RFC 1918
  if (a === 192 && b === 168) return "private"; // RFC 1918
  // RFC 3927 169.254.0.0/16. This range holds 169.254.169.254, the address
  // every major cloud exposes its instance-metadata service on - the single
  // highest-value target this package exists to block.
  if (a === 169 && b === 254) return "link_local";
  if (a === 100 && b >= 64 && b <= 127) return "shared_address_space"; // RFC 6598
  if (a >= 224 && a <= 239) return "multicast"; // RFC 5771 224.0.0.0/4
  if (a === 0) return "reserved"; // RFC 1122 "this network" 0.0.0.0/8
  if (a === 192 && b === 0 && c === 0) return "reserved"; // RFC 6890 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return "reserved"; // RFC 5737 TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return "reserved"; // RFC 2544 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return "reserved"; // RFC 5737 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return "reserved"; // RFC 5737 TEST-NET-3
  if (a >= 240) return "reserved"; // RFC 1112 240.0.0.0/4, incl. 255.255.255.255/32 broadcast
  return "public";
}

function parseIpv6(ip: string): number[] {
  const literal = ip.split("%")[0] ?? ip;
  const hasCompression = literal.includes("::");
  const [headPart, tailPart] = literal.split("::");

  const headBytes = expandGroups(headPart ?? "");
  const tailBytes = hasCompression ? expandGroups(tailPart ?? "") : [];

  if (!hasCompression) return headBytes;

  const fillLength = 16 - headBytes.length - tailBytes.length;
  return [
    ...headBytes,
    ...new Array<number>(Math.max(fillLength, 0)).fill(0),
    ...tailBytes,
  ];
}

function expandGroups(section: string): number[] {
  if (section === "") return [];
  const bytes: number[] = [];
  for (const group of section.split(":")) {
    if (group.includes(".")) {
      const octets = group.split(".").map(Number);
      bytes.push(
        octets[0] ?? 0,
        octets[1] ?? 0,
        octets[2] ?? 0,
        octets[3] ?? 0,
      );
      continue;
    }
    const value = Number.parseInt(group, 16);
    bytes.push((value >> 8) & 0xff, value & 0xff);
  }
  return bytes;
}

const IPV4_MAPPED_PREFIX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff];
const NAT64_PREFIX = [0x00, 0x64, 0xff, 0x9b, 0, 0, 0, 0, 0, 0, 0, 0];

function classifyIpv6(bytes: number[]): AddressClass {
  const first = bytes[0] ?? 0;
  const second = bytes[1] ?? 0;

  if (bytes.every((byte) => byte === 0)) return "reserved"; // :: unspecified, RFC 4291 S2.5.2
  if (isLoopbackV6(bytes)) return "loopback"; // ::1, RFC 4291 S2.5.3
  if ((first & 0xfe) === 0xfc) return "unique_local"; // fc00::/7, RFC 4193
  if (first === 0xfe && (second & 0xc0) === 0x80) return "link_local"; // fe80::/10, RFC 4291
  if (first === 0xff) return "multicast"; // ff00::/8, RFC 4291

  // An attacker can hide a private IPv4 address inside an otherwise-public-looking
  // IPv6 literal via IPv4-mapped (RFC 4291) or NAT64 (RFC 6052) notation, so the
  // embedded address - not the wrapper - is what has to be classified.
  const embedded = extractEmbeddedIpv4(bytes);
  if (embedded !== undefined) return classifyIpv4(embedded);

  if (isDocumentationV6(bytes)) return "reserved"; // 2001:db8::/32, RFC 3849

  return "public";
}

function isLoopbackV6(bytes: number[]): boolean {
  return bytes.slice(0, 15).every((byte) => byte === 0) && bytes[15] === 1;
}

function extractEmbeddedIpv4(bytes: number[]): Octets | undefined {
  const matchesPrefix = (prefix: number[]) =>
    prefix.every((byte, index) => bytes[index] === byte);
  if (!matchesPrefix(IPV4_MAPPED_PREFIX) && !matchesPrefix(NAT64_PREFIX)) {
    return undefined;
  }
  return [
    bytes[12] ?? 0,
    bytes[13] ?? 0,
    bytes[14] ?? 0,
    bytes[15] ?? 0,
  ] as const;
}

function isDocumentationV6(bytes: number[]): boolean {
  return (
    bytes[0] === 0x20 &&
    bytes[1] === 0x01 &&
    bytes[2] === 0x0d &&
    bytes[3] === 0xb8
  );
}
