# Contributing

1. Open an issue first for anything larger than a small fix.
2. `bun install`, then `bun run build`.
3. Make the change. Run the tests it touches from the repo root:
   `bun test --isolate packages/<name>`.
4. Record the version bump:
   `bun run changeset --patch @anbase/<name> -m "<what changed>"`.
5. `bun run ci:gate` must pass before you open a pull request.

## Rules the gate checks

| Check | What it holds |
|---|---|
| `check:boundary` | a package imports only what it declares, and carries no product vocabulary |
| `check:extensions` | each package declares its extension points and documents them |
| `check:docs` | `docs/site/content` matches the skills it is generated from |
| `check:leaks` | no credentials, personal emails or home paths; add your own words to a local `.leak-terms` file |

Run the leak check before every push too: `git config core.hooksPath .githooks`.

## Releasing (maintainers)

1. `bun run version:packages` turns the changesets into versions and
   changelogs. Merge that as a pull request.
2. The `publish` workflow runs the gate, then waits for approval of the `npm`
   environment and publishes every version npm lacks.
3. npm accepts a new package's first version only from a signed-in person:
   `bun run publish:package <name>`, then `scripts/trust-publisher.sh <name>`.

## Where things live

| Path | Contents |
|---|---|
| `packages/` | the published `@anbase/*` packages |
| `plugins/anbase-kit/` | the Claude Code plugin; its skills are the source of every docs page |
| `docs/site/` | the docs site; its `content/` is generated, never edited |
| `docs/mcp-server/`, `mcp/generator/` | MCP servers for the docs and the generators |
| `tools/`, `scripts/` | build, checks and publishing |

Contributions are licensed under Apache-2.0.
