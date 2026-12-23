import {
  ASTERISK_OPENER_KIND,
  type AsteriskOpeners,
  asteriskOpenerKind,
  blockedByRuleOfThree,
  clampAsteriskOpeners,
  NO_ASTERISK_OPENERS,
} from "./markdown-limits-asterisk";
import {
  type AutolinkWords,
  autolinkWords,
  followsAutolink,
  passCharacter,
} from "./markdown-limits-autolink";
import {
  ASTERISK,
  type EmphasisDelimiter,
  isDelimiter,
  isSpace,
  mayClose,
  mayOpen,
  nextPosition,
  onlyCloses,
  STRIKE,
} from "./markdown-limits-inline";

// marked's `delLDelim` takes one or two tildes; a longer run never opens.
const MAX_STRIKE_RUN = 2;
// A closer inside a link, HTML, math, escape or autolink closes nothing, and
// each of them starts with one of these. Code spans are tracked on their own.
const MASK_START = /[[<\\$@]|www\.|(?:https?|ftp):/i;
const CODE_TICK = "`";
// A table splits its cells before reading code spans, so a span cannot
// cross a pipe in a row.
const CELL_PIPE = "|";
// What marked reads as the character before a run right after a token.
const TOKEN_BOUNDARY = "";
// marked skips the first `*` closer after an opener when it sits between two
// `__` runs, and the first `_` between two `**` runs.
const ORPHAN_GUARD_LENGTH = 2;

// Per paragraph: how many opener characters of each delimiter may still be
// open, the `*` ones by kind, openers that may also close (never
// subtracted), and the last run.
interface EmphasisCounts {
  open: Readonly<Record<EmphasisDelimiter, number>>;
  asterisk: AsteriskOpeners;
  both: number;
  previous: string;
  previousLength: number;
}

// A backtick run that may open a code span, and the counts before it.
interface OpenCodeSpan {
  run: number;
  before: EmphasisCounts;
}

// `masked`: a closer from here to the paragraph's end may be masked.
export interface EmphasisState extends EmphasisCounts {
  masked: boolean;
}

export const INITIAL_EMPHASIS: EmphasisState = {
  open: { [ASTERISK]: 0, _: 0, [STRIKE]: 0 },
  asterisk: NO_ASTERISK_OPENERS,
  both: 0,
  masked: false,
  previous: "",
  previousLength: 0,
};

interface Walk extends EmphasisState {
  open: Record<EmphasisDelimiter, number>;
  depth: number;
  code: OpenCodeSpan | null;
}

interface Run {
  delimiter: EmphasisDelimiter;
  length: number;
  before: string;
  after: string;
  masked: boolean;
}

function total(walk: EmphasisCounts): number {
  const { open } = walk;
  return open[ASTERISK] + open._ + open[STRIKE] + walk.both;
}

function countsOf(walk: Walk): EmphasisCounts {
  const { open, asterisk, both, previous, previousLength } = walk;
  return { open: { ...open }, asterisk, both, previous, previousLength };
}

function restoreCounts(walk: Walk, counts: EmphasisCounts): void {
  walk.open = { ...counts.open };
  walk.asterisk = counts.asterisk;
  walk.both = counts.both;
  walk.previous = counts.previous;
  walk.previousLength = counts.previousLength;
}

// Past a mask start an escape or an autolink may split a long `~` run and
// leave a part that opens.
function weight(run: Run): number {
  const tooLong = run.delimiter === STRIKE && run.length > MAX_STRIKE_RUN;
  if (!tooLong) return run.length;
  return run.masked ? MAX_STRIKE_RUN : 0;
}

function isOrphan(walk: Walk, run: Run): boolean {
  if (run.delimiter === STRIKE || walk.previous === STRIKE) return false;
  const otherKind = walk.previous !== run.delimiter;
  return otherKind && walk.previousLength >= ORPHAN_GUARD_LENGTH;
}

// A closer is subtracted only where it certainly closes. Either way marked
// keeps the part of it a span did not need, and followed by punctuation
// that part opens again.
function close(walk: Walk, run: Run, size: number): void {
  const certain = !run.masked && !isOrphan(walk, run);
  const reopened = isSpace(run.after) ? 0 : size - 1;
  const open = walk.open[run.delimiter];
  const isAsterisk = run.delimiter === ASTERISK;
  const blocked = isAsterisk ? blockedByRuleOfThree(walk.asterisk, size) : 0;
  const left = certain ? Math.max(open - size, blocked) : open;
  walk.open[run.delimiter] = Math.max(0, left, reopened);
  if (!isAsterisk) return;
  const stillOpen = walk.open[ASTERISK];
  walk.asterisk = clampAsteriskOpeners(walk.asterisk, stillOpen, reopened);
}

function addOpener(walk: Walk, run: Run, size: number): void {
  if (run.delimiter !== ASTERISK) {
    walk.open[run.delimiter] += size;
    return;
  }
  const kind = asteriskOpenerKind(run.before, size);
  if (kind === ASTERISK_OPENER_KIND.unbounded) {
    walk.both += size;
    return;
  }
  walk.open[ASTERISK] += size;
  walk.asterisk = { ...walk.asterisk, [kind]: walk.asterisk[kind] + size };
}

function addRun(walk: Walk, run: Run): void {
  const size = weight(run);
  if (mayOpen(run.delimiter, run.before, run.after)) {
    if (mayClose(run.before, run.after)) walk.both += size;
    else addOpener(walk, run, size);
  } else if (onlyCloses(run.before, run.after)) {
    close(walk, run, size);
  }
  walk.depth = Math.max(walk.depth, total(walk));
  if (run.delimiter === STRIKE) return;
  walk.previous = run.delimiter;
  walk.previousLength = run.length;
}

// Before any other mask start a backtick run is followed only by text and
// delimiter runs, so the next run of the same length on the same line
// closes its code span in marked (whose `blockSkip` hides the span from
// emphasis) and in CommonMark, and the delimiters inside were literal: the
// counts go back to before the span. A run of another length, a pipe, or
// the line's end (the next line may start a block or be a table row) means
// the span may not be hidden, so from there on nothing is subtracted.
function addTicks(walk: Walk, line: string, at: number): number {
  let end = at;
  while (line.charAt(end) === CODE_TICK) end += 1;
  const run = end - at;
  if (walk.code === null) {
    walk.code = { run, before: countsOf(walk) };
  } else if (walk.code.run === run) {
    restoreCounts(walk, walk.code.before);
    walk.code = null;
  } else {
    giveUpCodeSpan(walk);
  }
  return end;
}

function giveUpCodeSpan(walk: Walk): void {
  walk.masked = true;
  walk.code = null;
}

// Inside a bare URL a backslash escapes nothing.
function nextCharacter(line: string, at: number, words: AutolinkWords): number {
  return followsAutolink(words, at + 1) ? at + 1 : nextPosition(line, at);
}

function maskStart(line: string, masked: boolean): number {
  if (masked) return 0;
  const at = line.search(MASK_START);
  return at === -1 ? Number.POSITIVE_INFINITY : at;
}

export interface EmphasisLine {
  depth: number;
  state: EmphasisState;
}

// The most emphasis spans marked or CommonMark could have open at once on
// this line. Closers are subtracted only where no masking can hide them.
export function emphasisDepth(line: string, from: EmphasisState): EmphasisLine {
  const walk: Walk = {
    ...from,
    open: { ...from.open },
    depth: total(from),
    code: null,
  };
  const maskAt = maskStart(line, from.masked);
  const words = autolinkWords(line);
  let at = 0;
  while (at < line.length) {
    const char = line.charAt(at);
    const unmasked = at < maskAt && !walk.masked;
    if (unmasked && char === CODE_TICK) {
      at = addTicks(walk, line, at);
      continue;
    }
    if (walk.code !== null && char === CELL_PIPE) giveUpCodeSpan(walk);
    if (!isDelimiter(char)) {
      passCharacter(words, at, char);
      at = nextCharacter(line, at, words);
      continue;
    }
    let end = at;
    while (line.charAt(end) === char) end += 1;
    const masked = !unmasked || walk.code !== null;
    const linked = followsAutolink(words, at);
    const before = linked ? TOKEN_BOUNDARY : line.charAt(at - 1);
    const after = line.charAt(end);
    const length = end - at;
    addRun(walk, { delimiter: char, length, before, after, masked });
    at = end;
  }
  const { depth, code, ...state } = walk;
  const openSpan = code !== null;
  const maskedLater = maskAt !== Number.POSITIVE_INFINITY;
  const masked = state.masked || openSpan || maskedLater;
  return { depth, state: { ...state, masked } };
}
