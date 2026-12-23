import { generateCode, parseModule } from "magicast";
import { read, write } from "./files";

export async function addImport(
  path: string,
  spec: { from: string; named?: readonly string[]; default?: string },
): Promise<void> {
  const source = await read(path);
  const mod = parseModule(source);

  const existing = new Set<string>();
  const importsRecord = mod.imports as unknown as Record<
    string,
    { from: string; imported: string; local: string } | undefined
  >;
  for (const local of Object.keys(importsRecord)) {
    const imp = importsRecord[local];
    if (imp && imp.from === spec.from) existing.add(imp.imported);
  }

  let changed = false;
  if (spec.default && !existing.has("default")) {
    mod.imports.$add({
      from: spec.from,
      imported: "default",
      local: spec.default,
    });
    changed = true;
  }
  for (const name of spec.named ?? []) {
    if (existing.has(name)) continue;
    mod.imports.$add({ from: spec.from, imported: name, local: name });
    changed = true;
  }

  if (!changed) return;

  const { code } = generateCode(mod);
  if (code !== source) {
    await write(path, code, { overwrite: true });
  }
}

/**
 * Wrap the first occurrence of `{children}` in a Next.js `app/layout.tsx`-style
 * file with `<TagName>{children}</TagName>`, and add an import for that tag.
 *
 * Idempotent: if the import line is already present (same module's prior run,
 * or repeat invocation), the source is returned unchanged.
 *
 * Composable: when multiple modules call this on the same file, the
 * later-applied module's tag wraps the *outer* (because it sees the existing
 * `<Earlier>{children}</Earlier>` and replaces only the inner `{children}`),
 * giving `<Outer><Inner>{children}</Inner></Outer>`. Apply order = nesting
 * order, outer-to-inner.
 *
 * Why string ops, not magicast: magicast's JSX support is shallow; rewriting
 * a JSX element's children via the proxy API loses formatting. The shape we
 * need to find is small and predictable in a Next layout, so a regex pass is
 * more robust here.
 *
 * Multi-line `import { ... } from "...";` blocks are supported - we scan the
 * source for the last index ending an `import` statement, not for one-line
 * matches.
 */
export function wrapLayoutWithProvider(
  source: string,
  importLine: string,
  providerTag: string,
): string {
  if (source.includes(importLine)) return source;

  // Find the end of the last top-level import statement, supporting both
  // single-line and multi-line forms (`import { a, b, c } from "x";` split
  // across lines is common after biome reflows long imports).
  const importEnd = findLastImportEnd(source);
  if (importEnd === -1) {
    throw new Error(
      "layout.tsx has no imports - cannot determine where to add provider import",
    );
  }
  const withImport = `${source.slice(0, importEnd)}\n${importLine}${source.slice(importEnd)}`;

  if (!withImport.includes("{children}")) {
    throw new Error("layout.tsx has no {children} reference - cannot wrap");
  }
  return withImport.replace(
    "{children}",
    `<${providerTag}>{children}</${providerTag}>`,
  );
}

/**
 * Returns the offset just after the closing `;` of the last `import ...;`
 * statement at the top of `source`, or -1 if there is none.
 *
 * Scans forward statement-by-statement, treating only top-level (column-0)
 * `import` keywords as starts of import statements. Stops at the first
 * non-import top-level statement.
 */
function findLastImportEnd(source: string): number {
  let lastEnd = -1;
  // ^[ \t]*import\b matches `import` at the start of a line (with optional
  // leading whitespace, though create-next-app produces column-0 imports).
  const importStart = /^[ \t]*import\b/gm;
  let match: RegExpExecArray | null = importStart.exec(source);
  while (match !== null) {
    // Find the terminating semicolon for this import statement, skipping
    // semicolons that appear inside strings (rare in imports, but possible
    // in path strings like `import "./foo;bar.css"` - cover the common case).
    const stmtEnd = source.indexOf(";", match.index);
    if (stmtEnd === -1) break;
    lastEnd = stmtEnd + 1;
    importStart.lastIndex = stmtEnd + 1;
    match = importStart.exec(source);
  }
  return lastEnd;
}
