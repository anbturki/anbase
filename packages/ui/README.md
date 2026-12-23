# @anbase/ui

Framework-agnostic UI primitives: class-name merging, layout tokens, and a
Tailwind CSS v4 design-token CSS partial (`tokens.css`). No components, no
React dependency.

Import `tokens.css` once from a project's own global stylesheet, alongside
`@import "tailwindcss";`:

```css
@import "tailwindcss";
@import "@anbase/ui/tokens.css";
```

Then retheme the whole app from that project's own `:root`, without touching a
component:

```css
:root {
  --radius: 0;              /* sharp corners everywhere */
  --shadow-strength: 0;     /* flat - no shadows anywhere */
  --border-width: 2px;      /* heavier outlines */
  --ring-width: 4px;        /* thicker focus ring */
}
```

```html
<html data-density="compact">   <!-- "compact" | "normal" | "comfortable" -->
```

Density rescales control heights, padding, font sizes, gaps, card padding and
table row height together. It can also be scoped to a subtree by putting
`data-density` on any element. Colour roles are overridden the same way, in
`:root`/`.dark`.

Full token contract, the rules for adding a token, and the Tailwind v4 traps
involved: the `anbase-ui` skill.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.
