export const AUDIT_SET_SOURCES = ["generated", "imported"] as const;
export type AuditSetSource = (typeof AUDIT_SET_SOURCES)[number];
export const AUDIT_SET_SOURCE = {
  generated: "generated",
  imported: "imported",
} as const satisfies Record<AuditSetSource, AuditSetSource>;

/** The closed sets audit.ts declares from the surfaces and actorKinds answers. */
export interface GeneratedAuditSets {
  readonly source: typeof AUDIT_SET_SOURCE.generated;
  readonly surfaces: readonly string[];
  readonly actorKinds: readonly string[];
}

/** The project's own sets, which audit.ts imports and re-exports. */
export interface ImportedAuditSets {
  readonly source: typeof AUDIT_SET_SOURCE.imported;
  readonly module: string;
  readonly surfacesExport: string;
  readonly actorKindsExport: string;
}

export type AuditSets = GeneratedAuditSets | ImportedAuditSets;

// A segment never starts with a dot, so only the relative form can climb.
const SEGMENT = "[A-Za-z0-9_][A-Za-z0-9_.-]*";
const SUBPATH = `(?:/${SEGMENT})*`;
const PACKAGE = `(?:@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*${SUBPATH}`;
const RELATIVE = `\\.\\.?(?:/\\.\\.)*(?:/${SEGMENT})+`;
const SUBPATH_IMPORT = `#${SEGMENT}${SUBPATH}`;
const SPECIFIER = `(?:${PACKAGE}|${RELATIVE}|${SUBPATH_IMPORT})`;
const EXPORT_NAME = "[A-Za-z_$][A-Za-z0-9_$]*";

// Split on the last `#`, so a `#imports` specifier needs no escaping.
const SETS_FROM = new RegExp(
  `^(${SPECIFIER})#(${EXPORT_NAME}),(${EXPORT_NAME})$`,
);

export const OPTIONAL_SETS_FROM = new RegExp(
  `^(?:${SPECIFIER}#${EXPORT_NAME},${EXPORT_NAME})?$`,
);
export const OPTIONAL_SETS_FROM_FORMAT =
  "empty (generate the sets) or <module>#<surfaces export>,<actor kinds export>, where <module> is a package (@scope/pkg/path), relative (./path, from the generated audit port file) or #imports specifier and each export is a JavaScript identifier";

/** Null for an empty answer; throws on one that is not `<module>#<A>,<B>`. */
export function parseSetsFrom(value: string): ImportedAuditSets | null {
  if (value === "") return null;
  const match = SETS_FROM.exec(value);
  const [, module, surfacesExport, actorKindsExport] = match ?? [];
  const parsed =
    module !== undefined &&
    surfacesExport !== undefined &&
    actorKindsExport !== undefined;
  if (!parsed) {
    throw new Error(
      `audit: setsFrom must be ${OPTIONAL_SETS_FROM_FORMAT}, not ${value}.`,
    );
  }
  if (surfacesExport === actorKindsExport) {
    throw new Error(
      `audit: setsFrom names ${surfacesExport} for both surfaces and actor kinds; name two different exports.`,
    );
  }
  return {
    source: AUDIT_SET_SOURCE.imported,
    module,
    surfacesExport,
    actorKindsExport,
  };
}
