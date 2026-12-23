import type { MarkdownMentions, MentionRef } from "./types";

export const MENTION_KIND_PATTERN = /^[A-Za-z][\w-]*$/;

// Serialized text escapes `[` and `]` and encodes `<`, so a token that starts
// with one of them can never be produced by typing; any other first
// character lets typed text become a mention after a save and reload.
const SAFE_PATTERN_STARTS = [
  { source: "\\[", char: "[" },
  { source: "<", char: "<" },
] as const;
export type MentionPatternStart = (typeof SAFE_PATTERN_STARTS)[number]["char"];
const STATEFUL_FLAGS = /[gy]/g;

function assertMentionKind(kind: string): void {
  if (!MENTION_KIND_PATTERN.test(kind)) {
    throw new Error(
      `Mention kind "${kind}" must start with a letter and contain only letters, digits, "_" or "-".`,
    );
  }
}

export function mentionPatternStart(pattern: RegExp): MentionPatternStart {
  const start = SAFE_PATTERN_STARTS.find((candidate) =>
    pattern.source.startsWith(candidate.source),
  );
  if (start === undefined) {
    throw new Error(
      `MarkdownMentions.pattern must start with "[" or "<" (got /${pattern.source}/); any other first character lets typed text turn into a mention after a Markdown round trip.`,
    );
  }
  return start.char;
}

export function assertSafeMentionPattern(pattern: RegExp): void {
  mentionPatternStart(pattern);
}

export function anchoredPattern(pattern: RegExp): RegExp {
  return new RegExp(
    `^(?:${pattern.source})`,
    pattern.flags.replace(STATEFUL_FLAGS, ""),
  );
}

const DEFAULT_PATTERN = /\[([A-Za-z][\w-]*) id="([^"\]]*)"\]/;
const DEFAULT_ANCHORED = anchoredPattern(DEFAULT_PATTERN);

function decodeId(encoded: string): string | undefined {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}

function readDefault(token: string): MentionRef | undefined {
  const match = DEFAULT_ANCHORED.exec(token);
  const kind = match?.[1];
  const encoded = match?.[2];
  if (kind === undefined || encoded === undefined) return undefined;
  if (match?.[0] !== token) return undefined;
  const id = decodeId(encoded);
  if (id === undefined) return undefined;
  return { kind, id };
}

function writeDefault(kind: string, id: string): string {
  assertMentionKind(kind);
  return `[${kind} id="${encodeURIComponent(id)}"]`;
}

export const DEFAULT_MARKDOWN_MENTIONS: MarkdownMentions = {
  pattern: DEFAULT_PATTERN,
  write: writeDefault,
  read: readDefault,
};
