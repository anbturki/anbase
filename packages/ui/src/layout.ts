export const LAYOUT_SLOTS = [
  "fill",
  "scrollFill",
  "column",
  "scrollRegion",
  "centered",
] as const;

export type LayoutSlot = (typeof LAYOUT_SLOTS)[number];

/**
 * Heights flow from the root rather than from the viewport: `100vh` ignores app
 * chrome and breaks when embedded or when a mobile URL bar resizes.
 */
/**
 * Only `fill` asserts a height. `column` deliberately does not: `h-full`
 * resolves against the containing block and ignores the element's own margins,
 * while flex `align-items: stretch` subtracts them, so a margined column
 * overflows its parent by exactly the margin. Compose the two when a column
 * genuinely needs to be 100% tall - `cn(layout("fill"), layout("column"))`.
 * `scrollFill` is `fill` that also scrolls its own overflow, for a view root.
 */
export const LAYOUT_CLASSES: Record<LayoutSlot, string> = {
  fill: "h-full min-h-0",
  scrollFill: "h-full min-h-0 overflow-auto",
  column: "flex min-h-0 flex-col",
  scrollRegion: "flex-1 min-h-0 overflow-auto",
  centered: "flex flex-1 min-h-0 items-center justify-center",
};

export function layout(slot: LayoutSlot): string {
  return LAYOUT_CLASSES[slot];
}
