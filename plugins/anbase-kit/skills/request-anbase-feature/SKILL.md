---
name: request-anbase-feature
description: Request a change to the anbase framework by opening a GitHub issue on anbturki/anbase - a bug in an `@anbase/*` package, a missing option or adapter, a new package or CLI module. Searches existing issues first, drafts the failure, the evidence and the current workaround, and shows the user the text before anything is posted, because issues are public. Use on "request this from anbase", "file an anbase feature request", "report this anbase bug", "open an issue on anbase", or when a workaround in the project belongs in the package instead. Consumer projects only - inside the anbase repo itself, make the change directly instead.
---

# request-anbase-feature

Opens an issue on https://github.com/anbturki/anbase for something an
`@anbase/*` package, a CLI module or a skill should do and does not.

**Issues are public.** Never put private code, customer data, secrets,
tokens, connection strings, internal hostnames, file paths that name a
person or company, or unreleased product details in one. Reproduce the
problem with neutral names (`shop`, `acme`) and the smallest code that
shows it.

A request does not unblock the project. When the feature is held up now,
use the `anbase-eject` skill first: a package option, adapter, hook or
override, or `anbase eject <pkg>`. A change already made in an ejected copy
goes back with `anbase upstream <pkg>`, which opens a pull request, so it
needs no separate request.

## 1. Check that it belongs in anbase

- **No product vocabulary.** The package would work the same for a project
  in another domain. A rule about one product's own concepts stays in that
  project.
- **Configuration is passed in.** The request can be written as an option,
  an adapter or an extension point, not as one project's value hardcoded.
- **It is not there already.** Read the package's skill, including its
  `## Extension points` section, and the docs of the installed version
  (`node_modules/@anbase/<pkg>/dist/docs/llms.txt`). Then check whether a
  newer version has it: the package's `CHANGELOG`, or
  `bun info @anbase/<pkg> version`.

## 2. Search the existing issues

```sh
gh issue list --repo anbturki/anbase --state all --search "<package> <keywords>"
```

Read the closest matches with `gh issue view <number> --repo
anbturki/anbase --comments`. When one covers the need, offer to add the new
evidence as a comment there instead of opening a duplicate. A closed issue
often names the version that shipped the change.

## 3. Draft the issue

Write the body to a temporary file outside the repository:

```markdown
## What fails

What was attempted, what happened, and what was expected. Include the exact
error text with anything private removed.

## Evidence

Package and version, runtime and version, and a minimal reproduction, or a
link to the public documentation that shows the expected behaviour.

## Current workaround

What the project does today, and what it costs.

## Proposed shape

The option, adapter or extension point that would solve it, with its default.
Say so when this is an idea that has not been tried.

## Out of scope

What this request does not ask for.
```

- Title: `<package>: <what is missing or wrong>`, such as
  `rate-limit: allow a custom window start`.
- Separate what was observed from what is assumed. A guess is labelled as
  one.
- One request per issue.

## 4. Show the user the text, then open it

Show the full title and body and wait for a clear yes. Read the text once
more for anything private before asking.

```sh
gh issue create --repo anbturki/anbase --title "<title>" --body-file <file>
```

This needs `gh auth login`. Without it, give the user the text and the link
https://github.com/anbturki/anbase/issues/new. Report the issue URL.

## Security problems

Never describe a vulnerability in a public issue. Point the user at the
repository's Security tab (https://github.com/anbturki/anbase/security) to
report it privately.

## Following up

`gh issue view <number> --repo anbturki/anbase --comments` shows the current
state. Once a release has the change, `bun update @anbase/<pkg>`, remove the
workaround (or `anbase reattach <pkg>` for an ejected copy), and say on the
issue whether it works.
