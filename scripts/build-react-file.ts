// Transpiles one React package source file to its dist/ counterpart,
// preserving per-file "use client" boundaries the same way scripts/
// build-package.sh's --no-bundle CLI path used to.
//
// Bun.build() is required instead of `bun build` (the CLI) because of two
// CLI limitations, both confirmed directly against a real build of
// packages/components/src/card.tsx (bun 1.3.13):
//   1. `bun build` always emits the development JSX transform
//      (`jsxDEV`/"react/jsx-dev-runtime") unless invoked with the CLI's own
//      `--production` flag, which would force minification.
//      The JS API's documented `jsx.development` option is a no-op in this
//      Bun version (verified:
//      setting it to `false` still emitted `jsxDEV`); what actually works is
//      the *process's* ambient `NODE_ENV=production` at Bun's own startup -
//      confirmed setting `process.env.NODE_ENV` mid-script has no effect,
//      only an environment variable present when the `bun` process itself
//      launches does. That's why this script is invoked with
//      `NODE_ENV=production bun run build-react-file.ts ...` rather than
//      setting it here.
//   2. A directive prologue ("use client") is only a directive when it is
//      the literal first statement of the module - the CLI's `--no-bundle`
//      mode inserts the jsx-runtime import *before* the source's own
//      directive, silently breaking the boundary (confirmed: `grep -c "use
//      client" dist/index.js` returned 0 on the published barrel). Full
//      bundling mode respects the documented `banner` option for this, but
//      full bundling also inlines every relative import into one file,
//      destroying the one-file-per-source-file shape every "use client"
//      package's build relies on (confirmed: an un-externalized bundle of
//      card.tsx inlined ./lib/variants.ts's entire contents). The
//      `relativeImportsAsEmittedFiles` plugin below keeps every relative
//      import external - a real import statement - while still going
//      through the bundler pass that resolves the jsx-runtime import
//      correctly, and rewrites it to the emitted file's full `.js` path,
//      since Node ESM (and Vitest, which reuses its loader) rejects an
//      extensionless relative specifier
//      (https://nodejs.org/api/esm.html#mandatory-file-extensions). The
//      resulting output still carries the *original*, still-misplaced
//      directive from source alongside a correct one from `banner`; the
//      relocation step below removes the duplicate rather than leaving two.

import { dirname } from "node:path";
import type { BunPlugin } from "bun";
import { emittedSpecifier } from "./lib/emitted-specifier";

const SOURCE_EXTENSIONS = [".ts", ".tsx"] as const;

const relativeImportsAsEmittedFiles: BunPlugin = {
  name: "relative-imports-as-emitted-files",
  setup(build) {
    build.onResolve({ filter: /^\.\.?\// }, (args) => ({
      path: emittedSpecifier(args.path, args.resolveDir, SOURCE_EXTENSIONS),
      external: true,
    }));
  },
};

const USE_CLIENT_DIRECTIVE = '"use client";';

const [, , entryPath, outPath] = process.argv;
if (!entryPath || !outPath) {
  console.error("usage: build-react-file.ts <entry> <outfile>");
  process.exit(1);
}

const source = await Bun.file(entryPath).text();
const isClientModule = source.startsWith(USE_CLIENT_DIRECTIVE);

const result = await Bun.build({
  entrypoints: [entryPath],
  target: "node",
  format: "esm",
  packages: "external",
  plugins: [relativeImportsAsEmittedFiles],
  banner: isClientModule ? USE_CLIENT_DIRECTIVE : undefined,
});

if (!result.success) {
  for (const log of result.logs) console.error(String(log));
  process.exit(1);
}

let code = await result.outputs[0].text();
if (isClientModule) {
  // `banner` put the directive at true line 0; the source's own
  // now-misplaced copy (Bun's bundler never removes it) still appears
  // further down as an inert duplicate statement - drop every occurrence
  // except the banner's own first line.
  const lines = code.split("\n");
  code = lines
    .filter((line, index) => index === 0 || line !== USE_CLIENT_DIRECTIVE)
    .join("\n");
}

const { mkdir } = await import("node:fs/promises");
await mkdir(dirname(outPath), { recursive: true });
await Bun.write(outPath, code);
