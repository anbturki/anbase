const BASE62_ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE62 = BASE62_ALPHABET.length;
const BYTE_VALUES = 256;
// Bytes at or above the largest multiple of 62 are drawn again, so every
// character is equally likely (a plain modulo would favour the first 8).
const UNBIASED_BYTE_LIMIT = BYTE_VALUES - (BYTE_VALUES % BASE62);
// 62^6 exceeds 2^32, so six characters hold any CRC32.
const CHECKSUM_LENGTH = 6;
const CRC32_POLYNOMIAL = 0xedb88320;
const MIN_ENTROPY_LENGTH = 22;
const MAX_ENTROPY_LENGTH = 128;
// The characters better-auth's createApiKey accepts in a prefix, at most its
// default maximumPrefixLength.
export const API_KEY_PREFIX_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

export const DEFAULT_API_KEY_FORMAT = {
  /** Random base62 characters after the prefix: 32 carry about 190 bits. */
  entropyLength: 32,
} as const;

export interface ApiKeyFormatOptions {
  readonly prefix: string;
  readonly entropyLength?: number;
}

/**
 * A key is `prefix + entropy + checksum`: a CRC32 of the prefix and entropy,
 * base62, so a truncated or mistyped key is refused without a lookup.
 */
export interface ApiKeyFormat {
  readonly prefix: string;
  /** The length of every key this format generates. */
  readonly length: number;
  generate(): string;
  isWellFormed(token: string): boolean;
}

const CRC32_TABLE = Array.from({ length: BYTE_VALUES }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? CRC32_POLYNOMIAL ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(text: string): number {
  let crc = 0xffffffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc = (CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function base62Fixed(value: number, width: number): string {
  let rest = value;
  let encoded = "";
  for (let position = 0; position < width; position++) {
    encoded = BASE62_ALPHABET[rest % BASE62] + encoded;
    rest = Math.floor(rest / BASE62);
  }
  return encoded;
}

function randomBase62(length: number): string {
  let out = "";
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      if (byte >= UNBIASED_BYTE_LIMIT || out.length === length) continue;
      out += BASE62_ALPHABET[byte % BASE62];
    }
  }
  return out;
}

function checksum(prefix: string, entropy: string): string {
  return base62Fixed(crc32(`${prefix}${entropy}`), CHECKSUM_LENGTH);
}

function isBase62(text: string): boolean {
  for (const character of text) {
    if (!BASE62_ALPHABET.includes(character)) return false;
  }
  return true;
}

function checkedOptions(
  options: ApiKeyFormatOptions,
): Required<ApiKeyFormatOptions> {
  const entropyLength =
    options.entropyLength ?? DEFAULT_API_KEY_FORMAT.entropyLength;
  if (!API_KEY_PREFIX_PATTERN.test(options.prefix)) {
    throw new Error(
      `API key prefix must be 1 to 32 letters, digits, "_" or "-", not "${options.prefix}".`,
    );
  }
  if (
    !Number.isInteger(entropyLength) ||
    entropyLength < MIN_ENTROPY_LENGTH ||
    entropyLength > MAX_ENTROPY_LENGTH
  ) {
    throw new Error(
      `API key entropyLength must be an integer from ${MIN_ENTROPY_LENGTH} to ${MAX_ENTROPY_LENGTH}, not ${entropyLength}.`,
    );
  }
  return { prefix: options.prefix, entropyLength };
}

export function createApiKeyFormat(options: ApiKeyFormatOptions): ApiKeyFormat {
  const { prefix, entropyLength } = checkedOptions(options);
  const length = prefix.length + entropyLength + CHECKSUM_LENGTH;
  return {
    prefix,
    length,
    generate() {
      const entropy = randomBase62(entropyLength);
      return `${prefix}${entropy}${checksum(prefix, entropy)}`;
    },
    isWellFormed(token) {
      if (token.length !== length || !token.startsWith(prefix)) return false;
      const body = token.slice(prefix.length);
      if (!isBase62(body)) return false;
      const entropy = body.slice(0, entropyLength);
      return body.slice(entropyLength) === checksum(prefix, entropy);
    },
  };
}
