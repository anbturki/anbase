/**
 * The parts of a rendered auth page a project can give its own classes,
 * named once so every page uses the same keys.
 */
export const AUTH_ELEMENTS = [
  "root",
  "title",
  "text",
  "status",
  "error",
  "actions",
  "primaryButton",
  "secondaryButton",
  "link",
  "code",
] as const;

export type AuthElement = (typeof AUTH_ELEMENTS)[number];

export type AuthElementClasses = Readonly<Partial<Record<AuthElement, string>>>;

/** The pages an auth wiring renders itself, each able to take its own classes. */
export const AUTH_PAGES = [
  "signInLink",
  "error",
  "invitation",
  "oauthContinue",
  "oauthConsent",
] as const;

export type AuthPage = (typeof AUTH_PAGES)[number];

export interface AuthAppearance {
  /** Class names per part for every page, e.g. `{ primaryButton: buttonVariants() }`. */
  readonly elements?: AuthElementClasses;
  /** Class names for one page, over `elements`. */
  readonly pages?: Readonly<
    Partial<Record<AuthPage, { readonly elements?: AuthElementClasses }>>
  >;
}

/**
 * The classes every page starts from: the page fills the space its layout
 * gives it and centres its content, and the actions sit in a row. A class
 * set for a part replaces the one here.
 */
export const DEFAULT_AUTH_APPEARANCE = {
  elements: {
    root: "flex h-full flex-1 flex-col items-center justify-center",
    actions: "flex gap-2",
  },
} as const satisfies AuthAppearance;

/** The classes of `page`: the defaults, then `appearance.elements`, then that page's own. */
export function authElements(
  appearance: AuthAppearance | undefined,
  page: AuthPage,
): AuthElementClasses {
  return {
    ...DEFAULT_AUTH_APPEARANCE.elements,
    ...appearance?.elements,
    ...appearance?.pages?.[page]?.elements,
  };
}
