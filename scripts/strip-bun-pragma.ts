// `bun build` marks an entry that starts with `#!/usr/bin/env bun` as
// already transpiled (`// @bun`), and the Bun runtime then decodes that file
// as Latin-1, while the bundler keeps its non-ASCII text as UTF-8. Bun 1.4.2
// wrote the CLI's Arabic template as mojibake this way. Without the pragma
// Bun reads the file as UTF-8. The line is blanked, not removed, so a linked
// sourcemap's line mappings still hold.

const BUN_PRAGMA = "// @bun";
const HEADER_LINES = 3;

const [, , path] = process.argv;
if (!path) {
  console.error("usage: strip-bun-pragma.ts <file>");
  process.exit(1);
}

const file = Bun.file(path);
if (await file.exists()) {
  const lines = (await file.text()).split("\n");
  const index = lines
    .slice(0, HEADER_LINES)
    .findIndex((line) => line.trim() === BUN_PRAGMA);
  if (index !== -1) {
    lines[index] = "";
    await Bun.write(path, lines.join("\n"));
  }
}
