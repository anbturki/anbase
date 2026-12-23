# Working in this repo

- Bun is the toolchain: `bun install`, `bun run <script>`, `bunx <pkg>`.
- Run tests from the repo root: `bun test --isolate <path>`.
- A package's `src/` runs on Node, Next.js and Workers too, so it never
  imports `bun` or calls `Bun.*` outside a Bun-specific adapter.
- Package docs live in `plugins/anbase-kit/skills/anbase-<name>/SKILL.md`.
  After editing one, run `bun --filter=site run docs:generate`; never edit
  `docs/site/content`.
- Versions come from Changesets and `bun.lock` from Bun; edit neither by hand.
- `bun run ci:gate` is the full check.
