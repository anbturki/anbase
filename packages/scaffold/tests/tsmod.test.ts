import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { read } from "../src/files";
import { addImport, wrapLayoutWithProvider } from "../src/tsmod";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-tsmod-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("tsmod.addImport", () => {
  test("adds a default import when none exists", async () => {
    const file = join(dir, "src.ts");
    writeFileSync(file, "export const x = 1;\n");

    await addImport(file, { from: "picocolors", default: "pc" });

    const out = await read(file);
    expect(out).toContain("import pc from");
    expect(out).toContain("picocolors");
  });

  test("adds named imports", async () => {
    const file = join(dir, "src.ts");
    writeFileSync(file, "export const x = 1;\n");

    await addImport(file, { from: "node:path", named: ["join", "resolve"] });

    const out = await read(file);
    expect(out).toContain("join");
    expect(out).toContain("resolve");
    expect(out).toContain("node:path");
  });

  test("is idempotent for already-present named imports", async () => {
    const file = join(dir, "src.ts");
    writeFileSync(
      file,
      'import { join } from "node:path";\nexport const x = 1;\n',
    );

    await addImport(file, { from: "node:path", named: ["join"] });

    const out = await read(file);
    expect(out.match(/import\s+\{\s*join\s*\}/g)).toHaveLength(1);
  });

  test("does not rewrite the file when the import already exists verbatim", async () => {
    const file = join(dir, "src.ts");
    const original = 'import pc from "picocolors";\nexport const x = 1;\n';
    writeFileSync(file, original);

    await addImport(file, { from: "picocolors", default: "pc" });

    const out = await read(file);
    expect(out).toBe(original);
  });
});

describe("tsmod.wrapLayoutWithProvider", () => {
  const NEXT_LAYOUT = `import type { Metadata } from "next";
import "./globals.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`;

  test("adds the import after the last existing import and wraps {children}", () => {
    const out = wrapLayoutWithProvider(
      NEXT_LAYOUT,
      'import { QueryProvider } from "@/providers/query-provider";',
      "QueryProvider",
    );
    expect(out).toContain(
      'import { QueryProvider } from "@/providers/query-provider";',
    );
    expect(out).toContain("<QueryProvider>{children}</QueryProvider>");
    // Import is placed after the last existing import (after `import "./globals.css";`),
    // not before any of them.
    const importIdx = out.indexOf("import { QueryProvider }");
    const globalsIdx = out.indexOf('import "./globals.css";');
    expect(importIdx).toBeGreaterThan(globalsIdx);
  });

  test("is idempotent: a second invocation with the same import line is a no-op", () => {
    const once = wrapLayoutWithProvider(
      NEXT_LAYOUT,
      'import { QueryProvider } from "@/providers/query-provider";',
      "QueryProvider",
    );
    const twice = wrapLayoutWithProvider(
      once,
      'import { QueryProvider } from "@/providers/query-provider";',
      "QueryProvider",
    );
    expect(twice).toBe(once);
  });

  test("composes when called twice with different providers (later wraps outer)", () => {
    const a = wrapLayoutWithProvider(
      NEXT_LAYOUT,
      'import { QueryProvider } from "@/providers/query-provider";',
      "QueryProvider",
    );
    const b = wrapLayoutWithProvider(
      a,
      'import { ThemeProvider } from "@/providers/theme-provider";',
      "ThemeProvider",
    );
    // The later call wraps the inner {children}, which (after the first call)
    // is `{children}` inside `<QueryProvider>`. Result: QueryProvider outer,
    // ThemeProvider inner.
    expect(b).toContain(
      "<QueryProvider><ThemeProvider>{children}</ThemeProvider></QueryProvider>",
    );
  });

  test('supports multi-line `import { a, b, c } from "x";` blocks', () => {
    const multilineLayout = `import type { Metadata } from "next";
import {
  Geist,
  Geist_Mono,
} from "next/font/google";
import "./globals.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <body>{children}</body>;
}
`;
    const out = wrapLayoutWithProvider(
      multilineLayout,
      'import { ThemeProvider } from "@/providers/theme-provider";',
      "ThemeProvider",
    );
    // The new import lands after the *last* import (`import "./globals.css";`),
    // not in the middle of the multi-line `next/font/google` block.
    const newImportIdx = out.indexOf("import { ThemeProvider }");
    const globalsIdx = out.indexOf('import "./globals.css";');
    const fontEndIdx = out.indexOf('} from "next/font/google";');
    expect(newImportIdx).toBeGreaterThan(globalsIdx);
    expect(newImportIdx).toBeGreaterThan(fontEndIdx);
    expect(out).toContain("<ThemeProvider>{children}</ThemeProvider>");
  });

  test("throws if the source has no imports", () => {
    expect(() =>
      wrapLayoutWithProvider(
        "export default function Layout() { return null; }\n",
        'import { X } from "y";',
        "X",
      ),
    ).toThrow(/no imports/);
  });

  test("throws if the source has no {children} reference", () => {
    expect(() =>
      wrapLayoutWithProvider(
        'import "./globals.css";\nexport default function Layout() { return null; }\n',
        'import { X } from "y";',
        "X",
      ),
    ).toThrow(/no \{children\} reference/);
  });
});
