// marked's bare URL and e-mail tokens may end on any character, and marked
// forgets the previous character after any token but text, so a delimiter
// right after one is read as if it followed whitespace.
const AUTOLINK_START = /www\.|(?:https?|ftp):|@/gi;
const WHITESPACE = /\s/;

export interface AutolinkWords {
  starts: readonly number[];
  next: number;
  linkAt: number;
  wordStart: number;
}

export function autolinkWords(line: string): AutolinkWords {
  const starts = Array.from(line.matchAll(AUTOLINK_START), (m) => m.index);
  return { starts, next: 0, linkAt: -1, wordStart: 0 };
}

export function passCharacter(
  words: AutolinkWords,
  at: number,
  char: string,
): void {
  if (WHITESPACE.test(char)) words.wordStart = at + 1;
}

// True when a bare URL or e-mail address may end right before `at`.
export function followsAutolink(words: AutolinkWords, at: number): boolean {
  while (words.next < words.starts.length) {
    const start = words.starts[words.next] ?? at;
    if (start >= at) break;
    words.linkAt = start;
    words.next += 1;
  }
  return words.linkAt >= words.wordStart;
}
