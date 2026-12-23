import { InvalidEmailConfigError } from "../errors";
import {
  EMAIL_COLOR_SCHEME,
  EMAIL_COLOR_SCHEMES,
  type EmailColorScheme,
} from "./email-template";

const INLINE_SCHEME = EMAIL_COLOR_SCHEME.light;

function isColorScheme(value: unknown): value is EmailColorScheme {
  return EMAIL_COLOR_SCHEMES.some((scheme) => scheme === value);
}

/**
 * The schemes in their declared order, each once. Light is required in a
 * declared list: the inline styles every client reads carry the light
 * palette. An empty list declares none.
 */
export function resolveColorSchemes(
  schemes: readonly unknown[],
): EmailColorScheme[] {
  if (!schemes.length) return [];
  const unknown = schemes.filter((scheme) => !isColorScheme(scheme));
  if (unknown.length || !schemes.includes(INLINE_SCHEME)) {
    throw new InvalidEmailConfigError(
      `email render: colorSchemes must be empty, or include ${INLINE_SCHEME} and only ${EMAIL_COLOR_SCHEMES.join(", ")}`,
    );
  }
  return EMAIL_COLOR_SCHEMES.filter((scheme) => schemes.includes(scheme));
}
