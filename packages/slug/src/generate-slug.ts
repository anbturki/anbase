import { randomInt } from "node:crypto";
import { DNS_LABEL_MAX_LENGTH } from "./dns-label";
import { slugify } from "./slugify";

const SUFFIX_LENGTH = 6;
const SUFFIX_SEPARATOR_LENGTH = 1;
const SUFFIX_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

function randomBase36Suffix(length: number): string {
  let suffix = "";
  for (let i = 0; i < length; i++) {
    suffix += SUFFIX_ALPHABET[randomInt(0, SUFFIX_ALPHABET.length)];
  }
  return suffix;
}

/**
 * `slugify(name)` plus a random base36 suffix, so two operators typing the
 * same display name ("Acme Inc") don't collide on the derived subdomain.
 * `node:crypto`'s `randomInt` is used over hand-rolled `getRandomValues` +
 * modulo: it already draws from a CSPRNG with internal rejection sampling,
 * so it stays uniform without re-deriving that logic here.
 */
export function generateSlug(name: string): string {
  const suffix = randomBase36Suffix(SUFFIX_LENGTH);
  const baseMaxLength =
    DNS_LABEL_MAX_LENGTH - SUFFIX_SEPARATOR_LENGTH - suffix.length;
  const base = slugify(name, baseMaxLength);
  return `${base}-${suffix}`;
}
