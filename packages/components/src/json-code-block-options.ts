import type { ReactNode } from "react";
import type { Rounded } from "./lib/variants";

export const JSON_OVERFLOW_MODES = ["wrap", "scroll"] as const;
export type JsonOverflowMode = (typeof JSON_OVERFLOW_MODES)[number];

export const JSON_REVEAL_TRIGGERS = ["hover", "click", "none"] as const;
export type JsonRevealTrigger = (typeof JSON_REVEAL_TRIGGERS)[number];

export const JSON_REVEAL_SURFACES = ["tooltip", "popover", "inline"] as const;
export type JsonRevealSurface = (typeof JSON_REVEAL_SURFACES)[number];

export const JSON_TRUNCATE_INDICATORS = ["ellipsis", "icon", "both"] as const;
export type JsonTruncateIndicator = (typeof JSON_TRUNCATE_INDICATORS)[number];

export interface JsonTruncateOptions {
  /** Longest string value kept, in characters of the decoded value. */
  maxLength?: number;
  /** Most lines of a multi-line string value kept. */
  maxLines?: number;
  /**
   * Only string values at these paths are shortened: dot-separated keys, `*` for any one key
   * or array index (`"messages.*.content"`). Unset shortens every string value.
   */
  paths?: string[];
  indicator?: JsonTruncateIndicator;
  /** Replaces the info icon drawn by the `icon` and `both` indicators. */
  icon?: ReactNode;
}

export interface JsonRevealOptions {
  trigger?: JsonRevealTrigger;
  surface?: JsonRevealSurface;
  /** Milliseconds a hover waits before opening. */
  delay?: number;
  /** Milliseconds a hover popover stays open after the pointer leaves it. */
  closeDelay?: number;
  /** Tallest the tooltip or popover grows before it scrolls, as a CSS length. */
  maxHeight?: string;
  /** Adds a copy button for the full value to the popover, click-opened tooltip and inline surfaces. */
  copyValue?: boolean;
  /** Draws the full value; the decoded string as plain text when unset. */
  renderValue?: (value: string, path: string) => ReactNode;
  /** Merged onto the tooltip or popover content. */
  className?: string;
}

export interface JsonCodeBlockLabels {
  copy: string;
  /** Shown after a copy; the copy button's own default when unset. */
  copied?: string;
  reveal: string;
  collapse: string;
  copyValue: string;
  expandLine: (line: number) => string;
  collapseLine: (line: number) => string;
  /** The footer under a payload cut at the rendered-line cap. */
  moreLines: (hidden: number) => string;
}

export const DEFAULT_JSON_CODE_BLOCK_LABELS: JsonCodeBlockLabels = {
  copy: "Copy JSON",
  reveal: "Show full value",
  collapse: "Show less",
  copyValue: "Copy value",
  expandLine: (line) => `Expand line ${line}`,
  collapseLine: (line) => `Collapse line ${line}`,
  moreLines: (hidden) =>
    `${hidden} more lines - use copy to take the whole payload`,
};

export const DEFAULT_JSON_OVERFLOW: JsonOverflowMode = "wrap";

export const DEFAULT_JSON_ROUNDED: Rounded = "lg";

/** The scroller's cap when `maxHeight` is unset. */
export const DEFAULT_JSON_MAX_HEIGHT = "32rem";

// A whole class literal: Tailwind emits only classes it finds verbatim in the source.
export const DEFAULT_JSON_MAX_HEIGHT_CLASS =
  "max-h-[32rem]" satisfies `max-h-[${typeof DEFAULT_JSON_MAX_HEIGHT}]`;

// Beyond this the viewer stops drawing rows. A payload is occasionally
// enormous, and a few thousand DOM rows is where scrolling starts to
// stutter; the copy button still yields the whole document, so nothing is
// unreachable.
export const DEFAULT_JSON_MAX_RENDERED_LINES = 2000;

export const DEFAULT_JSON_TRUNCATE_INDICATOR: JsonTruncateIndicator =
  "ellipsis";

type JsonRevealDefaults = Required<
  Pick<
    JsonRevealOptions,
    "trigger" | "surface" | "delay" | "closeDelay" | "maxHeight" | "copyValue"
  >
>;

/** Reveal options with every defaulted field filled in. */
export type ResolvedJsonReveal = JsonRevealOptions & JsonRevealDefaults;

export const DEFAULT_JSON_REVEAL = {
  trigger: "hover",
  surface: "tooltip",
  delay: 700,
  closeDelay: 300,
  maxHeight: "20rem",
  copyValue: true,
} as const satisfies JsonRevealDefaults;
