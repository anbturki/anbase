/**
 * The cut-off follows commander's suggestSimilar: at most two edits, and
 * more than 40% of the longer word left unchanged, so `--dryrun` finds
 * `--dry-run` while `--to` never suggests `--yes`.
 */
export const SUGGESTION_LIMITS = {
  maxDistance: 2,
  minSimilarity: 0.4,
} as const;

/** Levenshtein distance, two rows at a time. */
export function editDistance(from: string, to: string): number {
  let previous = Array.from({ length: to.length + 1 }, (_, column) => column);
  for (let row = 1; row <= from.length; row++) {
    const current = [row];
    for (let column = 1; column <= to.length; column++) {
      const changed = from[row - 1] === to[column - 1] ? 0 : 1;
      const deletion = (previous[column] ?? row) + 1;
      const insertion = (current[column - 1] ?? column) + 1;
      const substitution = (previous[column - 1] ?? row) + changed;
      current[column] = Math.min(deletion, insertion, substitution);
    }
    previous = current;
  }
  return previous[to.length] ?? from.length;
}

function closeEnough(
  word: string,
  candidate: string,
  distance: number,
): boolean {
  const longer = Math.max(word.length, candidate.length);
  const similarity = (longer - distance) / longer;
  const fewEdits = distance <= SUGGESTION_LIMITS.maxDistance;
  return fewEdits && similarity > SUGGESTION_LIMITS.minSimilarity;
}

/** The nearest candidate within the limits; the first one listed wins a tie. */
export function closestMatch(
  word: string,
  candidates: readonly string[],
): string | undefined {
  let best: { candidate: string; distance: number } | undefined;
  for (const candidate of candidates) {
    const distance = editDistance(word, candidate);
    const nearer = best === undefined || distance < best.distance;
    if (nearer && closeEnough(word, candidate, distance)) {
      best = { candidate, distance };
    }
  }
  return best?.candidate;
}
