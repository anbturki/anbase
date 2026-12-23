const IDENTIFIER_PATTERN = /[A-Za-z_$][A-Za-z0-9_$]*/g;

const WORD_BOUNDARY_PATTERN =
  /[_$]+|(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/;

function singularOf(word: string): string | null {
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }
  return null;
}

/** Lower-cased words of every identifier, split on camelCase and separators. */
export function tokenize(source: string): Set<string> {
  const tokens = new Set<string>();
  for (const match of source.matchAll(IDENTIFIER_PATTERN)) {
    for (const part of match[0].split(WORD_BOUNDARY_PATTERN)) {
      if (part.length === 0) {
        continue;
      }
      const word = part.toLowerCase();
      tokens.add(word);
      const singular = singularOf(word);
      if (singular !== null) {
        tokens.add(singular);
      }
    }
  }
  return tokens;
}
