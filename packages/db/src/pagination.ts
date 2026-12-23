export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export function clampPageSize(requested: number | undefined): number {
  if (requested === undefined || Number.isNaN(requested)) {
    return DEFAULT_PAGE_SIZE;
  }
  const floored = Math.floor(requested);
  if (floored < 1) {
    return DEFAULT_PAGE_SIZE;
  }
  return Math.min(floored, MAX_PAGE_SIZE);
}
