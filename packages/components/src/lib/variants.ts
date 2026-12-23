import {
  BORDER_WIDTH_CLASSES,
  BUTTON_PADDING_CLASSES,
  CONTROL_FONT_CLASSES,
  CONTROL_HEIGHT_CLASSES,
  CONTROL_SIZES,
  CONTROL_SQUARE_CLASSES,
  type ControlSize,
  FIELD_PADDING_CLASSES,
  RADIUS_SCALE,
  type RadiusScaleStep,
  radiusClassName,
} from "@anbase/ui";

export const ROUNDED_STEPS = ["none", ...RADIUS_SCALE, "full"] as const;
export type Rounded = (typeof ROUNDED_STEPS)[number];

export function roundedClassName(step: Rounded): string {
  if (step === "none") {
    return "rounded-none";
  }
  if (step === "full") {
    return "rounded-full";
  }
  return radiusClassName(step as RadiusScaleStep);
}

export function roundedVariantMap(): Record<Rounded, string> {
  return Object.fromEntries(
    ROUNDED_STEPS.map((step) => [step, roundedClassName(step)]),
  ) as Record<Rounded, string>;
}

export const COMPONENT_SIZES = CONTROL_SIZES;
export type ComponentSize = ControlSize;

export const CONTROL_PADDING_FAMILIES = ["button", "field"] as const;
export type ControlPaddingFamily = (typeof CONTROL_PADDING_FAMILIES)[number];

const PADDING_CLASSES: Record<
  ControlPaddingFamily,
  Record<ComponentSize, string>
> = {
  button: BUTTON_PADDING_CLASSES,
  field: FIELD_PADDING_CLASSES,
};

/**
 * Sizing the control has to size the icon inside it, or asking for a smaller
 * control makes the proportion worse rather than better - a bare lucide icon
 * stays 24px inside a 28px button.
 *
 * The `:not([class*='size-'])` guard is what makes this safe to add to an
 * existing control family: a call site that already hands in an explicitly
 * sized icon keeps winning, so this reaches only the bare icons that are
 * wrong today. Written as whole literals per step because Tailwind only
 * generates candidates it finds verbatim in file text.
 */
export const CONTROL_ICON_CLASSES: Record<ComponentSize, string> = {
  xs: "[&_svg:not([class*='size-'])]:size-(--control-icon-xs)",
  sm: "[&_svg:not([class*='size-'])]:size-(--control-icon-sm)",
  md: "[&_svg:not([class*='size-'])]:size-(--control-icon-md)",
  lg: "[&_svg:not([class*='size-'])]:size-(--control-icon-lg)",
};

export function controlSizeClassName(
  family: ControlPaddingFamily,
  step: ComponentSize,
): string {
  return `${CONTROL_HEIGHT_CLASSES[step]} ${PADDING_CLASSES[family][step]} ${CONTROL_FONT_CLASSES[step]} ${CONTROL_ICON_CLASSES[step]}`;
}

export function controlSizeVariantMap(
  family: ControlPaddingFamily,
): Record<ComponentSize, string> {
  return Object.fromEntries(
    COMPONENT_SIZES.map((step) => [step, controlSizeClassName(family, step)]),
  ) as Record<ComponentSize, string>;
}

export function squareControlClassName(step: ComponentSize): string {
  return `${CONTROL_SQUARE_CLASSES[step]} p-0 ${CONTROL_FONT_CLASSES[step]} ${CONTROL_ICON_CLASSES[step]}`;
}

export const CHECKBOX_SIZE_CLASSES: Record<ComponentSize, string> = {
  xs: "size-(--checkbox-size-xs)",
  sm: "size-(--checkbox-size-sm)",
  md: "size-(--checkbox-size-md)",
  lg: "size-(--checkbox-size-lg)",
};

export const CHECKBOX_ICON_CLASSES: Record<ComponentSize, string> = {
  xs: "size-(--checkbox-icon-xs)",
  sm: "size-(--checkbox-icon-sm)",
  md: "size-(--checkbox-icon-md)",
  lg: "size-(--checkbox-icon-lg)",
};

export const SWITCH_TRACK_CLASSES: Record<ComponentSize, string> = {
  xs: "h-(--switch-height-xs) w-(--switch-width-xs)",
  sm: "h-(--switch-height-sm) w-(--switch-width-sm)",
  md: "h-(--switch-height-md) w-(--switch-width-md)",
  lg: "h-(--switch-height-lg) w-(--switch-width-lg)",
};

/**
 * Thumb travel equals thumb size at every step, which is what keeps the
 * knob inside the track once density rescales both together.
 */
export const SWITCH_THUMB_CLASSES: Record<ComponentSize, string> = {
  xs: "size-(--switch-thumb-xs) data-[state=checked]:translate-x-(--switch-thumb-xs)",
  sm: "size-(--switch-thumb-sm) data-[state=checked]:translate-x-(--switch-thumb-sm)",
  md: "size-(--switch-thumb-md) data-[state=checked]:translate-x-(--switch-thumb-md)",
  lg: "size-(--switch-thumb-lg) data-[state=checked]:translate-x-(--switch-thumb-lg)",
};

const TEXTAREA_MIN_HEIGHT_CLASSES: Record<ComponentSize, string> = {
  xs: "min-h-(--textarea-min-height-xs)",
  sm: "min-h-(--textarea-min-height-sm)",
  md: "min-h-(--textarea-min-height-md)",
  lg: "min-h-(--textarea-min-height-lg)",
};

const TEXTAREA_PADDING_Y_CLASSES: Record<ComponentSize, string> = {
  xs: "py-(--textarea-padding-y-xs)",
  sm: "py-(--textarea-padding-y-sm)",
  md: "py-(--textarea-padding-y-md)",
  lg: "py-(--textarea-padding-y-lg)",
};

export function textareaSizeVariantMap(): Record<ComponentSize, string> {
  return Object.fromEntries(
    COMPONENT_SIZES.map((step) => [
      step,
      `${TEXTAREA_MIN_HEIGHT_CLASSES[step]} ${FIELD_PADDING_CLASSES[step]} ${TEXTAREA_PADDING_Y_CLASSES[step]} ${CONTROL_FONT_CLASSES[step]}`,
    ]),
  ) as Record<ComponentSize, string>;
}

export const FIELD_VARIANTS = ["outline", "filled", "ghost"] as const;
export type FieldVariant = (typeof FIELD_VARIANTS)[number];

export const FIELD_VARIANT_CLASSES: Record<FieldVariant, string> = {
  outline: `${BORDER_WIDTH_CLASSES.all} border-input bg-(--input-bg)`,
  filled: `${BORDER_WIDTH_CLASSES.all} border-transparent bg-muted`,
  ghost: `${BORDER_WIDTH_CLASSES.all} border-transparent bg-transparent hover:bg-accent focus-visible:bg-transparent focus-visible:border-input`,
};
