export const VIOLATION_KINDS = [
  "escapes-repo",
  "escapes-package",
  "foreign-scope-import",
  "foreign-scope-dependency",
  "undeclared-dependency",
  "product-vocabulary",
] as const;

export type ViolationKind = (typeof VIOLATION_KINDS)[number];

/**
 * Scopes owned by a product rather than by the framework: a framework package
 * must never import or declare one. Add your own product scopes here.
 */
export const FOREIGN_SCOPES = ["@acme"] as const;

/** Matched against identifier tokens, not raw substrings. */
export const PRODUCT_TERMS = [
  "storefront",
  "organization",
  "suborganization",
  "subaccount",
  "tenant",
  "workspace",
] as const;

export type ProductTerm = (typeof PRODUCT_TERMS)[number];

/**
 * Per-package vocabulary exemptions. The scaffolding packages emit bun
 * workspace manifests as data, so "workspace" is their subject matter there,
 * not product vocabulary. `@anbase/cli`'s `polar` payments module also
 * describes Polar's own dashboard concept ("Organization" access token,
 * polar.sh/dashboard) - accurate to a third party's real vocabulary.
 * `@anbase/auth` and `@anbase/auth-ui` name better-auth's own
 * organization plugin and `@better-auth/api-key`'s organization-owned keys,
 * the same third-party vocabulary. Every other term and every other check
 * still applies.
 */
export const VOCABULARY_EXEMPTIONS: Readonly<
  Record<string, readonly ProductTerm[]>
> = {
  "@anbase/scaffold": ["workspace"],
  "@anbase/cli": ["workspace", "organization"],
  "@anbase/auth": ["organization"],
  "@anbase/auth-ui": ["organization"],
};

export const SCANNED_EXTENSIONS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
] as const;

export const SKIPPED_DIRECTORIES = [
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".turbo",
  ".next",
  ".git",
] as const;

export const MANIFEST_DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

export type ManifestDependencyField =
  (typeof MANIFEST_DEPENDENCY_FIELDS)[number];
