// tsc keeps each relative specifier exactly as the source wrote it, so the
// emitted declarations are unresolvable under `moduleResolution:
// node16/nodenext` (TS2835). Runs over dist/ after the declaration pass.

import { join } from "node:path";
import { Glob } from "bun";
import { rewriteDtsSpecifiers } from "./lib/rewrite-dts-specifiers";

const [, , distDir] = process.argv;
if (!distDir) {
  console.error("usage: rewrite-dts-specifiers.ts <dist-dir>");
  process.exit(1);
}

for await (const relative of new Glob("**/*.d.ts").scan(distDir)) {
  const path = join(distDir, relative);
  const source = await Bun.file(path).text();
  const rewritten = rewriteDtsSpecifiers(path, source);
  if (rewritten !== source) await Bun.write(path, rewritten);
}
