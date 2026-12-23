const FIRST_PRINTABLE = 0x20;
const DELETE = 0x7f;
const LAST_C1_CONTROL = 0x9f;
const FORMAT_CHARACTER = /\p{Cf}/u;

function isHidden(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  const control =
    code < FIRST_PRINTABLE || (code >= DELETE && code <= LAST_C1_CONTROL);
  return control || FORMAT_CHARACTER.test(char);
}

/**
 * Package metadata is untrusted: drop control characters (terminal escapes)
 * and format characters (bidi overrides, zero-width) before printing it.
 */
export function printable(text: string): string {
  return [...text].filter((char) => !isHidden(char)).join("");
}
