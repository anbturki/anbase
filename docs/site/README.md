# Docs site

The Fumadocs site for `@anbase/*`. `content/docs` is generated from
`plugins/anbase-kit/skills`:

```bash
bun --filter=site run docs:generate
bun --filter=site run dev
```

`next build` writes a static site to `out/`, which `.github/workflows/docs.yml`
publishes to Cloudflare Workers. Any static host works:

| Variable | Default | Meaning |
|---|---|---|
| `DOCS_ORIGIN` | `http://localhost:3000` | the origin of canonical links, share images, the sitemap and `llms.txt` |
| `DOCS_BASE_PATH` | empty | the path the site is served under, such as `/anbase` |
