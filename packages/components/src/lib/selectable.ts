import { cn, FOCUS_OUTLINE_CLASS, RING_WIDTH_CLASSES } from "@anbase/ui";

export const ACCENT_SIDES = ["left", "top"] as const;
export type AccentSide = (typeof ACCENT_SIDES)[number];

/**
 * The bar keeps one width and only changes colour, so selecting an item never
 * shifts its content sideways. Whole literals per side: Tailwind only
 * generates what it finds verbatim.
 */
const SELECTED_ACCENT_CLASSES: Record<AccentSide, string> = {
  left: "border-l-2 border-l-transparent data-[selected=true]:border-l-primary data-[selected=true]:bg-accent",
  top: "border-t-2 border-t-transparent data-[selected=true]:border-t-primary data-[selected=true]:bg-accent",
};

/**
 * Inset, because these rows usually sit flush inside a scroll pane whose
 * `overflow` would clip an outward ring or outline.
 */
export const SELECTABLE_FOCUS_CLASSES = cn(
  RING_WIDTH_CLASSES.focusVisible,
  "focus-visible:ring-inset focus-visible:ring-ring",
  FOCUS_OUTLINE_CLASS,
  "focus-visible:-outline-offset-2",
);

export function selectedAccentClassName(side: AccentSide): string {
  return SELECTED_ACCENT_CLASSES[side];
}

/**
 * `aria-current`, not `aria-pressed`: picking the item that drives a detail
 * view is "the current item in a set", and re-clicking it does not unselect
 * it the way a toggle button would. `aria-selected` is not allowed on a
 * button role at all.
 */
export function selectedAttributes(selected: boolean): {
  "aria-current": "true" | undefined;
  "data-selected": boolean;
} {
  return {
    "aria-current": selected ? "true" : undefined,
    "data-selected": selected,
  };
}
