export const DIFF_PART_TYPES = ["same", "del", "add"] as const;
export type DiffPartType = (typeof DIFF_PART_TYPES)[number];

export interface DiffPart {
  type: DiffPartType;
  text: string;
}

// Whitespace runs are kept as their own tokens so joining a slice back
// reproduces the input byte for byte.
function tokenize(text: string): string[] {
  return text.split(/(\s+)/u).filter((token) => token !== "");
}

function commonPrefixLength(a: string[], b: string[]): number {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a[i] === b[i]) i++;
  return i;
}

function commonSuffixLength(a: string[], b: string[], prefix: number): number {
  const limit = Math.min(a.length, b.length) - prefix;
  let i = 0;
  while (i < limit && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

/** Single-hunk word diff: the shared prefix and suffix are `same`, the middle is one `del` and one `add`. */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = tokenize(before);
  const b = tokenize(after);
  const prefix = commonPrefixLength(a, b);
  const suffix = commonSuffixLength(a, b, prefix);

  const parts: DiffPart[] = [
    { type: "same", text: a.slice(0, prefix).join("") },
    { type: "del", text: a.slice(prefix, a.length - suffix).join("") },
    { type: "add", text: b.slice(prefix, b.length - suffix).join("") },
    { type: "same", text: a.slice(a.length - suffix).join("") },
  ];
  return parts.filter((part) => part.text !== "");
}
