import { InvalidEmailConfigError } from "../errors";
import type { EmailTheme } from "./theme";

// Theme values are written into style attributes and a <style> block, so
// each kind is matched against what it may be, not screened for what it may
// not: nothing else (`url(`, `expression(`, entities, `;`) gets through.
const NUMBER = "(?:\\d+|\\d*\\.\\d+)";
const LENGTH = `(?:0|${NUMBER}(?:px|em|rem|%|pt))`;
const HEX = "#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})";
const CHANNEL = `\\s*${NUMBER}%?\\s*`;
const RGB = `rgba?\\(${CHANNEL}(?:,${CHANNEL}){2,3}\\)`;
const FAMILY_NAME = "(?:[A-Za-z0-9-]+(?: [A-Za-z0-9-]+)*|'[A-Za-z0-9 -]+')";

export const THEME_VALUE_KINDS = [
  "color",
  "length",
  "lengths",
  "lineHeight",
  "fontWeight",
  "fontFamily",
] as const;

export type ThemeValueKind = (typeof THEME_VALUE_KINDS)[number];

const PATTERNS: Readonly<Record<ThemeValueKind, RegExp>> = {
  color: new RegExp(`^(?:${HEX}|${RGB})$`),
  length: new RegExp(`^${LENGTH}$`),
  lengths: new RegExp(`^${LENGTH}(?: ${LENGTH}){0,3}$`),
  lineHeight: new RegExp(`^(?:${NUMBER}|${LENGTH})$`),
  fontWeight: /^(?:normal|bold|[1-9]00)$/,
  fontFamily: new RegExp(`^${FAMILY_NAME}(?:, ?${FAMILY_NAME})*$`),
};

const FORMATS: Readonly<Record<ThemeValueKind, string>> = {
  color:
    "a hex color (#rgb, #rgba, #rrggbb, #rrggbbaa) or rgb()/rgba() with numbers",
  length: "0 or a number with px, em, rem, % or pt",
  lengths: "one to four lengths separated by spaces",
  lineHeight: "a unitless number or a length",
  fontWeight: "normal, bold or 100 to 900",
  fontFamily:
    "comma-separated font names of letters, digits, spaces and dashes, optionally in single quotes",
};

export function checkThemeValue(
  name: string,
  value: string,
  kind: ThemeValueKind,
): void {
  if (PATTERNS[kind].test(value)) return;
  throw new InvalidEmailConfigError(
    `email theme: ${name} must be ${FORMATS[kind]}`,
  );
}

type ScalarField = Exclude<keyof EmailTheme, "colors" | "darkColors">;

const SCALAR_KINDS: Readonly<Record<ScalarField, ThemeValueKind>> = {
  fontFamily: "fontFamily",
  monoFontFamily: "fontFamily",
  radius: "lengths",
  contentWidth: "length",
  fontSize: "length",
  headingSize: "length",
  codeSize: "length",
  noteSize: "length",
  codeLetterSpacing: "length",
  pagePadding: "lengths",
  blockGap: "length",
  cardPadding: "lengths",
  buttonPadding: "lengths",
  lineHeight: "lineHeight",
  headingLineHeight: "lineHeight",
  buttonLineHeight: "lineHeight",
  fontWeightStrong: "fontWeight",
  borderWidth: "length",
};

function isScalarField(name: string): name is ScalarField {
  return Object.hasOwn(SCALAR_KINDS, name);
}

export function checkTheme(theme: EmailTheme): void {
  const { colors, darkColors, ...scalars } = theme;
  for (const [name, value] of Object.entries(scalars)) {
    if (isScalarField(name)) checkThemeValue(name, value, SCALAR_KINDS[name]);
  }
  for (const [name, value] of Object.entries(colors)) {
    checkThemeValue(`colors.${name}`, value, "color");
  }
  for (const [name, value] of Object.entries(darkColors)) {
    checkThemeValue(`darkColors.${name}`, value, "color");
  }
}
