# @anbase/docs-mcp

Local stdio MCP server that serves the `@anbase/*` documentation for the
versions a project has installed. No network, no deployed origin. It speaks
MCP 2026-07-28 and the 2025-era protocol (served through `@anbase/mcp`).

## Where pages come from

Each page comes from the first source that has it, in the order
`ANBASE_DOCS_SOURCES` gives:

| Source | Reads | Version reported |
|---|---|---|
| `installed` | `node_modules/<scope>/<pkg>/dist/docs/index.md`, the docs every tarball ships (see below), resolved from the project directory the way Node resolves an import: the nearest `node_modules` walking up wins. From a workspace root, a package only members install is served at its highest version, the others listed in `otherVersions` | the installed `package.json` `version` |
| `checkout` | this repo's generated `docs/site/content/docs/**/*.mdx` | `packages/<pkg>/package.json` `version` in this checkout; `null` for guides |

A package installed from a tarball with no `dist/docs` (published before
docs shipped), or whose docs cannot be read or exceed
`ANBASE_DOCS_MAX_DOC_BYTES`, falls back to the next source, and its results
carry `installedVersion`: the docs then describe `version`, not what the
project has. A bad package is logged and skipped; the others still load.

Sources are adapters behind one port (`src/sources/docs-source-port.ts`):
`DOCS_SOURCES` in `src/sources/index.ts` maps each kind in
`DOCS_SOURCE_KINDS` to its adapter, which reads its own settings from the
environment and describes itself for the tool descriptions. A new source is
a new adapter file plus one entry in each. The search index is a port too
(`src/search-index`, MiniSearch today). Pages are re-read whenever a file's
path, mtime or size changes, so a release or a regenerated page is served
without restarting the process.

## Tools, cheapest first

| Tool | Input | Returns |
|---|---|---|
| `search_docs` | `query`, `package?`, `limit?` (up to `ANBASE_DOCS_MAX_RESULTS`), `projectDir?` | sections split down to `ANBASE_DOCS_SECTION_DEPTH` (`Parent > Child`), each with `sectionId`, `package`, `section`, `snippet` (`ANBASE_DOCS_SNIPPET_RADIUS` characters either side of the match), `offset` in the page, `version`, `source` |
| `get_section` | `sectionId`, `offset?`, `projectDir?` | one section, `ANBASE_DOCS_PAGE_CHARS` characters per call (`truncated`, `nextOffset`), plus `pageOffset` |
| `get_package_docs` | `name`, `offset?`, `projectDir?` | the whole page, `ANBASE_DOCS_PAGE_CHARS` characters per call; pass a hit's `offset` to open it at that section |
| `list_packages` | `projectDir?` | every package with `area`, `description`, `version`, `source`, and the `sources` order |
| `list_registry_items` | `category?` (`copy-source`/`package`), `query?`, `limit?` (default 50, max 200), `cursor?`, `projectDir?` | the items of the shadcn registry `@anbase/cli` ships (`name`, `type`, `title`, `description`, `categories`, `requires`), each with `add: { command, args, display }` for `bunx shadcn@<SHADCN_CLI_VERSION> add`, the files of `requires` first, as paths from `projectDir`; `source` (`installed` or `checkout`), `version`, `total`, `nextCursor` |
| `get_registry_item` | `name` (not `registry`, the catalog), `projectDir?` | one item as shadcn reads it (files with contents and targets, dependencies, docs, meta), plus the same `add`; `found: false` for an unknown name |

Tool descriptions and input limits are rendered from the resolved settings,
so a client sees the values this server runs with. Text inputs are capped at
`ANBASE_DOCS_INPUT_MAX_CHARS`, `projectDir` at 4096.

`projectDir` is the directory whose imports the docs must match: the project
root, or the workspace member being edited (`/work/app/apps/backend`) for
exactly the version its code imports. Relative paths resolve against the
default project. A path that is not a directory is an error naming the fix.

Section ids are `<package>#<heading slugs joined by .>`, e.g.
`cli#machine-contract-json.token-budget`, with `~2`, `~3` on a repeated
heading. A heading below the depth stays inside its parent's section;
headings inside fenced code or HTML comments are ignored.

The registry tools read `node_modules/<scope>/cli/registry/` from the
nearest `node_modules` walking up from `projectDir`, else this checkout's
`packages/cli/registry/`. Pass the directory holding `components.json` as
`projectDir` so the add command's path is right there. A name is checked
against `^[a-z0-9][a-z0-9-]*$` before any file is read. A catalog or item
file that is not valid JSON of the right shape throws an error coded
`shadcn_registry_invalid`, never an empty result. `SHADCN_CLI_VERSION`
(`src/shadcn-registry.ts`) pins the shadcn the commands name; a test holds
the `anbase-cli` skill's examples to the same version.

## Resources

| URI | Content |
|---|---|
| `anbase-docs://pages/<package>` | a whole page (listed, with its version in the title) |
| `anbase-docs://pages/<package>/sections/<key>` | one section, `<key>` being a `sectionId` after `#` |

Resources always read the default project.

## Configuration

Defaults live in `DOCS_DEFAULTS` (`src/config.ts`); the checkout source's
in `CHECKOUT_DEFAULTS` (`src/sources/adapters/checkout.ts`).

| Variable | Default | Effect |
|---|---|---|
| `ANBASE_DOCS_PROJECT_DIR` | `CLAUDE_PROJECT_DIR` (Claude Code sets it on every stdio server), else the working directory | the default project |
| `ANBASE_DOCS_SOURCES` | `installed,checkout` | sources in the order consulted; `checkout` alone ignores the project's installs |
| `ANBASE_DOCS_SCOPE` | `@anbase` | the package scope read from `node_modules` and stripped from names |
| `ANBASE_DOCS_SECTION_DEPTH` | `3` | deepest heading level that starts its own section (2-6) |
| `ANBASE_DOCS_SEARCH_INDEX` | `minisearch` | the search index adapter |
| `ANBASE_DOCS_PAGE_CHARS` | `4000` | characters per `get_section` / `get_package_docs` call |
| `ANBASE_DOCS_MAX_RESULTS` | `10` | the largest `search_docs` `limit`, and its default |
| `ANBASE_DOCS_SNIPPET_RADIUS` | `200` | snippet characters either side of a match |
| `ANBASE_DOCS_INPUT_MAX_CHARS` | `512` | longest query, package name or section id |
| `ANBASE_DOCS_MAX_DOC_BYTES` | 4 MiB | larger installed `index.md` files are skipped with a log line |
| `ANBASE_DOCS_MAX_PROJECTS` | `8` | project directories kept loaded; the least recently used is dropped past it |
| `ANBASE_DOCS_CONTENT_DIR` | `docs/site/content/docs` in this checkout | the checkout source's pages |
| `ANBASE_DOCS_PACKAGES_DIR` | `packages` in this checkout | where the checkout source reads versions |

An invalid value stops the server at startup.

## Docs in every tarball

`scripts/build-package.sh` ends with `scripts/build-package-docs.ts`, which
writes three files into each package's `dist/docs/` from its skill
(`plugins/anbase-kit/skills/anbase-<name>/SKILL.md`), with the format in
`src/package-docs.ts`:

| File | Content |
|---|---|
| `index.md` | front matter (`package`, `version`, `title`, `description`, `kind`), then the skill body |
| `llms.txt` | an [llmstxt.org](https://llmstxt.org/) index: every section down to `###` (fixed, whatever `ANBASE_DOCS_SECTION_DEPTH` says) with its line range in `index.md` |
| `llms-full.txt` | the skill body without front matter |

A package with no skill builds with a warning and no `dist/docs`;
`scripts/publish.sh` runs `build-package-docs.ts --check` and refuses to
publish while any of the three is missing. Each package's `turbo.json`
hashes its own skill into its `build`, and the root `turbo.json` hashes the
docs scripts, so a skill edit rebuilds only that package.

## Running it

`bun docs/mcp-server/src/server.ts`. Register it once at user scope (root
`README.md`, "Docs"), not per project.
