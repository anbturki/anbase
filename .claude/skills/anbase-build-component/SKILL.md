---
name: anbase-build-component
description: The procedure for adding or changing a UI component, variant, prop or design token in the anbase repo's frontend packages (@anbase/components, @anbase/ui, @anbase/primitives, @anbase/forms, @anbase/table, @anbase/block-editor) so it is flexible, themeable and safe for every consuming project. Use for "add a component", "add a variant/size/prop", "make X themeable", "move this component from a project into anbase", "fix a component bug", or any feature request against those packages. Covers prior-art research, the seam choice (prop vs token vs slot), cva/closed-set conventions, tokens.css, the Tailwind compile probe, accessibility, tests, barrel exports, optional-peer subpaths, skill docs and release. Run inside the anbase repo only. The anbase-component-builder agent follows this skill.
---

# anbase-build-component

The procedure for building UI in anbase. `anbase-flexibility` is the contract
this procedure satisfies - read it first. `anbase-components` and `anbase-ui`
describe what already exists; this skill describes how to add to it.

Run only inside the anbase repo checkout or a worktree of it. A consumer that
needs a component files a request instead (`request-anbase-feature`).

## 0. Load the standards first

Read `anbase-standards` before designing. It holds the rules for evidence,
prior art, code, security, URLs, tests and docs that this procedure assumes.

- **Prior art first:** study how existing software solves the same problem,
  and record what anbase adopts and where it differs, with links.
- **Docs are part of the change:** every change updates the skills and READMEs
  it affects, and the report lists the files touched.

## 1. Before writing anything

- **Read the request's evidence against the current source**, not the
  consumer's installed dist: a gap may already be closed on main. Quote
  file:line for each gap.
- **Check prior art.** The shadcn component of the same name (current v4
  source) and the Radix primitive it wraps. Match their part names and
  composition so consumers' shadcn knowledge transfers; diverge only with a
  reason.
- **Find the existing pattern in this package** for the same concern: size
  (`controlSizeVariantMap`, `CONTROL_ICON_CLASSES`), radius
  (`roundedVariantMap`, `ROUNDED_STEPS`), variant context (Tabs, Card),
  selection accent (`lib/selectable.ts`), icon sizing
  (`MENU_ITEM_ICON_CLASSES`). Reuse it; a second mechanism for the same thing
  is drift.
- **Decide each seam** with `anbase-flexibility`'s table: a call-site choice
  is a prop, an app-wide visual is a token, an element the framework owns is a
  slot or `asChild`.

## 2. Building it

- One file per component or tight compound group under
  `packages/components/src/`. `"use client"` only where the file uses state,
  effects, context or event handlers.
- Closed sets are `export const X = [...] as const` with a derived type, and
  cva maps them to whole class literals. Never build a class name from a
  fragment: Tailwind only emits what it sees verbatim.
- Variants shared by a compound component flow through context set on the
  outer part (Tabs `variant`, Card `size`), with a per-part override.
- Every component: `className` merged through `cn`, remaining props spread
  onto the rendered element, `forwardRef` where the element can be a Radix
  trigger child. A `forwardRef` around a third-party `forwardRef` needs an
  explicit `ForwardRefExoticComponent<...>` annotation or declaration emit
  fails with TS2742 (`anbase-repo` section 3).
- Visual values read tokens: `bg-(--button-outline-bg)`,
  `shadow-(--button-shadow)`, `gap-(--control-gap)`. New tokens go in
  `packages/ui/tokens.css` in every theme/density block that declares their
  siblings, with values that reproduce today's look.
- Layout: no `vh`/`dvh`, no fixed heights on layout containers; fill with
  flex and `min-h-0`. A caller-supplied `maxHeight` string is applied as an
  inline style, not an interpolated class.
- Accessibility: real `<button>`/`<a>` elements, the correct ARIA for the
  pattern (`aria-current` for a selected list row, `aria-pressed` for a
  toggle, `aria-expanded` + `aria-controls` for a disclosure), labels on
  icon-only controls, decorative icons `aria-hidden`, `motion-reduce:` on
  animation. Check the APG pattern for anything interactive.
- Floating content that holds a control (a copy button, a link) is never a
  Radix `HoverCard` or `Tooltip`: HoverCard sets `tabindex="-1"` on every
  tabbable node in its content and closes on trigger blur, so the control is
  mouse-only. Use a `Popover` the trigger also opens from the keyboard.
- When closing returns focus to a trigger that opens on focus, guard the
  programmatic `focus()` so it does not reopen what Escape just closed
  (WCAG 1.4.13). Test it by asserting the surface is still closed a tick
  after it disappears: `waitFor` alone passes on the brief closed gap.
- A heavy third-party dependency never enters the root entry: ship it as a
  subpath (`@anbase/components/<name>`) with the library as an optional peer
  (`peerDependencies` + `peerDependenciesMeta.<lib>.optional`), plus a
  subpath `exports` entry. See the toast/chart/input-otp/resizable precedent.
- Additive only: an existing consumer's rendering, props and accessible names
  stay the same unless the change is an explicit bug fix, and a changed
  accessible name is called out in the changeset.

## 3. Proving it

- **Tests** (`bun:test` + Testing Library, run from the repo root with
  `bun test --isolate <file>`; bare `bun test` in a package dir gives phantom
  failures): the default renders exactly as before, each new option changes
  what it should, each new ARIA attribute is asserted. Break the code once and
  watch each new assertion fail before trusting it.
- **Tailwind compile probe** for every new utility, especially arbitrary
  values and variables (`ring-(--x)`, `md:grid-cols-(--x)`,
  `group-data-[...]/name:...`). Save this outside the repo and run it with
  `node <file>` from `docs/site`, where `tailwindcss` resolves:

  ```js
  import { readFileSync } from "node:fs";
  import { createRequire } from "node:module";
  const require = createRequire(`${process.cwd()}/package.json`);
  const { compile } = require("tailwindcss");
  const loadStylesheet = async (id, base) => {
    const path = require.resolve(id === "tailwindcss" ? "tailwindcss/index.css" : id);
    return { path, base, content: readFileSync(path, "utf8") };
  };
  const tokens = readFileSync("../../packages/ui/tokens.css", "utf8");
  const { build } = await compile(`@import "tailwindcss";\n${tokens}`, {
    base: process.cwd(),
    loadStylesheet,
  });
  const css = build(["ring-(--x)"]);
  const start = css.indexOf(".ring-\\(--x\\)");
  console.log(start < 0 ? "MISSING" : css.slice(start, css.indexOf("}", start) + 1));
  ```

  Print the rule and read it. Do not compare output lengths: a utility that
  `tokens.css` already lists in `@source inline(...)` is in the base output.
- `cd packages/<pkg> && bunx tsc --noEmit`, `bunx biome check <files>`.

## 4. Shipping it

- Reviewers: run `anbase-flexibility-reviewer` (static values) and
  `anbase-quality-reviewer` (code, TypeScript, security, leakage, library
  usage) over the diff, and fix every MUST-FIX before opening the pull
  request.
- Barrel: add every new component, prop type and `as const` set to
  `packages/<pkg>/src/index.ts` (alphabetical by module path). Subpath-only
  exports stay out of the root barrel.
- Docs: update the package's skill (`anbase-components`, `anbase-ui`, ...)
  with the new API, its defaults, and any accessible-name or markup change
  consumers will notice; add a "Common mistakes" row when the change replaces
  a workaround. Regenerate the site with
  `bun --filter=site run docs:generate`; `bun run check:docs` must then exit 0.
- The full gate from the repo root: `bun run ci:gate`. After a barrel change
  run `bun --filter=@anbase/cli run shadcn-registry:generate` first
  (`anbase-repo`, "The generated shadcn registry").
- Add a changeset naming every changed package:
  `bun run changeset --patch @anbase/components -m "<summary>"`.
- Link the issue from the pull request, and say where the result differs from
  what was asked. Maintainers release; see `CONTRIBUTING.md`.

## Common mistakes

| Mistake | Why it bites | Instead |
|---|---|---|
| Hardcoding a radius, shadow or color in a variant | A second project's theme cannot change it without retyping classes | A token or a prop with the current value as default |
| Building a class from a fragment (`rounded-${step}`) | Tailwind never emits it; the element renders unstyled, silently | A `Record<Step, "whole-literal">` map |
| Verifying a utility by grepping the dist | The class string being present says nothing about emitted CSS | The compile probe, printing the rule |
| A new part without `className`/prop spread | Consumers fork the component to change one attribute | `cn(base, className)` and `...props` on the element |
| Adding a heavy library to the root entry | Every consumer installs it | Optional-peer subpath |
| Changing a default "while I'm here" | Every consumer's UI changes on a patch bump | Keep the default; add the new behaviour behind a prop |

## Don't hand-roll this

Don't improvise the procedure per component. Follow these steps, apply
`anbase-flexibility`'s checklist, and run the `anbase-flexibility-reviewer`
agent over the diff before reporting done.
