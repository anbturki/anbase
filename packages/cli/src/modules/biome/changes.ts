import { MODULE_CHANGE_KIND, type ModuleChange } from "@anbase/scaffold";

export const BIOME_CHANGES: readonly ModuleChange[] = [
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.3.0",
    summary:
      "Scaffolds install @biomejs/biome 2.5.14; biome.json's $schema names that version, and linter.rules uses preset in place of the deprecated recommended",
    steps: [
      "At the project root, run bun add -d --exact @biomejs/biome@2.5.14 (skip it if the project already chose its own biome version)",
      "Run bunx biome migrate --write, which moves $schema to the installed version and rules.recommended to rules.preset, then bun run lint",
    ],
  },
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.4.0",
    summary:
      "biome.json leaves .svg files out, so bun run check no longer fails on the images create-next-app ships",
    steps: ['Add "!**/*.svg" to files.includes in biome.json'],
  },
];
