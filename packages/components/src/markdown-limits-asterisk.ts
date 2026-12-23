import { isDelimiter } from "./markdown-limits-inline";

// How CommonMark's rule of three may treat an opening `*` run: `plain` runs
// cannot close; `one` and `two` are runs of that length micromark also lets
// close; `unbounded` is a longer such run, counted with the openers never
// subtracted, since once partly used its remainder could be blocked by a
// closer of any length.
export const ASTERISK_OPENER_KINDS = [
  "plain",
  "one",
  "two",
  "unbounded",
] as const;
export type AsteriskOpenerKind = (typeof ASTERISK_OPENER_KINDS)[number];
export const ASTERISK_OPENER_KIND = {
  plain: "plain",
  one: "one",
  two: "two",
  unbounded: "unbounded",
} as const satisfies { [K in AsteriskOpenerKind]: K };

type BoundedKind = Exclude<
  AsteriskOpenerKind,
  typeof ASTERISK_OPENER_KIND.unbounded
>;

// Upper bounds, in characters, on the `*` openers still open, by kind.
export type AsteriskOpeners = Readonly<Record<BoundedKind, number>>;

export const NO_ASTERISK_OPENERS: AsteriskOpeners = {
  plain: 0,
  one: 0,
  two: 0,
};

const MAY_CLOSE_BY_LENGTH: Readonly<Partial<Record<number, BoundedKind>>> = {
  1: ASTERISK_OPENER_KIND.one,
  2: ASTERISK_OPENER_KIND.two,
};

// micromark-core-commonmark 2.0.3 `lib/attention.js`: a `*` run may close
// when the previous character is an attention marker (`*`, `_`, and `~`
// with GFM). After `~` the run already counts as both opening and closing,
// so only a `_` (or an escaped `*`) before the run reaches this.
export function asteriskOpenerKind(
  before: string,
  length: number,
): AsteriskOpenerKind {
  if (!isDelimiter(before)) return ASTERISK_OPENER_KIND.plain;
  return MAY_CLOSE_BY_LENGTH[length] ?? ASTERISK_OPENER_KIND.unbounded;
}

// CommonMark 0.31.2 section 6.2, rules 9 and 10: a closer cannot use an
// opener that may also close when their lengths add up to a multiple of 3
// and the closer's own length is not one. micromark walks past such an
// opener and closes until it runs out or only blocked openers are left.
// Each match shortens it by one or two, so the openers it may leave are:
// - a one-character closer stays one long: only two-character runs block it;
// - a two-character closer shrinks to one only by using a one-character
//   plain opener: a run that may close is either blocked for it (one long)
//   or used two at a time;
// - any longer closer may reach a length either run blocks.
// An opener of one or two characters it may use is always used whole.
// Two invariants keep this sound: openers that may both open and close are
// never subtracted (a closer that uses one leaves the count too high, never
// too low), and a `two` opener holds at most one span once it closes.
export function blockedByRuleOfThree(
  openers: AsteriskOpeners,
  closerLength: number,
): number {
  const { plain, one, two } = openers;
  if (closerLength === 1) return two;
  if (closerLength === 2 && plain === 0) return one;
  return Math.max(one, two);
}

// After a closer: no bucket can exceed what is still open, and the part of
// the closer marked reopens counts as plain.
export function clampAsteriskOpeners(
  openers: AsteriskOpeners,
  open: number,
  reopened: number,
): AsteriskOpeners {
  return {
    plain: Math.min(openers.plain + reopened, open),
    one: Math.min(openers.one, open),
    two: Math.min(openers.two, open),
  };
}
