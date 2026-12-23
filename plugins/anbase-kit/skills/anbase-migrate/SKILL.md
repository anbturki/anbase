---
name: anbase-migrate
description: A one-time, two-way audit that migrates a project toward anbase - finding project-local code generic enough to move into anbase, finding anbase packages the project should adopt instead of its own hand-rolled equivalent, requesting that anbase make an existing package configurable when it almost fits but doesn't, and updating the project's own CLAUDE.md with durable guidance on when/how to use anbase. Use on "migrate this project to anbase", "audit this repo against anbase", "what should we move to/from anbase", or when moving an existing project onto anbase for the first time. Composes the `anbase` skill (package index, install, bar-check) and `request-anbase-feature` (filing mechanism) rather than replacing either - this skill is the audit and the follow-through, not a new proposal format. Consumer projects only - inside the anbase repo itself, fix or build the change directly instead.
---

# anbase-migrate

A one-time (or periodic) pass over an existing project that answers two questions
together, since answering only one leaves real value on the table: **what does
this project hand-roll that anbase should own instead**, and **what does this
project hand-roll that anbase already owns and the project just hasn't
adopted**. Running only the first turns into an endless proposal mill; running
only the second misses real generalizable work sitting in the project. Read
the `anbase` skill first (package index, the "zero business logic" bar, the
audience split) - this skill assumes it, it doesn't restate it.

## Before starting: confirm the target is a consumer project, not anbase itself

This skill runs from inside the project being migrated, never from inside a
clone of the anbase repository. If asked to "migrate anbase to anbase," that
request doesn't apply; say so.

## Step 1: two-way inventory

Both directions in the same pass - they use overlapping information (the
package index) so running them
together is cheaper than two separate sessions, and a finding in one direction
often explains a finding in the other (code the project hand-rolled *because*
it didn't know anbase already had it).

**Outbound (project → anbase): find code that should move out.**
1. Read the `anbase` skill's package index (or call `list_packages` on the
   `anbase-docs` MCP server where it is connected) so the search below is
   checked against what exists *right now*, not memory.
2. Grep the project for infrastructure-shaped code with no product vocabulary:
   logging setup, error taxonomies, rate limiting, caching, retry/backoff,
   pagination envelopes, OAuth/session helpers, webhook signature verification,
   worker supervision, secret handling, MCP tool scaffolding - the same list
   the `anbase` skill's own trigger phrases name.
3. For each candidate, apply the exact bar `anbase`/`request-anbase-feature`
   already use - don't restate it here, apply it: no product vocabulary, config
   passed in explicitly, more than a hypothetical second consumer. A candidate
   that fails the bar stays in the project; say why, don't force it.

**Inbound (anbase → project): find code that should be replaced with an adopt.**
1. For each package in the index, check whether the project already hand-rolls
   the same concern (a project-local logger wrapper when `@anbase/logger`
   exists, a hand-rolled rate limiter when `@anbase/rate-limit` exists, and so
   on - cross-reference against the trigger list in the `anbase` skill's own
   description).
2. A match here is a **replace-with-adopt candidate**, not a proposal - it
   doesn't go through `request-anbase-feature` at all, since anbase already has
   it. See Step 3.

Produce one list per direction before moving on - don't interleave filing with
discovery, so the full picture is visible before any request goes out.

## Step 2: outbound findings - two possible outcomes, not one

A migration changes the project, not anbase, so **building directly in anbase
is never one of the outcomes here**. For each outbound candidate that clears
the bar in Step 1, it lands in exactly one of these:

1. **Doesn't exist in anbase yet** - request it. Say which of the two it is:
   a working, framework-agnostic implementation anbase could generalize, or a
   real gap whose right design is still open. Never write the second as if it
   were the first.
2. **Exists in anbase already, but doesn't fit as-is** - `request-anbase-feature`
   covers this case too (a config knob on an existing package, not just a new
   package) - file it the same way, scoped as an enhancement to the existing package
   ("`@anbase/rate-limit` needs a header-only client-key mode" rather than a
   new package), and say explicitly why hardcoding the behavior locally
   instead would violate "extend by composing, not forking" (the `anbase`
   skill's "Extending something project-specific, not anbase itself"
   section).

File each one through the `request-anbase-feature` skill, which searches the
existing issues and shows the user the text first. Issues are public: describe
the general need, never the project's own code, names or data.

## Step 3: inbound findings - adopt

For each inbound (already-covered) candidate:

1. `bun add @anbase/<pkg>` in the workspace that uses it (see the
   `anbase-setup` skill if this project has never used anbase before).
2. Load that package's own `anbase-<name>` skill and follow its usage
   conventions exactly - don't half-port the old local code's shape onto the
   new dependency.
3. Remove the project-local equivalent once the adopt is verified working -
   an adopt that leaves the old code sitting alongside the new dependency
   "just in case" isn't a migration, it's an extra unused file.
4. Prefer `anbase add <module>` for wiring an existing module in over
   hand-copying files from another project - see the `anbase-cli` skill.

## Step 4: update the project's own agent instructions

This is the durable output of the whole pass, not an afterthought - without it,
the next session in this project re-derives everything Step 1-3 just
established. Update the **project-scope `CLAUDE.md`** - the one checked into
this project's own repo root, version-controlled, shared with the team (never
anyone's personal `~/.claude/CLAUDE.md`, and never this skill's own
file). Add or update a short section stating:

- Which `@anbase/*` packages this project actually uses, one line each (name +
  what it's for) - not the whole anbase package index, just this project's
  real dependency list.
- When to reach for one of them vs. writing project-local code - point back at
  the `anbase` skill's own bar (no product vocabulary, etc.) so a future
  session can make the same call without re-deriving it.
- Which `anbase-kit` skills should be installed for this project if not
  already (`anbase` always; `anbase-<name>` for each package actually in use;
  `anbase-migrate` itself if this pass should repeat periodically).

Keep it short - a pointer to the skills that own the detail, not a copy of
their content. This section rots the same way any other doc does if a later
session adds an anbase package and forgets to update it - treat it as part of
the adopt step in Step 3, not a separate chore.

## Resources

- `anbase` - package index, the "zero business logic" bar, install steps.
- `request-anbase-feature` - the filing mechanism for both outcomes in Step 2.
- `anbase-eject` - for an adopted package that almost fits and blocks the
  project before a request lands.
- `anbase-cli` - `anbase add <module>`, for scaffolding rather than
  hand-copying in Step 3.
- `node_modules/@anbase/<pkg>/dist/docs/` - the docs of the version the
  project installed.

## What this is not

- **Not a substitute for `request-anbase-feature`'s bar-check** -
  this skill runs the inventory and routes findings, it doesn't loosen the
  checklist that decides whether something belongs in anbase at all.
- **Not a one-shot "install everything."** Adopt candidates from Step 3 still
  get verified working before the old code is removed; outbound candidates
  from Step 2 still state honestly what is proven and what is an idea.
- Never commit, push or publish anything without the user's explicit
  instruction.
