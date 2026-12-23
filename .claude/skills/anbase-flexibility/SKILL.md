---
name: anbase-flexibility
description: The configurability contract every @anbase/* change must meet, because every component, package, and CLI module is reused by many different projects. Use before designing or reviewing ANY anbase addition or change - a component, a prop, a token, a package API, a port/adapter, a CLI module or answer, a generated template - and whenever a value would otherwise be written as a literal (a port, path, size, color, radius, label, timeout, URL, bind address, default). Defines the seam types (prop, CSS token, module answer, port+adapter, config object, slot/escape hatch), the one-defaults-table rule, per-item overrides, the extensibility rules (settable limits, hooks at every decision, consumer additions and choices preserved, clearing restores the default, coded refusals), and a review checklist with grep patterns. Pair with anbase-build-component or anbase-build-feature for the procedure, and the anbase-flexibility-reviewer agent to audit a diff.
---

# anbase-flexibility

Every `@anbase/*` package, component and CLI module is consumed by projects in
different domains. A value that is right for the first consumer is wrong for
the second. **So nothing anbase ships is static: every value a consumer could
reasonably want different has a seam, and today's value is only the default.**

See the `anbase` skill for the package index and `anbase-architecture` for
package-boundary rules. This skill is the configurability layer on top of both.

## The contract

1. **Every value has a seam.** Ports, paths, route prefixes, sizes, radii,
   colors, shadows, spacing, labels and copy, timeouts, limits, bind
   addresses, feature toggles, file locations, and component parts. If you
   are about to type a literal that a consumer could want different, stop and
   pick a seam from the table below.
2. **One defaults table, nowhere else.** The literal appears exactly once, in a
   named `as const` defaults object (or a CSS token's declaration in
   `@anbase/ui/tokens.css`). Every use site reads the resolved value. A port,
   path or size that appears as a literal in two files is a defect even if
   both agree today.
3. **Defaults reproduce today's output byte for byte.** A change adds a seam;
   it never changes what an existing consumer renders, generates or receives.
   Test the default path explicitly ("defaults render exactly as before").
4. **Aggregate knob plus per-item override.** When values come in a family,
   give one knob for the common case and an override per item. Example: a
   `portBlock` answer that lays out web/api/postgres/redis/preview, plus a
   per-service port answer that wins over the block. One aggregate alone is
   static in disguise.
5. **Closed sets are `as const` arrays; caller vocabulary is open.** A variant,
   size or mode anbase defines is `export const X = [...] as const` with the
   type derived from it. A value that belongs to the consumer's domain (a
   status tone, a brand color, a route name) is a plain string or className
   the caller passes, never an anbase enum of someone else's words.
6. **Escape hatches on every component.** `className` merges through `cn`;
   `asChild`/slot components where a part renders an element the framework
   may want to own (`linkComponent` for anchors, a trigger slot for dialogs);
   `...props` spread onto the underlying element. A consumer must never need
   `[&>button:last-child]:hidden` or a copied component to change one thing.
7. **Swap, don't branch.** Anything with more than one plausible
   implementation is a port with adapters (`anbase-architecture`), selected by
   data at one edge. A `mode` flag with `if` branches inside a component or
   module is the static version of a port.
8. **No product vocabulary.** A seam is named for what it controls, never for
   the project that asked for it (`bun run check:boundary` enforces the
   clear cases).

## Extensible, not only configurable

A knob lets a consumer pick a different value. Extensibility lets a consumer
change behaviour anbase did not foresee, without ejecting. Every change needs
both:

1. **A default that cannot be changed is not a seam.** Exporting a constant
   (a retry limit, a max length, a cap) documents it but does not
   let anyone change it. Every limit, retry count, cap or size a consumer
   could want different is also an option, prop or answer, with the constant
   as its default.
2. **Hooks at every decision anbase makes for the consumer.** A fixed
   response, status code, refusal, redirect or fallback gets a callback that
   can replace it, with today's behaviour as the default handler (`onUnmatched`
   next to `onProbe` and `onNotAllowed`). A rule that classifies something
   (which error is a timeout, which origin is trusted) is a function the
   caller can pass (`WaitTimeoutMatcher`), not only a list.
3. **Consumer additions survive anbase rewrites.** Generated config merges
   field by field, keeping keys the project added. A file anbase regenerates
   says so in the skill, and anything a project must change in it is an
   answer instead.
4. **Clearing an answer restores the default.** Unsetting an answer, or
   switching to an option that no longer needs a key, removes what anbase
   wrote for it. A key that sticks after the answer is gone is a seam that
   only works one way.
5. **Consumer choices win over anbase's.** anbase never downgrades or replaces
   something the project already declares (a dependency version, a peer, a
   provider). It skips it, or offers an explicit override flag. Peer ranges
   describe what the consumer may bring, not what anbase evaluated last.
6. **Every refusal carries a stable code.** The consumer maps a code to its
   own copy, locale or recovery. Never make it match on English text.
7. **Every answer reaches every surface.** An answer that exists in
   `answerSpecs` is also in the module's typed answers interface, the defaults
   table, the manifest, validation and the skill. A missing typed field means
   callers using the typed API cannot set it.

## Seam types - pick the lightest one that fits

| Seam | Use for | Where the default lives | Example |
|---|---|---|---|
| Component prop | Structure and behaviour a call site chooses | the prop's default in the component signature, or a `DEFAULT_*` const | `SplitLayout listWidth`, `FormDialog submitDisabled` |
| CSS custom property (token) | Anything visual a whole app themes: color, radius, shadow, spacing, sizes | `packages/ui/tokens.css`, declared in every theme/density block that declares its siblings | `--button-shadow`, `--table-sticky-header-bg` |
| Inline `var(--x, fallback)` | A visual knob local to one component, no app-wide theme meaning | the fallback inside the `var()` | `bg-[var(--table-sticky-header-bg,var(--color-background))]` |
| CLI module answer | Anything a scaffold generates: ports, paths, toggles, which files | the module's defaults table next to its `answerSpecs` | `cloudflare-workers.deployScripts`, `base.portBlock` |
| Generated config in the consumer's tree | Values the project edits after scaffolding | the template the module writes once | `auth-config.ts`, a generated `SENT_LINKS` table |
| Config object argument | Package runtime behaviour | the package's `DEFAULT_*` const merged with the argument | `redisCache(...)` |
| Port + adapter | Alternative implementations | the adapter the caller picks | `createEmailPort({ provider })` |
| Slot / render prop / `asChild` | The consumer must own an element | the plain element as default | `linkComponent`, `trigger`, `illustration` |

Rules for tokens specifically:

- Declare every new token in `tokens.css` wherever its sibling tokens are
  declared (each theme and density block), with the value that reproduces
  today's look.
- Tailwind generates only class names it sees verbatim, so read a token with a
  static class (`shadow-(--button-shadow)`, `bg-(--button-outline-bg)`), never
  a class built by string interpolation. Prove each new utility emits CSS
  (see `anbase-build-component`'s compile probe) - a missing utility fails
  silently.

Rules for CLI module answers specifically:

- Every answer has an `answerSpecs` entry (kind, description with the default
  spelled out), a default in one table, validation that rejects bad input with
  a message naming the valid range, and is recorded in the manifest so
  `anbase upgrade` renders the same output later.
- A module that reads another module's answer reads it off `ctx.manifest`,
  never re-declares it.
- A value several modules need (ports, paths, the web origin) comes from one
  resolver function all of them call; no module keeps its own copy.

## What is NOT a seam

Do not add knobs nobody can use: internal implementation details (a private
helper's loop bound), values fixed by a spec (HTTP status meanings, ARIA role
names), and derived values that follow from another knob (a label width that
follows the font size token). Flexibility is about consumer-visible choices,
not a parameter per line. If unsure, ask: "would a second project plausibly
want this different?" If yes, it is a seam.

## Review checklist

Before calling anbase work done, check the diff:

- [ ] No literal port, host, path, URL, route prefix, size, radius, color,
      shadow, spacing, timeout or copy string outside a defaults table or
      `tokens.css`. Useful greps on the diff:
      `git diff origin/main -U0 | grep -E '^\+' | grep -nE '[^-](3000|8080|5432|6379|127\.0\.0\.1|localhost)|#[0-9a-fA-F]{3,8}\b|[0-9]+px|rounded-(sm|md|lg|xl)|shadow-(sm|md|lg)'`
      (then judge each hit: a hit inside the defaults table is fine).
- [ ] Every new option has a test for its default (unchanged output) and for a
      non-default value, and each assertion was seen to fail once.
- [ ] Every new component accepts `className` and spreads remaining props;
      every element a framework may own has a slot or `asChild`.
- [ ] Families have per-item overrides, not only an aggregate.
- [ ] New tokens are declared in every block of `tokens.css` that declares
      their siblings, and their utilities were compiled and read back.
- [ ] New CLI answers are in `answerSpecs`, validated, recorded in the
      manifest, and documented in the module's skill row with their default.
- [ ] Nothing names a consumer project.
- [ ] No exported limit, cap or count that is not also settable through an
      option, prop or answer.
- [ ] Every fixed response, refusal or classification has a hook or a
      pluggable function, with today's behaviour as the default.
- [ ] Re-applying keeps keys the project added. Clearing an answer removes
      what anbase wrote for it. Both are tested.
- [ ] Nothing the project already declares is downgraded or replaced without
      an explicit override.
- [ ] Every refusal has a stable code a consumer can map.
- [ ] Every new answer is in the module's typed answers interface too.

## What a static value costs

| Static value | Cost | Seam |
|---|---|---|
| Every scaffold on ports 3000/8080/5432/6379 | Two projects on one machine collide | Port block plus per-service overrides behind one resolver |
| Button with no shadow or background token | A raised-button theme means retyping classes | `--button-sheen`, `--button-shadow`, `--button-outline-bg` |
| Navigation parts rendering a plain `<a>` | Every click in Next.js is a full page load | `linkComponent` slot |
| Dialog close button always rendered | Consumers hide it with a fragile child selector | `showCloseButton` prop |
| A limit exported but not settable | A stricter app cannot change it | `autoFillRetryLimit`, `nameMaxLength` props |
| A generated key that outlives its answer | Going back to the default means editing generated config | Clearing the answer removes the key |
| A fixed response to a link checker's HEAD probe | A project has to wrap the whole handler | `onProbe`, `onNotAllowed` |

## Don't hand-roll this

Don't decide seam-by-seam from scratch on each change, and don't ship a
literal "for now" with a plan to make it configurable later. Apply this contract through
`anbase-build-component` / `anbase-build-feature`, and run the
`anbase-flexibility-reviewer` agent over the diff before reporting done.
