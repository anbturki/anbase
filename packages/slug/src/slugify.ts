import { DNS_LABEL_MAX_LENGTH } from "./dns-label";

const COMBINING_MARKS_START = 0x0300;
const COMBINING_MARKS_END = 0x036f;
const NON_ALPHANUMERIC_RUN = /[^a-z0-9]+/g;
const LEADING_TRAILING_HYPHENS = /^-+|-+$/g;
const FALLBACK_SLUG = "untitled";

function isCombiningMark(codePoint: number): boolean {
  return codePoint >= COMBINING_MARKS_START && codePoint <= COMBINING_MARKS_END;
}

function stripCombiningMarks(value: string): string {
  return Array.from(value)
    .filter((char) => !isCombiningMark(char.codePointAt(0) ?? 0))
    .join("");
}

/**
 * NFKD-normalizes and strips combining marks first ("Café Über" ->
 * "cafe uber") so accented letters collapse to their base letter instead of
 * each becoming its own hyphen-separated run ("cafe-u-ber").
 */
export function slugify(
  name: string,
  maxLength: number = DNS_LABEL_MAX_LENGTH,
): string {
  const normalized = stripCombiningMarks(name.normalize("NFKD"))
    .toLowerCase()
    .replace(NON_ALPHANUMERIC_RUN, "-")
    .replace(LEADING_TRAILING_HYPHENS, "");

  const truncated = normalized
    .slice(0, maxLength)
    .replace(LEADING_TRAILING_HYPHENS, "");

  return truncated.length > 0 ? truncated : FALLBACK_SLUG;
}
