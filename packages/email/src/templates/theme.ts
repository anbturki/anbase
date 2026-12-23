import { checkTheme } from "./theme-values";

export interface EmailColors {
  background: string;
  surface: string;
  text: string;
  mutedText: string;
  border: string;
  accent: string;
  accentText: string;
  codeBackground: string;
}

export interface EmailTheme {
  fontFamily: string;
  monoFontFamily: string;
  /** Corner radius of the card, the button and the code box. */
  radius: string;
  /** Widest the message card grows. */
  contentWidth: string;
  fontSize: string;
  headingSize: string;
  codeSize: string;
  noteSize: string;
  codeLetterSpacing: string;
  /** Around the card, inside the page. */
  pagePadding: string;
  /** Space below each block, inside the code box, and above the footer. */
  blockGap: string;
  cardPadding: string;
  buttonPadding: string;
  /** Of paragraphs, notes and the footer. */
  lineHeight: string;
  headingLineHeight: string;
  buttonLineHeight: string;
  /** Of the heading, the code and the button label. */
  fontWeightStrong: string;
  /** Of the card border and the divider. */
  borderWidth: string;
  colors: EmailColors;
  /** Used under `prefers-color-scheme: dark`, where the mail client honours it. */
  darkColors: EmailColors;
}

export interface EmailThemeOverrides
  extends Partial<Omit<EmailTheme, "colors" | "darkColors">> {
  colors?: Partial<EmailColors>;
  darkColors?: Partial<EmailColors>;
}

// @anbase/ui's default light and dark tokens, converted from oklch to hex:
// most mail clients read neither oklch nor CSS custom properties.
export const DEFAULT_EMAIL_THEME: EmailTheme = {
  fontFamily:
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  monoFontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  radius: "4px",
  contentWidth: "560px",
  fontSize: "16px",
  headingSize: "20px",
  codeSize: "28px",
  noteSize: "13px",
  codeLetterSpacing: "4px",
  pagePadding: "24px 12px",
  blockGap: "16px",
  cardPadding: "32px 24px",
  buttonPadding: "12px 24px",
  lineHeight: "1.5",
  headingLineHeight: "1.3",
  buttonLineHeight: "1.2",
  fontWeightStrong: "600",
  borderWidth: "1px",
  colors: {
    background: "#f5f5f5",
    surface: "#ffffff",
    text: "#0a0a0a",
    mutedText: "#555555",
    border: "#e5e5e5",
    accent: "#87c334",
    accentText: "#0a0a0a",
    codeBackground: "#f5f5f5",
  },
  darkColors: {
    background: "#0a0a0a",
    surface: "#171717",
    text: "#fafafa",
    mutedText: "#b7b7b7",
    border: "#262626",
    accent: "#87c334",
    accentText: "#0a0a0a",
    codeBackground: "#262626",
  },
};

function resolveColors(
  base: EmailColors,
  over: Partial<EmailColors> = {},
): EmailColors {
  return {
    background: over.background ?? base.background,
    surface: over.surface ?? base.surface,
    text: over.text ?? base.text,
    mutedText: over.mutedText ?? base.mutedText,
    border: over.border ?? base.border,
    accent: over.accent ?? base.accent,
    accentText: over.accentText ?? base.accentText,
    codeBackground: over.codeBackground ?? base.codeBackground,
  };
}

/** `over` laid on `base` field by field, each palette color by color. */
export function mergeThemeOverrides(
  base: EmailThemeOverrides = {},
  over: EmailThemeOverrides = {},
): EmailThemeOverrides {
  return {
    ...base,
    ...over,
    colors: { ...base.colors, ...over.colors },
    darkColors: { ...base.darkColors, ...over.darkColors },
  };
}

/** The default theme with `overrides` laid over it, field by field and color by color. */
export function resolveEmailTheme(
  overrides: EmailThemeOverrides = {},
): EmailTheme {
  const base = DEFAULT_EMAIL_THEME;
  const theme: EmailTheme = {
    fontFamily: overrides.fontFamily ?? base.fontFamily,
    monoFontFamily: overrides.monoFontFamily ?? base.monoFontFamily,
    radius: overrides.radius ?? base.radius,
    contentWidth: overrides.contentWidth ?? base.contentWidth,
    fontSize: overrides.fontSize ?? base.fontSize,
    headingSize: overrides.headingSize ?? base.headingSize,
    codeSize: overrides.codeSize ?? base.codeSize,
    noteSize: overrides.noteSize ?? base.noteSize,
    codeLetterSpacing: overrides.codeLetterSpacing ?? base.codeLetterSpacing,
    pagePadding: overrides.pagePadding ?? base.pagePadding,
    blockGap: overrides.blockGap ?? base.blockGap,
    cardPadding: overrides.cardPadding ?? base.cardPadding,
    buttonPadding: overrides.buttonPadding ?? base.buttonPadding,
    lineHeight: overrides.lineHeight ?? base.lineHeight,
    headingLineHeight: overrides.headingLineHeight ?? base.headingLineHeight,
    buttonLineHeight: overrides.buttonLineHeight ?? base.buttonLineHeight,
    fontWeightStrong: overrides.fontWeightStrong ?? base.fontWeightStrong,
    borderWidth: overrides.borderWidth ?? base.borderWidth,
    colors: resolveColors(base.colors, overrides.colors),
    darkColors: resolveColors(base.darkColors, overrides.darkColors),
  };
  checkTheme(theme);
  return theme;
}
