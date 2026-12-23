import type { HookPointName } from "./hook-types";

type Missing<Signatures, P extends readonly string[]> = Exclude<
  keyof Signatures & string,
  P[number]
>;

// An incomplete list asks for a second argument, so the call fails to type-check
// and the error names the missing points.
type CoversEvery<Signatures, P extends readonly string[]> = [
  Missing<Signatures, P>,
] extends [never]
  ? []
  : [missing: Missing<Signatures, P>];

/**
 * The hook point names of a signatures interface, as a tuple. The call fails to
 * type-check when the list leaves out a key, names one the interface lacks, or the
 * interface holds a key that is not `before<Op>`, `after<Op>` or `onError`.
 */
export function hookPoints<Signatures>() {
  return <
    const P extends readonly (keyof Signatures & HookPointName<string>)[],
  >(
    points: P,
    ..._complete: CoversEvery<Signatures, P>
  ): P => points;
}

/** The override point names of a signatures interface, checked like `hookPoints`. */
export function overridePoints<Signatures>() {
  return <const P extends readonly (keyof Signatures & string)[]>(
    points: P,
    ..._complete: CoversEvery<Signatures, P>
  ): P => points;
}
