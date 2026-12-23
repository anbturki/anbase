export interface JsonStringLimits {
  maxLength?: number;
  maxLines?: number;
}

export interface ShortenedJsonString {
  /** The decoded string, whole. */
  full: string;
  /** The kept head of the value, JSON-encoded without its closing quote. */
  head: string;
}

const LINE_BREAK = "\n";

function limitLines(value: string, maxLines: number | undefined): string {
  if (maxLines === undefined) return value;
  return value.split(LINE_BREAK).slice(0, maxLines).join(LINE_BREAK);
}

function limitLength(value: string, maxLength: number | undefined): string {
  if (maxLength === undefined) return value;
  const codePoints = Array.from(value);
  return codePoints.length > maxLength
    ? codePoints.slice(0, maxLength).join("")
    : value;
}

/**
 * Shortens one JSON-encoded string token (`"..."`, quotes included) to the limits, counted on
 * the decoded value: lines split on real newlines, length in code points so an emoji is never
 * cut in half. Returns undefined when the value already fits.
 */
export function shortenJsonString(
  encoded: string,
  { maxLength, maxLines }: JsonStringLimits,
): ShortenedJsonString | undefined {
  const full: unknown = JSON.parse(encoded);
  if (typeof full !== "string") return undefined;

  const kept = limitLength(limitLines(full, maxLines), maxLength);
  if (kept === full) return undefined;
  return { full, head: JSON.stringify(kept).slice(0, -1) };
}
