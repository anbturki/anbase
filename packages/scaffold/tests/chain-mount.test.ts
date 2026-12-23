import { describe, expect, test } from "bun:test";
import {
  CHAIN_EDIT_REFUSAL,
  CHAIN_POSITION,
  type ChainEditResult,
  type ChainMount,
  IMPORT_POSITION,
  mountInChain,
  unmountFromChain,
} from "../src/chain-mount";

const GENERATED_BARREL = `import { Elysia } from "elysia";
import { appRoutes } from "./app";

export const routes = new Elysia().use(appRoutes).get("/healthz", () => ({ status: "ok" }));
`;

const FORMATTED_BARREL = `import { Elysia } from "elysia";
import { appRoutes } from "./app";

export const routes = new Elysia({ prefix: "/v1" })
  .use(appRoutes)
  .get("/healthz", () => ({ status: "ok" }));
`;

const NOTES: ChainMount = { identifier: "noteRoutes", from: "./notes" };
const TASKS: ChainMount = { identifier: "taskRoutes", from: "./tasks" };

function sourceOf(result: ChainEditResult): string {
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result.source;
}

function refusalOf(result: ChainEditResult): string | undefined {
  return result.ok ? undefined : result.reason;
}

/** What modules wrote before the shared helper: import first, `.use()` right after the root. */
function regexMount(source: string, identifier: string, from: string): string {
  return `import { ${identifier} } from "${from}";\n${source}`.replace(
    /export const routes = new Elysia\(\)/,
    `export const routes = new Elysia().use(${identifier})`,
  );
}

describe("mountInChain", () => {
  test("with the defaults, writes exactly what the regex mount wrote", () => {
    const mounted = sourceOf(mountInChain(GENERATED_BARREL, NOTES));

    expect(mounted).toBe(regexMount(GENERATED_BARREL, "noteRoutes", "./notes"));
  });

  test("running it again changes nothing", () => {
    const once = sourceOf(mountInChain(GENERATED_BARREL, NOTES));
    const twice = mountInChain(once, NOTES);

    expect(twice).toEqual({ ok: true, source: once, changed: false });
  });

  test("mounts many resources, one call at a time, each once", () => {
    let source = GENERATED_BARREL;
    for (const mount of [NOTES, TASKS, NOTES, TASKS]) {
      source = sourceOf(mountInChain(source, mount));
    }

    expect(source.match(/\.use\(noteRoutes\)/g)?.length).toBe(1);
    expect(source.match(/\.use\(taskRoutes\)/g)?.length).toBe(1);
    expect(source.match(/import \{ noteRoutes \}/g)?.length).toBe(1);
    expect(source).toContain(".use(appRoutes)");
  });

  test("finds the chain across lines and with constructor options", () => {
    const mounted = sourceOf(mountInChain(FORMATTED_BARREL, NOTES));

    expect(mounted).toContain(
      'new Elysia({ prefix: "/v1" }).use(noteRoutes)\n  .use(appRoutes)',
    );
  });

  test("mounts on the exported chain, never on another new Elysia() in the file", () => {
    const withSubApp = `import { Elysia } from "elysia";

const internal = new Elysia().get("/internal", () => "x");

export const routes = new Elysia().use(internal);
`;
    const mounted = sourceOf(mountInChain(withSubApp, NOTES));

    expect(mounted).toContain(
      'const internal = new Elysia().get("/internal", () => "x");',
    );
    expect(mounted).toContain(
      "export const routes = new Elysia().use(noteRoutes).use(internal);",
    );
  });

  test("a comment naming the binding does not count as mounted", () => {
    const commented = `${GENERATED_BARREL}// noteRoutes moved to the admin app\n`;
    const mounted = sourceOf(mountInChain(commented, NOTES));

    expect(mounted).toContain(".use(noteRoutes)");
    expect(mounted).toContain('import { noteRoutes } from "./notes";');
  });

  test("adds only the missing half when the import or the call is already there", () => {
    const importOnly = `import { noteRoutes } from "./notes";\n${GENERATED_BARREL}`;
    const mounted = sourceOf(mountInChain(importOnly, NOTES));

    expect(mounted.match(/import \{ noteRoutes \}/g)?.length).toBe(1);
    expect(mounted).toContain("new Elysia().use(noteRoutes).use(appRoutes)");
  });

  test("joins a named import of the same module", () => {
    const shared = GENERATED_BARREL.replace(
      'import { appRoutes } from "./app";',
      'import { appRoutes } from "./notes";',
    );
    const mounted = sourceOf(mountInChain(shared, NOTES));

    expect(mounted).toContain(
      'import { appRoutes, noteRoutes } from "./notes";',
    );
  });

  test("position end appends the call; importPosition after-imports places the import last", () => {
    const mounted = sourceOf(
      mountInChain(GENERATED_BARREL, {
        ...NOTES,
        position: CHAIN_POSITION.end,
        importPosition: IMPORT_POSITION.afterImports,
      }),
    );

    expect(mounted).toBe(`import { Elysia } from "elysia";
import { appRoutes } from "./app";
import { noteRoutes } from "./notes";

export const routes = new Elysia().use(appRoutes).get("/healthz", () => ({ status: "ok" })).use(noteRoutes);
`);
  });

  test("takes another export, root class and method", () => {
    const hono = `import { Hono } from "hono";

export const app = new Hono().route(books);
`;
    const mounted = sourceOf(
      mountInChain(hono, {
        identifier: "authors",
        from: "./authors",
        exportName: "app",
        rootConstructor: "Hono",
        method: "route",
      }),
    );

    expect(mounted).toContain("new Hono().route(authors).route(books)");
  });

  test("parses TypeScript", () => {
    const typed = `import type { Context } from "elysia";
import { Elysia } from "elysia";

type Ctx = Context;
const limits = { max: 10 } as const satisfies Record<string, number>;

export const routes = new Elysia().get("/x", (ctx: Ctx) => limits.max);
`;

    expect(mountInChain(typed, NOTES).ok).toBe(true);
  });

  test("refuses what it cannot edit safely, leaving the caller to warn", () => {
    expect(refusalOf(mountInChain("export const routes = (", NOTES))).toBe(
      CHAIN_EDIT_REFUSAL.unparseable,
    );
    expect(
      refusalOf(mountInChain('import { Elysia } from "elysia";\n', NOTES)),
    ).toBe(CHAIN_EDIT_REFUSAL.exportMissing);
    expect(
      refusalOf(mountInChain("export const routes = buildRoutes();\n", NOTES)),
    ).toBe(CHAIN_EDIT_REFUSAL.notAChain);
    expect(
      refusalOf(
        mountInChain("export const routes = new Elysia()[key](x);\n", NOTES),
      ),
    ).toBe(CHAIN_EDIT_REFUSAL.notAChain);
    for (const rooted of [
      "export const routes = base.use(appRoutes);\n",
      "export const routes = new Hono().use(appRoutes);\n",
    ]) {
      expect(refusalOf(mountInChain(rooted, NOTES))).toBe(
        CHAIN_EDIT_REFUSAL.notAChain,
      );
    }
  });

  test("refuses a mount whose names or specifier would inject source text", () => {
    const unsafe: ChainMount[] = [
      { identifier: "x).use(evil", from: "./x" },
      { identifier: "x", from: './x";\nimport "evil' },
      { identifier: "x", from: "./x", method: "use(evil)" },
      { identifier: "", from: "./x" },
    ];
    for (const mount of unsafe) {
      expect(refusalOf(mountInChain(GENERATED_BARREL, mount))).toBe(
        CHAIN_EDIT_REFUSAL.invalidMount,
      );
    }
  });

  test("an option passed as undefined keeps its default", () => {
    const mounted = sourceOf(
      mountInChain(GENERATED_BARREL, { ...NOTES, exportName: undefined }),
    );

    expect(mounted).toBe(regexMount(GENERATED_BARREL, "noteRoutes", "./notes"));
  });

  test("treats a binding mounted inside a nested callback as mounted", () => {
    const grouped = `import { Elysia } from "elysia";
import { noteRoutes } from "./notes";

export const routes = new Elysia().group("/v1", (app) => app.use(noteRoutes));
`;

    expect(mountInChain(grouped, NOTES)).toEqual({
      ok: true,
      source: grouped,
      changed: false,
    });
  });

  test("refuses a binding the file imports from the same module under another name", () => {
    const aliased = `import { Elysia } from "elysia";
import { noteRoutes as notes } from "./notes";

export const routes = new Elysia().use(notes);
`;

    expect(refusalOf(mountInChain(aliased, NOTES))).toBe(
      CHAIN_EDIT_REFUSAL.identifierTaken,
    );
    expect(refusalOf(unmountFromChain(aliased, NOTES))).toBe(
      CHAIN_EDIT_REFUSAL.identifierTaken,
    );
  });

  test("a property key named like the binding is not a use of it", () => {
    const keyed = `import { noteRoutes } from "./notes";\n${GENERATED_BARREL}export const labels = { noteRoutes: "Notes" };\n`;
    const mounted = sourceOf(mountInChain(keyed, NOTES));

    expect(mounted).toContain("new Elysia().use(noteRoutes).use(appRoutes)");
  });

  test("refuses a reserved word as the binding, export or root, but takes one as the method", () => {
    for (const mount of [
      { identifier: "class", from: "./x" },
      { identifier: "x", from: "./x", exportName: "default" },
      { identifier: "x", from: "./x", rootConstructor: "this" },
      { identifier: "eval", from: "./x" },
    ]) {
      expect(refusalOf(mountInChain(GENERATED_BARREL, mount))).toBe(
        CHAIN_EDIT_REFUSAL.invalidMount,
      );
    }
    const hono = `import { Hono } from "hono";\n\nexport const app = new Hono();\n`;
    const mounted = sourceOf(
      mountInChain(hono, {
        identifier: "authors",
        from: "./authors",
        exportName: "app",
        rootConstructor: "Hono",
        method: "delete",
      }),
    );

    expect(mounted).toContain("new Hono().delete(authors)");
  });

  test("edits a CRLF file at the right offsets", () => {
    const crlf = GENERATED_BARREL.replaceAll("\n", "\r\n");
    const mounted = sourceOf(mountInChain(crlf, NOTES));

    expect(mounted).toBe(
      `import { noteRoutes } from "./notes";\n${crlf.replace("new Elysia()", "new Elysia().use(noteRoutes)")}`,
    );
    expect(sourceOf(unmountFromChain(mounted, NOTES))).toBe(crlf);
  });

  test("edits a tab-indented chain at the right offsets", () => {
    const tabbed = `import { Elysia } from "elysia";
import { appRoutes } from "./app";

const limits = {
\tmax: 10,
};

export const routes = new Elysia()
\t\t.use(appRoutes)
\t\t.get("/healthz", () => limits);
`;
    const mounted = sourceOf(mountInChain(tabbed, NOTES));

    expect(mounted).toBe(
      `import { noteRoutes } from "./notes";\n${tabbed.replace("new Elysia()", "new Elysia().use(noteRoutes)")}`,
    );
    expect(sourceOf(unmountFromChain(mounted, NOTES))).toBe(tabbed);
  });

  test("keeps a byte order mark first and edits after it", () => {
    const bom = `\uFEFF${GENERATED_BARREL}`;
    const mounted = sourceOf(mountInChain(bom, NOTES));

    expect(mounted).toBe(
      `\uFEFF${regexMount(GENERATED_BARREL, "noteRoutes", "./notes")}`,
    );
    expect(sourceOf(unmountFromChain(mounted, NOTES))).toBe(bom);
  });

  test("refuses a binding name the file already uses for something else", () => {
    const otherModule = `import { noteRoutes } from "./legacy";\n${GENERATED_BARREL}`;
    const local = `${GENERATED_BARREL}const noteRoutes = 1;\n`;
    const exported = `${GENERATED_BARREL}export function noteRoutes() {}\n`;
    const typeOnly = `import type { noteRoutes } from "./notes";\n${GENERATED_BARREL}`;

    for (const source of [otherModule, local, exported, typeOnly]) {
      expect(refusalOf(mountInChain(source, NOTES))).toBe(
        CHAIN_EDIT_REFUSAL.identifierTaken,
      );
    }
  });
});

describe("unmountFromChain", () => {
  test("puts the generated barrel back byte for byte", () => {
    const mounted = sourceOf(mountInChain(GENERATED_BARREL, NOTES));

    expect(sourceOf(unmountFromChain(mounted, NOTES))).toBe(GENERATED_BARREL);
  });

  test("removes a call biome laid out on its own line", () => {
    const formatted = `import { Elysia } from "elysia";
import { appRoutes } from "./app";
import { noteRoutes } from "./notes";

export const routes = new Elysia()
  .use(noteRoutes)
  .use(appRoutes)
  .get("/healthz", () => ({ status: "ok" }));
`;
    const unmounted = sourceOf(unmountFromChain(formatted, NOTES));

    expect(unmounted).toBe(`import { Elysia } from "elysia";
import { appRoutes } from "./app";

export const routes = new Elysia()
  .use(appRoutes)
  .get("/healthz", () => ({ status: "ok" }));
`);
  });

  test("removes one resource and leaves the others mounted", () => {
    let source = GENERATED_BARREL;
    for (const mount of [NOTES, TASKS]) {
      source = sourceOf(mountInChain(source, mount));
    }
    const unmounted = sourceOf(unmountFromChain(source, NOTES));

    expect(unmounted).not.toContain("noteRoutes");
    expect(unmounted).toContain(".use(taskRoutes)");
    expect(unmounted).toContain('import { taskRoutes } from "./tasks";');
  });

  test("keeps the import while something else still names the binding", () => {
    const used = `${sourceOf(mountInChain(GENERATED_BARREL, NOTES))}export const all = [noteRoutes];\n`;
    const unmounted = sourceOf(unmountFromChain(used, NOTES));

    expect(unmounted).not.toContain(".use(noteRoutes)");
    expect(unmounted).toContain('import { noteRoutes } from "./notes";');
  });

  test("takes one specifier out of a shared import", () => {
    const shared = `import { Elysia } from "elysia";
import { appRoutes, noteRoutes, taskRoutes } from "./routes-all";

export const routes = new Elysia().use(noteRoutes).use(appRoutes).use(taskRoutes);
`;
    const mount = { identifier: "noteRoutes", from: "./routes-all" };
    const first = sourceOf(unmountFromChain(shared, mount));
    const last = sourceOf(
      unmountFromChain(first, {
        identifier: "taskRoutes",
        from: "./routes-all",
      }),
    );

    expect(first).toContain(
      'import { appRoutes, taskRoutes } from "./routes-all";',
    );
    expect(last).toContain('import { appRoutes } from "./routes-all";');
    expect(last).toContain("new Elysia().use(appRoutes);");
  });

  test("takes the last named specifier out of a default and named import", () => {
    const combined = `import { Elysia } from "elysia";
import billing, { billingRoutes } from "./billing";

export const routes = new Elysia().use(billingRoutes).use(billing);
`;
    const unmounted = sourceOf(
      unmountFromChain(combined, {
        identifier: "billingRoutes",
        from: "./billing",
      }),
    );

    expect(unmounted).toBe(`import { Elysia } from "elysia";
import billing from "./billing";

export const routes = new Elysia().use(billing);
`);
  });

  test("removes a whole import line ending in CRLF", () => {
    const crlf = `import { Elysia } from "elysia";\r\nimport { noteRoutes } from "./notes";\r\n\r\nexport const routes = new Elysia().use(noteRoutes);\r\n`;

    expect(sourceOf(unmountFromChain(crlf, NOTES))).toBe(
      `import { Elysia } from "elysia";\r\n\r\nexport const routes = new Elysia();\r\n`,
    );
  });

  test("refuses, rather than returns, an edit that would not parse", () => {
    const braceInComment = `import { Elysia } from "elysia";
import billing, { billingRoutes /* } */ } from "./billing";

export const routes = new Elysia().use(billingRoutes).use(billing);
`;

    expect(
      refusalOf(
        unmountFromChain(braceInComment, {
          identifier: "billingRoutes",
          from: "./billing",
        }),
      ),
    ).toBe(CHAIN_EDIT_REFUSAL.unparseable);
  });

  test("changes nothing when the resource is not mounted", () => {
    expect(unmountFromChain(GENERATED_BARREL, NOTES)).toEqual({
      ok: true,
      source: GENERATED_BARREL,
      changed: false,
    });
  });
});
