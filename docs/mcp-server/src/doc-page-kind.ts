/**
 * The `kind` frontmatter contract between the site generator, which writes it,
 * and the docs store, which refuses a page without it. Deliberately free of
 * imports so the generator can take the constant without pulling the store's
 * search index in with it.
 */
export const DOC_PAGE_KINDS = ["package", "guide", "index"] as const;
export type DocPageKind = (typeof DOC_PAGE_KINDS)[number];

export const PACKAGE_PAGE_KIND = "package" satisfies DocPageKind;
