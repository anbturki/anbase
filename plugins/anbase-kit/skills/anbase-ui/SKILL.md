---
name: anbase-ui
description: 'Use when merging Tailwind class names conditionally in any React/Next.js/frontend project (variant props, `cn(...)` calls, conflicting Tailwind utilities that need the last one to win), laying out a full-height/flex screen, panel, scroll region, or centered empty state instead of hardcoding `100vh`/fixed pixel heights, or setting up/rebranding a Tailwind v4 design-token theme - @anbase/ui owns every global theme knob a consuming app turns: `--radius` (rounding, 0 for sharp corners), `--shadow-strength` (elevation, 0 to switch shadows off entirely), `--border-width` (every component border, 0 for borderless), `--ring-width`/`--ring-offset-width` (focus rings), and `[data-density]` ("compact"/"normal"/"comfortable" control and surface sizing), plus the `[data-prose]` typography scope and `--prose-*` tokens for rendered Markdown or editor HTML. Load it for "make the theme configurable", "disable shadows", "sharp corners", "thicker/thinner borders", "change the focus ring", "restyle outlines", "compact/dense mode", "make the UI denser or roomier", "change control heights globally", "style rendered markdown/rich text", or any hand-typed radius/color/size scale. Import it, never re-implement it with a local `clsx`+`tailwind-merge` wrapper, ad hoc `h-screen`/`vh` classes, or per-component hardcoded `h-9`/`px-4` sizing.'
---

# @anbase/ui

Framework-agnostic UI primitives: class-name merging (`cn`), layout-slot
design tokens, and a Tailwind v4 design-token CSS partial (colors, rounding,
elevation, density). No components, no React dependency - the CSS-adjacent
primitives almost every Tailwind-based frontend reimplements from scratch,
plus the token contract `@anbase/components`/`@anbase/table` build on.

Everything visually configurable about an anbase frontend is a variable in
this package's `tokens.css`. A consuming app rebrands and reshapes itself by
overriding those in its own `:root`, never by editing a component.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports

From `src/index.ts`:

- `cn(...inputs: ClassValue[]): string` - `clsx` + `tailwind-merge`, so conditional classes collapse and the later conflicting Tailwind utility wins.
- `LAYOUT_SLOTS` (`as const` array) and `LayoutSlot` (its derived type) - the closed set of layout slots: `"fill" | "scrollFill" | "column" | "scrollRegion" | "centered"`.
- `LAYOUT_CLASSES: Record<LayoutSlot, string>` - the slot-to-class-string map.
- `layout(slot: LayoutSlot): string` - looks up `LAYOUT_CLASSES[slot]`.

The actual class strings (`src/layout.ts`):

```ts
export const LAYOUT_CLASSES: Record<LayoutSlot, string> = {
  fill: "h-full min-h-0",
  scrollFill: "h-full min-h-0 overflow-auto",
  column: "flex min-h-0 flex-col",
  scrollRegion: "flex-1 min-h-0 overflow-auto",
  centered: "flex flex-1 min-h-0 items-center justify-center",
};
```

None of them reference `vh` - heights flow from the root (`html, body { height: 100% }`) rather than the viewport, so a layout also works in an embedded view and behind a mobile browser's collapsing URL bar.

`scrollFill` is `fill` that also scrolls its own overflow - the root of a
view that is itself the scroll container (a tab panel, a detail pane),
instead of writing `cn(layout("fill"), "overflow-auto")` at each call site.
Inside a flex column, where the element should take the leftover space
rather than 100% of the parent, use `scrollRegion` instead.

**Only `fill` (and `scrollFill`) asserts a height, and `column` deliberately does not.** Compose
them when a column needs to be full height:

```ts
cn(layout("fill"), layout("column"))
```

`column` used to include `h-full`, which duplicated `fill`'s only job and could
not be opted out of. It caused a real bug: `h-full` resolves against the
containing block and ignores the element's own margins, while flex
`align-items: stretch` subtracts them, so a margined column overflowed its
parent by exactly the margin - measured as an 828px container holding an
836px child, an 8px page scroll that reads as a rounding artifact rather than a
layout error. In a flex parent, `stretch` was doing the work anyway.

## Design tokens (`tokens.css` + `src/tokens.ts`)

Import once from a project's own global stylesheet, alongside Tailwind
itself:

```css
@import "tailwindcss";
@import "@anbase/ui/tokens.css";
```

**If the project also uses `@anbase/components`, `@anbase/forms`,
`@anbase/table` and/or `@anbase/block-editor`, also add a `@source` line per package.** Tailwind v4 excludes `node_modules`
from automatic class-name scanning by default
(tailwindcss.com/docs/detecting-classes-in-source-files, "Which files are
scanned") - without this, the build compiles cleanly, every token above
still resolves, and every component renders **completely unstyled with no
error**, since Tailwind never sees the component package's class strings to
generate utilities for them (checked in a real build: before adding `@source`, `bg-primary`/`text-primary-foreground`/`h-9`
had zero occurrences in the compiled CSS; after, they did):

```css
@import "tailwindcss";
@import "@anbase/ui/tokens.css";

@source "../../node_modules/@anbase/components/dist";
@source "../../node_modules/@anbase/forms/dist";
@source "../../node_modules/@anbase/table/dist";
@source "../../node_modules/@anbase/block-editor/dist";
```

The path is relative to the stylesheet (adjust `../..` to match where it
sits) and must be a real relative path, never a bare package name -
Tailwind's own docs are explicit about that.

`tokens.css` defines OKLCH color roles (`--primary`, `--destructive`,
`--muted`, `--border`, `--input`, `--ring`, `--overlay`, `--chart-1..5`, `--sidebar*`, etc.)
in `:root`/`.dark`, wired into Tailwind v4's `@theme inline` block so the
matching `bg-*`/`text-*` utilities exist - plus the theme knobs below.

### `--primary` is a fill; `--primary-text` is the text colour

The default palette's `--primary` is a saturated brand green. It carries
`--primary-foreground` as dark text at 9.34:1, but the green itself is only
2.12:1 against `--background`, so it is **not** a legal text colour on the
page. No single lightness satisfies both: readable-as-text caps L at 0.55,
carrying-dark-text needs L from 0.58 up.

So green *text* and green *icons* - the `link` button variant, link hover in
`FieldDescription`, the display-atom icons - read from `--primary-text`
(`text-primary-text`), the same hue at 5.17:1. Fills, sidebar accents and
charts keep `--primary`. Reach for `text-primary` on a page background and
you have written text that fails WCAG 2.2 SC 1.4.3; use `text-primary-text`.

In the dark palette the two are the same value, because the brand green is
already 9.34:1 there.

### `--overlay` is the scrim behind a floating surface, not the page canvas

Ships equal to `--background` in both palettes, same as `--popover` does -
purely so a theme that gives `--background` a colour that would make a poor
dim (near-white, or pure black) can override the scrim independently without
moving the page itself. `Dialog`/`AlertDialog`/`Sheet` in `@anbase/components`
paint their overlay `bg-overlay/80`, not `bg-background/80`.

## The theme knobs

All of them are set in the consuming project's own `:root`, never inside this
package. They do not interact - rounding, elevation, borders, focus rings and
density are orthogonal axes.

### Rounding - `--radius`

One base, scaled by `calc()` into `--radius-sm..4xl` inside `@theme inline`,
so every `rounded-*` utility derives from it:

```css
:root { --radius: 0; }       /* sharp corners everywhere */
:root { --radius: 1rem; }    /* softer than the 0.25rem default */
```

To change a single step rather than the whole scale, use your own `@theme`
block (`@theme { --radius-sm: 2px; }`) - the per-step variables live inside
`@theme inline`, so a `:root` override of `--radius-sm` would not take.

### Elevation - `--shadow-strength`

Every `--shadow-*` alpha routes through `var(--shadow-strength)`, so one
variable turns the entire shadow scale up, down, or off:

```css
:root { --shadow-strength: 0; }    /* the default - flat, no shadows */
:root { --shadow-strength: 1; }    /* the designed elevation scale */
:root { --shadow-strength: 1.8; }  /* deeper */
```

**The default is 0.** Controls and floating surfaces ship flat - no resting
shadow on a field, card, popover, dropdown or dialog. An app that wants
elevation opts in with `--shadow-strength: 1`.

Every step including `xs` is defined in the package's own `@theme inline`
block rather than left to Tailwind's built-in. A step Tailwind supplies
carries a fixed alpha that `--shadow-strength` cannot reach, which would
leave one control shadowed after the knob says flat.

### Borders - `--border-width`

Every component border - field outlines, card and popover edges, table row
rules, sheet edges, the sidebar divider - reads one variable:

```css
:root { --border-width: 0; }      /* borderless */
:root { --border-width: 2px; }    /* heavier outlines */
```

**The default is `0.5px`, a hairline, and that is deliberate.** On a 2x display
it renders as a true half-pixel line; on a 1x display the browser rounds it
back up, so it degrades to the older heavier look rather than disappearing.
A consumer wanting the heavier line sets the one
variable.

`Separator`'s thickness follows it too, so a rule and a border never disagree.

### Sidebar widths - `--sidebar-width` / `--sidebar-width-icon`

`Sidebar` reads both, defaulting to `16rem` and `3rem`. They are custom
properties rather than props because a consumer narrowing the rail would
otherwise have to read collapse state on the client to pick a width - a custom
property resolves during SSR, a prop does not.

```css
:root { --sidebar-width: 14rem; --sidebar-width-icon: 3.5rem; }
```

### Sidebar inset panel and labelled rail - `--sidebar-inset-*` / `--sidebar-rail-*`

Read by `@anbase/components`' `SidebarInset` under `variant="inset"` (desktop
only) and by `SidebarMenuButton` on the icon rail. The two gaps are
density-scaled (declared in every `[data-density]` block, normal values on
`:root`); the rest live in `:root` only, and only the colours
(`--sidebar-inset-ring-color`, `--sidebar-inset-border-color`,
`--app-shell-inset-border-color`) are redeclared in `.dark`.

| Token | Default | Controls |
|---|---|---|
| `--sidebar-inset-gap` | `0.5rem` normal, `0.375rem` compact, `0.75rem` comfortable | margin around the raised main panel (none on the sidebar's side) |
| `--sidebar-inset-radius` | `calc(var(--radius) * 1.4)` | panel corners (the `rounded-xl` step; `--radius-xl` itself is inlined by `@theme` and has no runtime value) |
| `--sidebar-inset-shadow` | `shadow-sm`'s value, alpha through `--shadow-strength` | panel shadow, flat until `--shadow-strength` is raised. Never `none`: like `--button-shadow` it shares one `box-shadow` list with the ring |
| `--sidebar-inset-ring-width` | `var(--border-width)` | panel edge, a ring so it takes no layout space |
| `--sidebar-inset-ring-color` | `var(--sidebar-border)` | its colour |
| `--sidebar-inset-start-gap` | `0px` | panel margin on the sidebar's side |
| `--sidebar-inset-border-width` | `0px` | panel edge drawn as a border (takes space) |
| `--sidebar-inset-border-color` | `var(--sidebar-border)` | its colour |
| `--sidebar-inset-divider-width` | `0px` | the sidebar's right divider beside the raised panel |
| `--app-shell-inset-*` (`gap`, `start-gap`, `radius`, `shadow`, `ring-width`, `border-width`, `border-color`, `divider-width`) | the shell's original panel: `calc(var(--spacing) * 2)` gaps, `calc(var(--radius) * 1.4)`, `0 0 #0000`, `0px` ring, `var(--border-width)` border in `var(--border)`, `var(--border-width)` divider | what `AppShell variant="inset"` feeds into the matching `--sidebar-inset-*` token inside the shell |
| `--sidebar-rail-label-size` | `0.625rem` | label font size on a labelled rail |
| `--sidebar-rail-label-leading` | `1.25` | label line height there |
| `--sidebar-rail-label-gap` | `0.25rem` normal, `0.125rem` compact, `0.375rem` comfortable | icon-to-label gap there |
| `--sidebar-rail-icon-tile` | `2rem` | width and height of the box holding `SidebarMenuButton`'s `icon` slot on any icon rail |

A labelled rail needs a wider `--sidebar-width-icon` than the `3rem` default.

### Control icons - `--control-icon-{sm,md,lg}`

The icon inside a sized control scales with it. Without this the control
shrinks and its icon does not, so asking for a smaller control makes the
proportion *worse* - a bare lucide icon stays 24px inside a 28px button.

Density-scaled like the rest of the control tokens. An icon that already
carries its own `size-` class is left alone, so passing one explicitly still
wins.

### Focus rings - `--ring-width` / `--ring-offset-width`

```css
:root { --ring-width: 0; --ring-offset-width: 0; }   /* the default */
:root { --ring-width: 2px; --ring-offset-width: 2px; }
```

**Both default to 0.** Focus is signalled by recolouring the control's
existing border to `--ring` instead of drawing a ring around it, which keeps
the indicator at the 1px the control already reserves so nothing reflows on
focus. `FOCUS_BORDER_CLASSES` carries that class per focus trigger, and every
focusable control pairs it with its `RING_WIDTH_CLASSES` entry - a control
carrying only a ring would have no visible focus state once the ring is
zeroed. Set `--ring-width` back to `2px` for rings.

Because the indicator is `--ring` either way, the contrast guarantee is
unchanged: `--ring` is held to WCAG 2.2 SC 1.4.11's 3:1 minimum against
`--background`, and a test in this package asserts it.

The ring *colour* is the separate `--ring` colour role. Width and colour are
deliberately independent: an app usually recolours the ring to match its brand
while leaving the thickness alone.

#### Use the `focusVisible` trigger, not `focus`

Both exist because a few controls genuinely want `:focus`, but `focusVisible`
is the default you should have to argue your way out of. `:focus` matches
**programmatic** focus, and returning focus is normal, correct behaviour:
Radix hands focus back to the trigger when a `Select`, `Dialog` or `Sheet`
closes, which screen-reader users depend on. Styled with `focus:`, a mouse user
who merely opened and closed a menu is left staring at a focus ring they never
asked for. `:focus-visible` is the selector the browser reserves for the cases
where an indicator is actually wanted, so it fires on tab and not on click.

`Select`, `Badge`, `Dialog` and `Sheet` each shipped with `focus:` and were
corrected. Pick the trigger deliberately, and keep it consistent across
`RING_WIDTH_CLASSES`, `FOCUS_BORDER_CLASSES` and any `outline` class on the
same control - mixing them gives a control two different focus behaviours.

### Field fill - `--input-bg`

```css
:root { --input-bg: var(--background); }  /* the default - border defines the field */
:root { --input-bg: var(--muted); }       /* filled inputs */
```

Declared in both the light and `.dark` palettes rather than inherited: a
custom property holding a `var()` reference is substituted at computed-value
time, so a `.dark` on a wrapper element would otherwise inherit the light
`--background` that `:root` already resolved.

### Button surface - `--button-*`

| Token | Default | Controls |
|---|---|---|
| `--button-sheen` | `none` | `background-image` on `Button` solid/outline/secondary/destructive (never ghost/link) - e.g. a top-light gradient |
| `--button-shadow` | `0 0 #0000` | `box-shadow` on the same four variants; takes a list, so a drop shadow and an inset edge compose |
| `--button-outline-bg` | `var(--background)` | `outline` variant fill |
| `--button-outline-border` | `var(--input)` | `outline` variant border colour |

```css
:root {
  --button-sheen: linear-gradient(to bottom, rgb(255 255 255 / 0.12), transparent);
  --button-shadow: 0 1px 2px rgb(0 0 0 / 0.2), inset 0 1px 0 rgb(255 255 255 / 0.15);
}
```

Never set `--button-shadow` to `none`: Tailwind composes it into one
`box-shadow` list with the focus ring, and `none` inside a list invalidates
the whole declaration, ring included. The transparent zero shadow renders
the same. `--button-outline-*` is redeclared in `.dark` like `--input-bg`.

### Tabs - `--tabs-*`

Read by `Tabs`' `pill` look (and its deprecated `default` alias) and `SectionTabs`' `pill` variant (shared
classes, so in-page and route tabs stay one look).

| Token | Default | Controls |
|---|---|---|
| `--tabs-list-bg` | `var(--muted)` | pill track fill |
| `--tabs-active-bg` | `var(--background)` | active trigger fill |
| `--tabs-list-height` | `2.25rem` | track height |
| `--tabs-list-padding` | `0.25rem` | track padding |
| `--tabs-trigger-padding-x` | `0.75rem` | trigger horizontal padding |
| `--tabs-trigger-padding-y` | `0.25rem` | trigger vertical padding |
| `--tabs-active-shadow` | `shadow-sm`'s value, spelled out, alpha through `--shadow-strength` | active trigger shadow |
| `--tabs-gap` | not declared; falls back to `var(--control-gap)` | icon-to-label gap (also on `line` tabs) |
| `--tabs-icon-size` | not declared; falls back to `var(--control-icon-sm)` | a bare `svg` without its own `size-*` class |

None of these is in the density blocks: `SectionTabs` renders in a compact
subtree, where a density redeclaration would shadow a `:root` override and
split route tabs from in-page tabs. `--tabs-gap`/`--tabs-icon-size` are read
with fallbacks instead, so they follow density until you set them, and a
`:root` value then reaches the compact subtree too. `--tabs-active-shadow`
repeats `--shadow-sm` because `@theme inline`'s `--shadow-sm` is inlined into
utilities and never exists as a runtime variable. `--tabs-list-bg`/
`--tabs-active-bg` are redeclared in `.dark`.

### SectionTabs line bar - `--section-tabs-*`

| Token | Default | Controls |
|---|---|---|
| `--section-tabs-line-height` | `2.5rem` | bar height |
| `--section-tabs-line-bg` | `var(--sidebar)` | bar fill |
| `--section-tabs-line-padding-x` | `0.75rem` | bar horizontal padding |
| `--section-tabs-line-padding-x-md` | `1rem` | the same from the `md` breakpoint |
| `--section-tabs-indicator-color` | `var(--primary)` | active underline colour |
| `--section-tabs-indicator-height` | `0.125rem` | underline thickness |
| `--section-tabs-indicator-inset` | `0.75rem` | underline inset from each tab side |
| `--section-tabs-indicator-radius` | `calc(infinity * 1px)` | underline corner radius (fully round) |
| `--section-tabs-item-padding-x` | `0.75rem` | each `line` tab's horizontal padding |

`--section-tabs-line-bg`/`--section-tabs-indicator-color` are redeclared in
`.dark`. The `pill` variant reads `--tabs-*` instead.

### Dialog and Sheet padding - `--dialog-*` / `--sheet-*`

| Token | Default | Controls |
|---|---|---|
| `--dialog-padding` | `1.5rem` | `DialogContent`/`AlertDialogContent` inner padding; `DialogBody` and `FormDialog`'s body bleed through it |
| `--sheet-padding` | `1.5rem` | `SheetContent` inner padding; `SheetBody` bleeds through it |
| `--dialog-close-offset` | `1rem` | `DialogContent` close button inset from the top-right corner |
| `--sheet-close-offset` | `1rem` | `SheetContent` close button inset |
| `--sheet-section-padding` | `1rem` | `SheetHeader`/`SheetFooter` padding |
| `--dialog-close-top` / `--dialog-close-right` | not declared; falls back to `--dialog-close-offset` | one side of the dialog close inset |
| `--sheet-close-top` / `--sheet-close-right` | not declared; falls back to `--sheet-close-offset` | one side of the sheet close inset |
| `--sheet-header-padding` / `--sheet-footer-padding` | not declared; falls back to `--sheet-section-padding` | one part's padding |

The bleed (`-mx`/`px`) lets a scrolling body reach the edges. All of these
live only in `:root`: none is redeclared in `.dark` or a density block.

### Fallback-only spacing tokens

None of these is declared in `tokens.css`. Each is read through a `var()`
fallback equal to the spacing step it replaced, so it tracks `--spacing`
until a consumer sets it.

| Token | Fallback | Controls |
|---|---|---|
| `--tabs-line-gap` | `calc(var(--spacing)*2)` | `Tabs` `line` list gap |
| `--tabs-line-padding-x` | `calc(var(--spacing)*3)` | `line` trigger horizontal padding |
| `--tabs-line-padding-y` | `calc(var(--spacing)*2)` | `line` trigger vertical padding |
| `--sheet-header-gap` | `calc(var(--spacing)*1.5)` | `SheetHeader` gap |
| `--sheet-footer-gap` | `calc(var(--spacing)*2)` | `SheetFooter` gap |
| `--dialog-close-icon-size` | `calc(var(--spacing)*4)` | `DialogContent` close icon size |
| `--sheet-close-icon-size` | `calc(var(--spacing)*4)` | `SheetContent` close icon size |
| `--form-dialog-max-height` | `90vh` | `FormDialog` max height |

### Table sticky header - `--table-sticky-header-*`

Not declared in `tokens.css`: `@anbase/table`'s `DataTable stickyHeader`
reads them through `var()` fallbacks, so set them only to override.

| Token | Fallback | Controls |
|---|---|---|
| `--table-sticky-header-bg` | `var(--color-background)` | sticky header fill |
| `--table-sticky-header-separator-width` | `var(--border-width)` | the inset-shadow separator under the header |
| `--table-sticky-header-separator-color` | `var(--color-border)` | its colour |

### Disabled state - `--disabled-opacity`

How far a disabled control dims. Hardcoded `opacity-50` in eight components
before this existed, so an app could not raise disabled contrast in one place:

```css
:root { --disabled-opacity: 0.7; }   /* dim less; easier to read */
```

Note `opacity-50` compiles to `opacity: 50%` and the token to
`opacity: var(--disabled-opacity)` at `0.5` - the same computed value.

### Density - `[data-density]`

Control and surface sizing is a closed set of three levels, selected by a
data attribute rather than a class:

```html
<html data-density="compact">    <!-- the whole app -->
<aside data-density="compact">   <!-- or just one subtree -->
```

`"compact" | "normal" | "comfortable"` (`DENSITY_LEVELS`), defaulting to
`normal`, which is what `:root` ships. Each level redefines the same token
set - control height, font and gap; button vs field padding; textarea
min-height; checkbox and switch geometry; badge padding; card padding; table
row height - so `<Button size="md">` is 2rem tall at compact, 2.25rem at
normal and 2.75rem at comfortable, without any component knowing density
exists.

`size` and density are independent: `size` picks *which step* of the scale a
control uses, density decides *how big that step is*.

Density tokens are deliberately plain custom properties on `:root`, **not**
`@theme` entries. Components consume them as `h-(--control-height-md)`,
which compiles to a bare `var()` lookup resolved at the point of use - that
is what lets a nested `[data-density]` override an ancestor's. An `@theme`
entry could not be rescoped per subtree.

## Rendered text - `[data-prose]` / `--prose-*`

Any element with a `data-prose` attribute styles the plain HTML elements
under it: headings, paragraphs, lists and task lists, links, inline code,
`pre`, block quotes, rules, tables and images. `@anbase/components`'
`Markdown` sets it on its root, and text it shows as plain paragraphs because
it crossed `limits` stays under the same root, in one `[data-prose-block]`
wrapper, so paragraph spacing and the `--prose-*` tokens still apply (each
`<p>` adds `whitespace-pre-wrap`).
Anything else that renders its own HTML can set it too and read the same
way:

```html
<div data-prose>...html you rendered...</div>
```

For a ProseMirror/Tiptap editor, put it on the editable element itself, so
chat replies and the text that produced them read alike:

```ts
useEditor({ editorProps: { attributes: { "data-prose": "" } }, ... });
```

`@anbase/block-editor`'s `BlockEditor` already does this; its own knobs (padding,
caret, placeholder, suggestion menu, mention chips) are the `--block-editor-*`
tokens, listed in the `anbase-block-editor` skill. Like the table tokens they are
not declared here: each falls back to a theme token where it is used. Two
differences from rendered Markdown come from the editor itself, not the
scope: it keeps runs of spaces (`white-space: break-spaces`) and wraps long
code lines instead of scrolling them (`pre` gets `pre-wrap` while editing).

- **Layer.** The rules sit in `@layer components`: above Tailwind's preflight
  (so `h1` and `ul` get their size and markers back), below utilities (so a
  `className` on one element still wins). This relies on the documented
  import order, `@import "tailwindcss"` before `tokens.css`. One rule sits
  outside the layer on purpose: the editor's gapcursor colour, because the
  editor injects its own unlayered black gapcursor rule.
- **Layout.** The scope is not a flex container (a contenteditable flex
  container misplaces the caret). Blocks are spaced with
  `margin-block-start` on every block after the first, direct children of the
  scope or of a `[data-prose-block]` wrapper (a `display: contents` element a
  renderer may put around each block). Paragraphs inside list items and
  quotes (`li > p`, `blockquote > p`, the editor's shape) space the same as
  bare text. The scope never grows past its parent's width, long words break,
  and `pre` scrolls sideways inside itself.
- **Task lists** from GFM (`ul.contains-task-list`) and from the editor
  (`ul[data-type="taskList"]`) both drop their bullets and indent. An editor
  task item (Tiptap's `li[data-checked] > label > input` + `div`) is laid out
  as a row: the checkbox is centred on the first line of text,
  `--prose-task-gap` apart, and the blocks inside the item's `div` are spaced
  like any list item's. A GFM task item keeps its inline shape (the checkbox
  sits in the text, followed by a space); only the checkbox size and accent
  tokens reach it.
- **Code blocks share one set of knobs.** Every `--prose-pre-*` token styles
  the editor's `pre` and `Markdown`'s `CodeBlock` alike (`Markdown` passes
  them to `CodeBlock` as token-reading classes), and each falls back to
  `CodeBlock`'s own look. One difference stays: the editor wraps long code
  lines, because Tiptap injects an unlayered `.ProseMirror pre { white-space:
  pre-wrap }` that no layered rule can beat, so `--prose-pre-white-space`
  only reaches rendered Markdown. There, an explicit `codeBlockProps.wrap`
  wins over the token.
- **Selected nodes.** A node the editor selects as a whole (a rule, an
  image, a mention chip: ProseMirror's `.ProseMirror-selectednode`) gets an
  outline, `--prose-selection-outline`. Tiptap does not load ProseMirror's
  own stylesheet, so without it a selected rule shows nothing.
- **Opting out.** A subtree that styles itself (an embedded component, a code
  block with its own surface) sets `data-prose-ignore`; no element rule
  reaches it or its children. It is still spaced as a block.
- **RTL.** Every rule uses logical properties (`padding-inline-start`,
  `border-inline-start`, `text-align: start`), so lists and quotes flip with
  `dir`. Code does not flip: `pre` and inline `code` are left to right and
  bidi-isolated (`unicode-bidi: isolate`), so in an RTL page a code block
  starts at the left edge, scrolls from its start, and `foo();` keeps its
  punctuation in order. `Markdown`'s code block carries the same through
  `MARKDOWN_CODE_BLOCK_PROSE_CLASSES`. `--prose-code-direction` /
  `--prose-pre-direction` change it.
- **Sizes are `em`**: set the font size on the container (a chat bubble's
  `text-sm`), not on the tokens. The one `rem` is `--prose-pre-font-size`,
  which matches `CodeBlock`'s fixed `text-xs`.

Declared in `:root`, plain values:

| Token | Default | Controls |
|---|---|---|
| `--prose-font-size` | `1em` | font size of the scope |
| `--prose-line-height` | `1.6` | line height |
| `--prose-block-gap` | `0.75em` | space before every block but the first, and between blocks in a quote or list item. A `pre` resolves it against the font size of its parent, not its own smaller code font, so the gap above a code block is the same in the editor and in `Markdown` (10.5px at a 14px scope, not 9px) |
| `--prose-heading-gap` | `0em` | extra space before every heading, on top of the block gap (`--prose-h1-gap` ... `--prose-h6-gap` override one level) |
| `--prose-heading-font-weight` | `600` | headings and table header cells |
| `--prose-heading-line-height` | `1.3` | headings |
| `--prose-h1-size` ... `--prose-h6-size` | `1.5em` / `1.3em` / `1.15em` / `1em` / `0.95em` / `0.9em` | each heading level |
| `--prose-list-indent` | `1.5em` | list `padding-inline-start` |
| `--prose-list-item-gap` | `0.25em` | space between list items and before a nested list |
| `--prose-ul-marker` / `--prose-ol-marker` | `disc` / `decimal` | `list-style-type` of each list kind |
| `--prose-link-decoration` | `underline` | link `text-decoration-line` |
| `--prose-link-underline-offset` | `0.2em` | link underline offset |
| `--prose-code-font-family` | `var(--font-mono, <Tailwind's mono stack>)` | inline code and `pre` |
| `--prose-code-font-size` | `0.875em` | inline code |
| `--prose-code-padding-x` / `--prose-code-padding-y` | `0.25em` / `0.125em` | inline code padding |
| `--prose-pre-font-size` | `0.75rem` | `pre` and `Markdown` code block text size |
| `--prose-pre-padding` | `1em` | `pre` and `Markdown` code block padding (`1em` of `0.75rem` = `CodeBlock`'s `p-3`) |
| `--prose-quote-border-width` | `0.125em` | quote bar width |
| `--prose-quote-indent` | `1em` | quote `padding-inline-start` |

Not declared; read with a fallback where they are used, so they follow the
theme (including `.dark`) of the element they style, and set them on any
container to restyle only that surface:

| Token | Falls back to | Controls |
|---|---|---|
| `--prose-font-family` | inherited font | body text |
| `--prose-heading-font-family` / `--prose-heading-color` | inherited | every heading |
| `--prose-h1-font-weight` ... `--prose-h6-*` (`-gap`, `-font-weight`, `-line-height`, `-font-family`, `-color`) | the matching `--prose-heading-*` | one heading level |
| `--prose-marker-color` | `var(--muted-foreground)` | bullet and number colour |
| `--prose-link-color` | `var(--primary-text)` | link colour (the readable green, not `--primary`) |
| `--prose-code-bg` | `var(--muted)` | inline code fill |
| `--prose-code-color` | `currentColor` | inline code text |
| `--prose-code-radius` | `calc(var(--radius) * 0.6)` (the `rounded-sm` step; `--radius-sm` is inlined by Tailwind and never exists at runtime) | inline code corners |
| `--prose-pre-bg` | `color-mix(in oklab, var(--muted) 30%, transparent)` | code block fill, `CodeBlock`'s |
| `--prose-pre-color` | `currentColor` | code block text |
| `--prose-pre-radius` | `var(--radius)` (`rounded-lg`) | code block corners |
| `--prose-pre-border-width` / `--prose-pre-border-color` | `var(--border-width)` / `var(--border)` | border of a `pre` under `[data-prose]` and of the `CodeBlock`s `Markdown` renders; a standalone `CodeBlock` reads `--border-width` directly. Earlier releases fell back to a fixed `1px` |
| `--prose-pre-line-height` | `calc(1 / 0.75)` (16px at the default 12px, `text-xs`'s) | code block line height |
| `--prose-pre-white-space` | `pre` (scroll sideways) | `pre-wrap` wraps long lines. Rendered Markdown only; the editor always wraps |
| `--prose-code-direction` | `ltr` | `direction` of inline code and (through the next row) code blocks; both are bidi-isolated whatever the value |
| `--prose-pre-direction` | `var(--prose-code-direction, ltr)` | `direction` of code blocks only (`pre` and `Markdown`'s code block), e.g. `rtl` for a block of Arabic plain text |
| `--prose-task-gap` | `0.5em` | editor task item: checkbox to text |
| `--prose-task-checkbox-size` | `auto` (the browser's size) | task checkbox width and height, editor and GFM |
| `--prose-task-accent` | `auto` (the browser's colour) | task checkbox `accent-color`, editor and GFM |
| `--prose-quote-border-color` / `--prose-quote-color` | `var(--border)` / `var(--muted-foreground)` | quote bar and text |
| `--prose-hr-width` / `--prose-hr-color` | `var(--border-width)` / `var(--border)` | rule thickness and colour |
| `--prose-table-border-width` / `--prose-table-border-color` | `var(--border-width)` / `var(--border)` | cell borders |
| `--prose-table-header-bg` | `var(--muted)` | header cell fill |
| `--prose-table-header-font-weight` | `var(--prose-heading-font-weight)` | header cell weight |
| `--prose-table-cell-padding` | `var(--table-cell-padding)` | cell padding, so it follows `[data-density]` |
| `--prose-image-radius` | `var(--radius)` | image corners |
| `--prose-gapcursor-color` | `var(--foreground)` | the editor's gap cursor |
| `--prose-selection-outline` | `var(--focus-outline-width) solid var(--ring)` | outline of a node the editor selects whole; `none` removes it |

There is no "space after a heading" knob: blocks are spaced by the next
block's `margin-block-start`, and a streamed Markdown heading and the block
after it sit in separate wrappers, so the gap before a heading
(`--prose-heading-gap`, `--prose-hN-gap`) is the one to use.

```css
.assistant-bubble { --prose-block-gap: 0.5em; --prose-link-color: var(--info); }
.docs-article { --prose-heading-gap: 0.75em; --prose-h1-gap: 1.5em; --prose-h1-color: var(--primary-text); }
.notes { --prose-task-accent: var(--primary); --prose-pre-bg: var(--card); --prose-pre-white-space: pre-wrap; }
```

## Why elevation is one knob, not per-role

Splitting `--shadow-sm/-md/-lg` into `--shadow-surface`/`-popover`/`-overlay`
roles looks like an obvious improvement and was deliberately rejected. It
requires aliasing the theme entry to a `:root` variable
(`--shadow-sm: var(--shadow-surface)`), and that **silently removes Tailwind's
own colour injection point**. Measured against 4.3.3:

```css
/* today: literal inside @theme inline */
.shadow-sm { --tw-shadow: 0 1px 3px 0 var(--tw-shadow-color, oklch(...)); }
/* aliased: the fallback slot is gone */
.shadow-sm { --tw-shadow: var(--shadow-surface); }
```

`shadow-red-500` still emits `--tw-shadow-color`, but nothing reads it any
more, so every `shadow-<color>` utility becomes a silent no-op for consumers.
That is a real capability lost for granularity a consumer can already get by
overriding one step in their own `@theme` block. Don't make this change without
solving the colour slot first.

## Three rules for adding a token

### Safelist it with `@source inline()`

`tokens.css` ends with a block of `@source inline(...)` declarations covering
every utility this package's class maps emit. That is not belt-and-braces, it
is load-bearing: those literals live in `@anbase/ui/dist`, and a consumer's own
`@source` lines point at `@anbase/components/dist`, `/forms/dist`,
`/table/dist` and `/block-editor/dist` - not at `ui`. Without the safelist a control resolves its
colours correctly and still renders **with no height, no padding, no font size
and no radius**, silently.

Measured directly, compiling the real `dist` against a consumer stylesheet with
no `ui` `@source` line: `h-(--control-height-md)`, `px-(--button-padding-x-md)`,
`text-[length:var(--control-font-md)]`, `rounded-xl` and `rounded-2xl` were all
absent from the output before the safelist, and all present after.

Declaring them here keeps `tokens.css` self-sufficient rather than dependent on
every consumer remembering one more `@source` line.
`packages/ui/tests/ui.test.ts` fails if a class map entry has no safelist entry.

### Spell every class string out - never assemble one

Tailwind's scanner extracts whole candidates from file *text*. A class built
at runtime (`` `rounded-${step}` ``) never appears literally in `dist`, so
it is never generated and the utility silently does nothing - no error, no
warning, the page renders fine.

For example, a `radiusClassName` returning `` `rounded-${step}` `` leaves
`rounded="sm"`, `"xl"`, `"2xl"` and `"3xl"` with no border radius at all, while
`"md"` and `"lg"` seem to work, only because other components happen to
contain those two literals.

Every entry of every `*_CLASSES` map is therefore written out in full, and
`packages/ui/tests/ui.test.ts` asserts each one appears verbatim in the
source. Keep it that way.

The same trap bites one step further out: interpolating a *complete* class into
a bigger string is fine (`` `flex ${BORDER_WIDTH_CLASSES.all} border-border` ``),
but prefixing one is not (`` `[&_tr]:${BORDER_WIDTH_CLASSES.bottom}` `` produces
a class that exists nowhere as text). `packages/components/tests/variants.test.ts`
greps every frontend source file for `:${` and fails on it.

### Use the right shorthand for the property

Verified against tailwindcss 4.3.3 by compiling each form:

| Want | Use | Trap |
|---|---|---|
| font size | `text-[length:var(--x)]` | `text-(--x)` silently compiles to `color`; `text-(length:--x)` compiles to **nothing** |
| border width | `border-(length:--x)` | `border-(--x)` silently compiles to border *color* |
| ring width | `ring-(length:--x)` | - |
| ring offset | `ring-offset-(length:--x)` | - |
| outline width | `outline-(length:--x)` | - |
| everything else | plain `h-(--x)`, `px-(--x)`, `size-(--x)`, `gap-(--x)`, `min-h-(--x)`, `translate-x-(--x)` | - |

The pattern: any property whose bare shorthand could mean a *colour* needs the
explicit `length:` hint. Font size is the one that needs brackets on top.

### Two Tailwind v4 renames that silently cost accessibility

Both compile clean either way, so nothing warns you.

**`outline-hidden`, not `outline-none`.** v4 redefined these. `outline-none` is
now plain `outline-style: none`; the a11y-safe one that v3 called `outline-none`
is now `outline-hidden`, which additionally emits:

```css
@media (forced-colors: active) { outline: 2px solid transparent; outline-offset: 2px; }
```

That transparent outline is what Windows High Contrast turns into a visible
focus indicator. It matters here because anbase's focus ring is a `box-shadow`,
and forced-colors mode drops box-shadows - so a control using `outline-none`
has **no focus indicator at all** for those users. Every component in
`@anbase/components` uses `outline-hidden`.

**A ring offset must carry its own colour.** Tailwind's
`--tw-ring-offset-color` has `initial-value: #fff` - a hardcoded white, not a
theme colour. So `ring-offset-2` alone paints a 2px white halo between the
control and its ring, which looks right on a white page and wrong on every dark
one. `RING_OFFSET_CLASS` therefore ships width *and*
`focus-visible:ring-offset-background` together, so the offset always matches
the surface behind it.

## TS mirrors

`src/tokens.ts`, since Tailwind has no official CSS-to-TS generation:

- `COLOR_ROLES` - the closed set of color-role names `tokens.css` defines.
- `RADIUS_SCALE` = `["sm", "md", "lg", "xl", "2xl", "3xl", "4xl"]`,
  `RadiusScaleStep`.
- `RADIUS_MULTIPLIERS` - mirrors the `calc()` multipliers in `tokens.css`.
- `RADIUS_CLASSES` - the literal `rounded-*` string per step.
  `radiusClassName(step)` is a lookup into it. `@anbase/components`' shared
  `roundedVariantMap()` builds every component's `rounded` cva axis from
  this, never a hand-typed class string.
- `SHADOW_SCALE` = `["xs", "sm", "md", "lg", "xl"]`, `ShadowScaleStep`.
- `DENSITY_LEVELS` = `["compact", "normal", "comfortable"]`, `DensityLevel`,
  and `DENSITY_ATTRIBUTE` = `"data-density"`.
- `CONTROL_SIZES` = `["sm", "md", "lg"]`, `ControlSize` - the shared control
  size scale. `@anbase/components`' `COMPONENT_SIZES` *is* this array, not a
  second copy of it.
- `CONTROL_HEIGHT_CLASSES`, `CONTROL_FONT_CLASSES`, `CONTROL_SQUARE_CLASSES`,
  `BUTTON_PADDING_CLASSES`, `FIELD_PADDING_CLASSES` -
  `Record<ControlSize, string>` maps of literal token-backed utilities.
- `CONTROL_GAP_CLASS` - the single `gap-(--control-gap)` string.
- `BORDER_SIDES` / `BorderSide` and `BORDER_WIDTH_CLASSES` - `all`/`top`/
  `right`/`bottom`/`left` border-width utilities off `--border-width`.
- `FOCUS_TRIGGERS` / `FocusTrigger` and `RING_WIDTH_CLASSES` - `focus` and
  `focusVisible` variants, since which trigger a component uses is part of its
  behaviour and must stay a literal. **Reach for `focusVisible` unless you can
  say why not** - see below. `RING_OFFSET_CLASS` for the offset.
- `FOCUS_BORDER_CLASSES` - the same two triggers, giving `border-ring` on
  focus. Pair it with `RING_WIDTH_CLASSES` on every focusable control that
  **has a border**: rings default to 0 width, so a control carrying only a
  ring ships with no visible focus state at all.
- `SURFACE_ANIMATION_CLASSES` - the open/close transition for a floating
  surface, off `--animate-surface-in` / `--animate-surface-out`. Pair it with
  the primitive's own `origin-(--radix-*-content-transform-origin)` so the
  surface grows out of its trigger rather than its own centre. Both keyframes
  are disabled under `prefers-reduced-motion`. Written in this package rather
  than pulled from `tw-animate-css` - it is two keyframes, not a dependency.
- `FOCUS_OUTLINE_CLASS` - the same job for a control with **no border** to
  recolour (a tab, a toggle, a slider thumb, a bare button). An outline is
  painted outside the box and never reflows layout, so it costs nothing at
  rest. Use it *instead of* `outline-hidden`, which suppresses exactly this;
  width comes from `--focus-outline-width` (2px).
- `SEPARATOR_THICKNESS_CLASSES` - `horizontal`/`vertical` thickness off
  `--border-width`.
- `DISABLED_TRIGGERS` / `DisabledTrigger` and `DISABLED_OPACITY_CLASSES` -
  `disabled:`, `data-[disabled]:`, and `peer-disabled:` variants off
  `--disabled-opacity` (`peerDisabled` - `@anbase/components`' `Label` dims
  itself off its paired control's disabled state through this, same token
  as every other disabled dimming).

## Usage

```ts
import { cn, layout } from "@anbase/ui";

cn("a", false, undefined, "b"); // "a b" - falsy values drop out
cn("p-2", "p-4"); // "p-4" - the later Tailwind utility wins the conflict

// A scrollable panel that fills its flex parent and centers its empty state:
<div className={layout("column")}>
  <div className={layout("scrollRegion")}>{children}</div>
  {isEmpty && <div className={layout("centered")}>No results</div>}
</div>
```

This mirrors the package's own test suite (`packages/ui/tests/ui.test.ts`), which asserts exactly these two behaviors: falsy-value dropping/last-wins merging in `cn`, and that every `LAYOUT_CLASSES` entry is non-empty and contains no `vh`.

## Common mistakes

| Mistake | Fix |
|---|---|
| Writing a local `cn()` helper (`clsx` alone, or template-literal string concatenation) in a consuming project | Import `cn` from `@anbase/ui` - it already resolves Tailwind class conflicts via `tailwind-merge`, plain `clsx` does not |
| Using `h-screen`, `min-h-screen`, or `100vh` for a full-height layout | Use `layout("fill")` / `layout("column")` and anchor `html, body { height: 100% }` at the root instead - `vh` ignores app chrome and breaks in embedded/mobile contexts |
| Centering an empty state with `mt-*`/`pt-*` margin nudges | Use `layout("centered")` on a container that fills its parent (`flex: 1` in a flex column) so every empty state lands in the same visual spot |
| Treating `LayoutSlot` as an open string type | It's a closed `as const` set (`LAYOUT_SLOTS`); switch/lookup on it exhaustively rather than accepting an arbitrary string |
| Hand-typing a radius/color scale in a new component instead of importing `RADIUS_SCALE`/`radiusClassName` | Re-typing the scale is exactly the no-duplicate-enum rule this package exists to prevent - `@anbase/components`' own `rounded` axis is built from these, nothing hardcoded |
| Setting `--radius`/a color variable inside `@anbase/ui` itself to rebrand one project | Tokens are overridden at the *consuming* project's own `:root`/`.dark`/`@theme` block, never inside this package - `tokens.css` is the shared default, not a per-project config file |
| Hardcoding `border`, `focus-visible:ring-2` or `h-px` on a component | Use `BORDER_WIDTH_CLASSES`, `RING_WIDTH_CLASSES`, `SEPARATOR_THICKNESS_CLASSES`. A literal opts that one element out of `--border-width`/`--ring-width` |
| Writing `border-(--border-width)` for a border width | That compiles to border *colour*, silently. Widths need the hint: `border-(length:--border-width)` |
| Hardcoding `h-9`/`px-4`/`text-sm` on a control to size it | Use the `size` prop. A literal utility opts that one control out of `[data-density]` entirely, so it stays 2.25rem tall while every sibling shrinks in compact mode |
| Reaching for a `.density-compact` **class** | Density is a data attribute, `[data-density="compact"]` - unlike `.dark`, which is a class because that is the Tailwind/shadcn convention for color scheme |
| Writing `text-(--control-font-md)` for a font size | That compiles to `color`, silently. Font size is the one utility needing the bracket form: `text-[length:var(--control-font-md)]`, already in `CONTROL_FONT_CLASSES` |
| Adding a token whose class name is built at runtime (`` `h-(--control-height-${step})` ``) | Spell out all three entries. Tailwind only generates candidates it finds verbatim in file text; an assembled name is silently never generated |
| Every `@anbase/components`/`@anbase/forms` component renders completely unstyled - no error, no warning, page renders fine | Add `@source "../../node_modules/@anbase/components/dist";` (and `/forms`) after the `tokens.css` import - Tailwind v4 excludes `node_modules` from scanning by default, so it never sees the package's class strings. The tokens *will* look correct (colors, radius all present) since that's a separate mechanism - only the component utilities are missing, which is what makes this specific failure confusing |
| Wanting shadows and reaching for three `@theme` overrides | `:root { --shadow-strength: 1; }` does it in one line - every step's alpha routes through `var(--shadow-strength)`, and the default is 0. Only a *per-step* reshape (changing `--shadow-md`'s offsets) still needs your own `@theme { --shadow-md: ...; }` block, since the step values themselves live inside `@theme inline` and are not mirrored to `:root` |
| Adding a `shadow-*` step Tailwind ships but this package does not define | Define it in the package's `@theme inline` with its alpha routed through `var(--shadow-strength)`. A built-in step carries a fixed alpha the knob cannot reach, so it stays shadowed after everything else goes flat |
| Using `text-primary` for green text or a green icon on the page | That is the fill colour, 2.12:1 on `--background`. Use `text-primary-text`, the same hue at 5.17:1. `--primary` is only legal behind `--primary-foreground` |
| Giving a new focusable control only `RING_WIDTH_CLASSES` | Rings default to 0 width, so a ring-only control has no visible focus indicator - a WCAG 2.2 SC 2.4.7 failure that no test on the control itself would catch. Pair it with `FOCUS_BORDER_CLASSES` if the control has a border, `FOCUS_OUTLINE_CLASS` if it does not |
| Styling rendered Markdown or editor HTML with a `prose` plugin or hand-written `.content h1` rules | Put `data-prose` on the container and set `--prose-*` tokens; add `data-prose-ignore` on any embedded component that styles itself |
| Setting `dir="ltr"` or `direction: ltr` on code blocks yourself so they stop mirroring in an RTL app | Already done under `[data-prose]`: `pre` and inline `code` are LTR and isolated. To change it set `--prose-pre-direction` / `--prose-code-direction` |
| Writing `outline-hidden` on a focusable control | That suppresses the outline which, for a borderless control, is the only focus indicator left once rings are zero-width. Use `FOCUS_OUTLINE_CLASS` |

## Don't hand-roll this

Don't write a bespoke `cn()`/`classNames()` utility, a fresh set of
full-height flex utility classes, or a hand-typed color/radius scale per
project - `@anbase/ui` is the single source for all three across every
Bun/TypeScript frontend that uses anbase.
