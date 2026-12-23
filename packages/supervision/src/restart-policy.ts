export function exponentialBackoff(options: {
  baseMs: number;
  maxMs: number;
  factor?: number;
}): (attempt: number) => number {
  const factor = options.factor ?? 2;
  return (attempt: number) => {
    const delay = options.baseMs * factor ** attempt;
    return Math.min(delay, options.maxMs);
  };
}
