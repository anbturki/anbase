---
name: anbase-eject
description: Consumer projects only - what to do when an `@anbase/*` package or generated anbase code blocks work mid-feature, so the project never waits for an anbase release. Covers the order to try (package option, adapter, hook or override; edit the create-once file; `anbase eject <pkg>`), changing an ejected package to a standard anbase will accept, sending the change back with `anbase upstream <pkg>`, returning with `anbase reattach <pkg>`, and the `anbase doctor` report. Use on "anbase doesn't support X", "I need to change @anbase/<pkg>", "eject", "upstream this", "reattach", or before filing an anbase feature request. Inside the anbase repo itself, change the package directly instead.
---

# anbase-eject

A project never stops to wait for anbase. When a package or generated file
does not do what the feature needs, unblock locally first, ship the feature,
and send the change back to anbase afterwards.

## 1. Pick the cheapest way through

Try these in order and stop at the first that works.

| # | Option | When it fits | How |
|---|---|---|---|
| 1 | Package option | The behaviour is already a setting | The package's own skill (`anbase-<pkg>`) lists every option and default |
| 2 | Adapter, hook, override or plugin | You need a different implementation, or code before or after an operation | The package skill's "Extension points" section, or its `<PKG>_EXTENSION_POINTS` export (e.g. `EMAIL_EXTENSION_POINTS`), which lists every hook, override and plugin entry the installed version has; the contract is in `anbase-extend`. In a generated project, the seeded extension file (`email-app.ts`, `auth-app.ts`) holds them without editing generated code |
| 3 | Edit the generated file | The code was written by `anbase init` or `anbase add` in a create-once project | Edit it like any project file. A managed project converts first with `anbase ownership create-once` (see `anbase-cli`) |
| 4 | `anbase eject <pkg>` | The change is inside the package and none of the above reach it | Section 2 |
| 5 | Feature request | You want anbase to build it, and can wait | `request-anbase-feature`; still unblock with 1-4 first |

## 2. Eject, change, upstream, reattach

```sh
bunx anbase eject <pkg>          # copy @anbase/<pkg> source into the workspace, same package name
# change it, test it, ship the feature
bunx anbase upstream <pkg>       # send the change to anbase as a pull request
# after anbase merges and publishes it:
bunx anbase reattach <pkg>       # drop the local copy, depend on the published version again
bunx anbase doctor               # lists ejected packages and how far each is behind
```

- App imports do not change: the ejected copy keeps the name `@anbase/<pkg>`
  and the project depends on it through `workspace:*`.
- Eject also writes a root `overrides` entry so every other `@anbase/*`
  package uses the ejected copy instead of installing its own. Leave it in
  place; `reattach` removes it. `doctor` fails if a second copy appears.
- Every flag, answer and default for these commands is in the `anbase-cli`
  skill.

## 3. Change an ejected package so anbase will take it

An upstreamed change goes through anbase's own review. It is accepted
quickly when it already meets anbase's rules:

- **Generic.** No product names, product concepts or project-specific
  values in the package. A product need becomes an option, an adapter or a
  hook with today's behaviour as the default.
- **Configurable, never static.** Every new value is an option with a
  default, collected in the package's one defaults table. Config is passed in
  by the caller, never read from `process.env` inside the package.
- **Hexagonal.** Anything that could have more than one implementation is a
  port with an adapter, and the kinds are an `as const` list.
- **Additive.** No change to an existing option's name, default or behaviour,
  so other projects on the published version are not broken.
- **Library-first.** Use a popular, maintained library or CLI rather than
  hand-writing one.
- **Tested.** Add tests that fail without the change, in the package's own
  test folder, and run them.
- **Documented.** Note the new option or hook in the upstream description so
  anbase can add it to the package skill.

Prefer an extension point over a direct behaviour change. If your change can
be expressed as "a hook here" or "an adapter for this port", upstream that.
anbase then ships the extension point, and the next project needs no eject.

## 4. Scripting eject, upstream and reattach (`--json`)

Every one of the three takes `--json` and prints one JSON document on stdout; install and git output go to stderr.

| Flag | Commands | Default | Effect |
|---|---|---|---|
| `--detail summary\|full` | upstream, reattach | `summary` | `full` adds the diff text (`patch.text`, `missingChanges.text`); `summary` gives the changed files and the size only |

Gotchas:
- A release that lacks your changes makes `reattach --json` exit 1 with `RELEASE_MISSING_CHANGES`; `data.missingChanges.files` lists what would be lost. Re-run with `--force` to drop them.
- A bad flag value (`--source bogus`, `--detail nope`) exits 2 (`INVALID_FLAG_VALUE`), not 1.
- `upstream --json` on an unchanged copy returns `"noop": true` and delivers nothing.

## 5. Gotchas

- **Security fixes stop while ejected.** An ejected `auth`, `crypto`,
  `egress` or `rate-limit` gets no fixes from `bun update`. Reattach as soon
  as your change is published, and watch `anbase doctor`.
- **Missing release tag.** Eject reads the package source at its release tag.
  If the tag for your installed version does not exist, eject stops with a
  message. Move to a tagged version, or eject from a local clone of the anbase
  repository at that version (see `anbase-cli`).
- **Next.js apps** may need the ejected package in `transpilePackages`;
  `anbase-cli` says when.
- **Reattach refuses** when the published version does not contain your
  change (anbase may have changed it in review). It prints the difference:
  adapt your code to the published shape, or stay ejected and `upstream`
  again.
- **Upstream sends only what the project's git would commit.** A file in
  the copy that the project's `.gitignore` covers (`.dev.vars`, `.env.*`, a
  key file) is left out of the patch. Outside a git repository every file in
  the copy is sent, so check the patch with `--dry-run` first.
- **Unknown flags are refused.** `eject`, `upstream` and `reattach` exit 2
  on any flag they do not take (a typo such as `--dryrun`, or `-cwd` with
  one dash) and on a switch given a value (`--dry-run=yes`), and print the
  flags they accept. Nothing is written; fix the flag and re-run.
