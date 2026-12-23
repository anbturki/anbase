"use client";

import {
  SliderRange,
  SliderRoot,
  type SliderRootProps,
  SliderThumb,
  SliderTrack,
} from "@anbase/primitives";
import {
  cn,
  DISABLED_OPACITY_CLASSES,
  FOCUS_OUTLINE_CLASS,
  RING_OFFSET_CLASS,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { forwardRef, useMemo } from "react";

const THUMB_CLASSES = `block h-4 w-4 rounded-full border border-primary bg-background shadow transition-colors ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${RING_OFFSET_CLASS} ${FOCUS_OUTLINE_CLASS} disabled:pointer-events-none ${DISABLED_OPACITY_CLASSES.disabled}`;

export type SliderProps = SliderRootProps & {
  /**
   * aria-label doesn't cascade from the root to the actual `role="slider"`
   * thumb element, so a single-thumb slider needs one label and a range
   * slider needs one per thumb, in value order.
   */
  thumbLabels?: string | readonly string[];
};

export const Slider: ForwardRefExoticComponent<
  SliderProps & RefAttributes<HTMLSpanElement>
> = forwardRef<HTMLSpanElement, SliderProps>(
  (
    {
      className,
      value,
      defaultValue,
      min = 0,
      max = 100,
      thumbLabels,
      ...props
    },
    ref,
  ) => {
    const thumbCount = useMemo(
      () => (value ?? defaultValue ?? [min]).length,
      [value, defaultValue, min],
    );
    const labels =
      typeof thumbLabels === "string" ? [thumbLabels] : thumbLabels;
    return (
      <SliderRoot
        ref={ref}
        value={value}
        defaultValue={defaultValue}
        min={min}
        max={max}
        className={cn(
          "relative flex w-full touch-none select-none items-center",
          className,
        )}
        {...props}
      >
        <SliderTrack className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-secondary">
          <SliderRange className="absolute h-full bg-primary" />
        </SliderTrack>
        {Array.from({ length: thumbCount }, (_, index) => (
          <SliderThumb
            // biome-ignore lint/suspicious/noArrayIndexKey: static thumb count, never reordered
            key={index}
            aria-label={labels?.[index]}
            className={THUMB_CLASSES}
          />
        ))}
      </SliderRoot>
    );
  },
);
Slider.displayName = "Slider";
