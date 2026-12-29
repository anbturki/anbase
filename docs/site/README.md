# Docs site

The Fumadocs site for `@anbase/*`. `content/docs` is generated from
`plugins/anbase-kit/skills`:

```bash
bun --filter=site run docs:generate
bunx turbo run build --filter=site   # once: the site previews the built packages
bun --filter=site run dev
```

What each page adds on top of the generated text is written by hand:

| File | Holds |
|---|---|
| `lib/packages.ts` | one line per package; versions and peers come from its `package.json` |
| `lib/snippets.ts` | the short example, split into titled steps |
| `components/demos` | the live preview, by package |
| `lib/agents.ts` | the agent setup, and the prompt the "Open in" buttons fill in |

A generated page is read as small pages: one for each `##` section, at
`/docs/<area>/<package>/<section>`. `lib/topics.ts` finds the sections and
`lib/rehype-compact.ts` keeps the first sentence of a long text and folds the
rest. An old `#section` link moves on to its page.

Agents get the same docs as text, with nothing shortened:

| Address | Answers |
|---|---|
| `/llms.txt`, `/llms-full.txt` | the list of pages, and all of them in one file |
| any docs address plus `.md`, or asked for with `Accept: text/markdown` | that page or section as Markdown (`lib/markdown.ts`) |
| `/mcp` | a read-only MCP server with `search_docs`, `read_docs` and `list_packages` (`worker/docs-mcp.ts`) |

A new package needs a line in `lib/packages.ts`, or the build stops and names it.

The build writes a static site to `out/` and the Worker that serves it to
`dist/`, and `.github/workflows/docs.yml` publishes both to Cloudflare. Any
static host works for the pages; the `.md` addresses and `/mcp` need the Worker.
To run it after a build:
`bunx wrangler dev --local-protocol https`.

| Variable | Default | Meaning |
|---|---|---|
| `DOCS_ORIGIN` | `http://localhost:3000` | the origin of canonical links, share images, the sitemap and `llms.txt` |
| `DOCS_BASE_PATH` | empty | the path the site is served under, such as `/anbase` |
