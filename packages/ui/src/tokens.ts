export const COLOR_ROLES = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "primary-text",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "destructive-foreground",
  "success",
  "success-foreground",
  "warning",
  "warning-foreground",
  "info",
  "info-foreground",
  "border",
  "input",
  "ring",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "sidebar",
  "sidebar-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "sidebar-ring",
] as const;

export type ColorRole = (typeof COLOR_ROLES)[number];

export const RADIUS_SCALE = [
  "sm",
  "md",
  "lg",
  "xl",
  "2xl",
  "3xl",
  "4xl",
] as const;

export type RadiusScaleStep = (typeof RADIUS_SCALE)[number];

/**
 * Mirrors the `calc()` multipliers baked into tokens.css's `@theme inline`
 * block - Tailwind v4 has no official CSS-to-TS generation, so this is the
 * one place that mapping is hand-kept in sync for callers that need the
 * scale outside CSS (e.g. deriving a `rounded` prop's default).
 */
export const RADIUS_MULTIPLIERS: Record<RadiusScaleStep, number> = {
  sm: 0.6,
  md: 0.8,
  lg: 1,
  xl: 1.4,
  "2xl": 1.8,
  "3xl": 2.2,
  "4xl": 2.6,
};

/**
 * Spelled out rather than built as `"rounded-" + step`. Tailwind's scanner
 * extracts whole candidates from file text, so a class assembled at runtime
 * is never generated and the utility silently does nothing at all - which is
 * how `rounded="xl"` shipped with no border radius. Every entry here has to
 * survive into `dist` as a literal for the consumer's `@source` scan to find
 * it. The same rule governs every *_CLASSES map below.
 */
export const RADIUS_CLASSES: Record<RadiusScaleStep, string> = {
  sm: "rounded-sm",
  md: "rounded-md",
  lg: "rounded-lg",
  xl: "rounded-xl",
  "2xl": "rounded-2xl",
  "3xl": "rounded-3xl",
  "4xl": "rounded-4xl",
};

export function radiusClassName(step: RadiusScaleStep): string {
  return RADIUS_CLASSES[step];
}

export const SHADOW_SCALE = ["xs", "sm", "md", "lg", "xl"] as const;

export type ShadowScaleStep = (typeof SHADOW_SCALE)[number];

export const DENSITY_LEVELS = ["compact", "normal", "comfortable"] as const;

export type DensityLevel = (typeof DENSITY_LEVELS)[number];

export const DENSITY_ATTRIBUTE = "data-density";

export const CONTROL_SIZES = ["xs", "sm", "md", "lg"] as const;

export type ControlSize = (typeof CONTROL_SIZES)[number];

export const CONTROL_HEIGHT_CLASSES: Record<ControlSize, string> = {
  xs: "h-(--control-height-xs)",
  sm: "h-(--control-height-sm)",
  md: "h-(--control-height-md)",
  lg: "h-(--control-height-lg)",
};

/**
 * `text-[length:var(...)]`, not the `text-(...)` shorthand: `text-(--x)`
 * compiles to `color` and `text-(length:--x)` compiles to nothing at all
 * (both verified against tailwindcss 4.3.3).
 */
export const CONTROL_FONT_CLASSES: Record<ControlSize, string> = {
  xs: "text-[length:var(--control-font-xs)]",
  sm: "text-[length:var(--control-font-sm)]",
  md: "text-[length:var(--control-font-md)]",
  lg: "text-[length:var(--control-font-lg)]",
};

export const CONTROL_SQUARE_CLASSES: Record<ControlSize, string> = {
  xs: "size-(--control-height-xs)",
  sm: "size-(--control-height-sm)",
  md: "size-(--control-height-md)",
  lg: "size-(--control-height-lg)",
};

export const CONTROL_GAP_CLASS = "gap-(--control-gap)";

export const BUTTON_PADDING_CLASSES: Record<ControlSize, string> = {
  xs: "px-(--button-padding-x-xs)",
  sm: "px-(--button-padding-x-sm)",
  md: "px-(--button-padding-x-md)",
  lg: "px-(--button-padding-x-lg)",
};

export const FIELD_PADDING_CLASSES: Record<ControlSize, string> = {
  xs: "px-(--field-padding-x-xs)",
  sm: "px-(--field-padding-x-sm)",
  md: "px-(--field-padding-x-md)",
  lg: "px-(--field-padding-x-lg)",
};

export const DISABLED_TRIGGERS = [
  "disabled",
  "dataDisabled",
  "peerDisabled",
] as const;

export type DisabledTrigger = (typeof DISABLED_TRIGGERS)[number];

/** `opacity-50` emits `opacity: 50%`; 0.5 is the same computed value. */
export const DISABLED_OPACITY_CLASSES: Record<DisabledTrigger, string> = {
  disabled: "disabled:opacity-(--disabled-opacity)",
  dataDisabled: "data-[disabled]:opacity-(--disabled-opacity)",
  peerDisabled: "peer-disabled:opacity-(--disabled-opacity)",
};

export const BORDER_SIDES = ["all", "top", "right", "bottom", "left"] as const;

export type BorderSide = (typeof BORDER_SIDES)[number];

/**
 * The `length:` hint is required. Bare `border-(--x)` sets border *color*
 * instead of width - the same trap `text-(--x)` has.
 */
export const BORDER_WIDTH_CLASSES: Record<BorderSide, string> = {
  all: "border-(length:--border-width)",
  top: "border-t-(length:--border-width)",
  right: "border-r-(length:--border-width)",
  bottom: "border-b-(length:--border-width)",
  left: "border-l-(length:--border-width)",
};

export const FOCUS_TRIGGERS = ["focus", "focusVisible"] as const;

export type FocusTrigger = (typeof FOCUS_TRIGGERS)[number];

export const RING_WIDTH_CLASSES: Record<FocusTrigger, string> = {
  focus: "focus:ring-(length:--ring-width)",
  focusVisible: "focus-visible:ring-(length:--ring-width)",
};

/**
 * The focus signal that survives --ring-width: 0, which is the default. A
 * control carrying only a ring would have no visible focus state at all once
 * the ring is zeroed, so every focusable control pairs its ring class with
 * this one: recolouring the existing border keeps the indicator at the same
 * 1px the control already reserves, so nothing reflows on focus.
 */
export const FOCUS_BORDER_CLASSES: Record<FocusTrigger, string> = {
  focus: "focus:border-ring",
  focusVisible: "focus-visible:border-ring",
};

/**
 * For a control with no border to recolour - a tab, a toggle, a slider thumb,
 * a bare button. Rings default to 0 width, and those controls would otherwise
 * ship with no focus indicator at all. An outline is the right fallback
 * rather than a ring: it is painted outside the box and never reflows layout,
 * so it costs nothing at rest. Use it INSTEAD of `outline-hidden`, which
 * suppresses exactly this.
 */
/**
 * Open/close transition for a floating surface. The scale origin is not here:
 * each Radix primitive exposes its own `--radix-*-content-transform-origin`,
 * so the surface grows out of its trigger rather than its own centre, and the
 * component pairs this with the origin utility for its own primitive.
 */
export const SURFACE_ANIMATION_CLASSES =
  "data-[state=open]:animate-surface-in data-[state=closed]:animate-surface-out";

export const FOCUS_OUTLINE_CLASS =
  "focus-visible:outline-(length:--focus-outline-width) focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * Width and colour travel together on purpose. Tailwind's
 * --tw-ring-offset-color initial-value is a hardcoded #fff, so an offset
 * without a paired colour paints a white halo on any dark background.
 */
export const RING_OFFSET_CLASS =
  "focus-visible:ring-offset-(length:--ring-offset-width) focus-visible:ring-offset-background";

export const SEPARATOR_THICKNESS_CLASSES = {
  horizontal: "h-(--border-width)",
  vertical: "w-(--border-width)",
} as const;
