---
name: anbase-components
description: Use `@anbase/components` for anbase's own styled React component kit, built the shadcn way. Button, Input, Textarea, Select, Checkbox, Switch, Badge, Card, Separator, Tooltip, Dialog, Sheet, Skeleton, Sidebar, plus composed feature components - ConfirmDialog, FormDialog, CopyButton, EmptyState/ErrorState, StateRegion, JsonCodeBlock, Page/PageHeader/CompactPageHeader, AppShell/SectionTabs (a console topbar+sidebar+content shell), display atoms (DateDisplay, DurationDisplay, TextDisplay, DetailRow, InfoField, ReadOnlyField, SectionHeader), KeyValueEditor, Meter, detail/code views (DetailGrid, Timeline, CodeBlock, JsonEditor, DiffText), list/selection layouts (SplitLayout, SelectableRow, ExpandableRow, Toolbar, FilterTrigger, StatTileGrid, StatusDot), plus Field/FieldGroup/FieldSet layout primitives, InputGroup (addon-wrapped input/textarea), a next-themes-backed ThemePort + ThemeSwitcher, and optional-peer subpaths for toast (sonner), chart (recharts), OTP input, resizable panels, and a chat-safe streaming Markdown renderer (streamdown) - every one with real `size`/`variant`/`rounded` cva props reading off `@anbase/ui`'s design tokens. Load when building UI in a React/Next.js project that uses anbase, or before hand-rolling a Button/Input/Sidebar/ConfirmDialog/EmptyState/StateRegion/AppShell/PageHeader/Field/InputGroup/theme-toggle/toast/chart/split-pane/timeline/code-block/markdown-renderer/etc. from scratch - this is the layer to reach for instead.
---

# @anbase/components

Styled components on `@anbase/primitives` (headless Radix) + `@anbase/ui`
(tokens/`cn()`), built the shadcn way. Every component with visual variants
uses the same three `cva` axes, named identically everywhere: `size`,
`variant`, `rounded`. `rounded` always reads off `@anbase/ui`'s
`RADIUS_SCALE`, never hardcoded per component, so `Input` and
`Textarea` have the same variant system as `Button`.

See the `anbase` skill for how to install it and how to propose changes.

## The shared variant system

`src/lib/variants.ts` is the single source every component builds on:

- `ROUNDED_STEPS` = `["none", ...RADIUS_SCALE, "full"]` (from `@anbase/ui`),
  `roundedClassName(step)`, `roundedVariantMap()` - pass
  `rounded: roundedVariantMap()` straight into a `cva` `variants` block.
- `COMPONENT_SIZES` **is** `@anbase/ui`'s `CONTROL_SIZES` (`["xs","sm","md","lg"]`),
  re-exported rather than re-declared, so there is exactly one size scale in
  the workspace. `Button` adds `"icon"`/`"icon-xs"`/`"icon-sm"`/`"icon-lg"` on
  top for icon-only buttons, each sized off the matching `CONTROL_SQUARE_CLASSES`
  step, with the same `--control-icon-*` icon step as the text sizes.
- `controlSizeVariantMap(family)` - the `size` axis for every single-line
  control. `family` is `"button"` or `"field"` (`CONTROL_PADDING_FAMILIES`);
  the two differ only in which padding token they pull, because buttons carry
  more horizontal padding than fields at the same height. It also scales the
  **icon inside** the control off `--control-icon-*`, so `size="sm"` no longer
  leaves a 24px lucide icon in a 28px button. An icon that already carries its
  own `size-` class is left alone, so passing one explicitly still wins.
- `textareaSizeVariantMap()`, `squareControlClassName(step)` (the `icon`
  button), `CHECKBOX_SIZE_CLASSES`, `CHECKBOX_ICON_CLASSES`,
  `SWITCH_TRACK_CLASSES`, `SWITCH_THUMB_CLASSES` - the per-component size maps.
- `FIELD_VARIANTS` = `["outline", "filled", "ghost"]` +
  `FIELD_VARIANT_CLASSES` - the shared variant axis for `Input`, `Textarea`,
  and `Select`'s trigger, so all three stay in sync instead of three
  hand-typed unions.

## Nothing here hardcodes a dimension

Every height, width, padding, font size, gap, border width and focus-ring
width in this package resolves to a CSS variable owned by `@anbase/ui`'s
`tokens.css`. `size="md"` does not mean `h-9`, it means
`h-(--control-height-md)` - so an app setting `[data-density="compact"]` on
`<html>` reshapes every control at once, and `--border-width` / `--ring-width`
/ `--radius` / `--shadow-strength` retheme borders, focus rings, corners and
elevation without touching a component.

The shipped defaults are flat: `--shadow-strength` and `--ring-width` are both
`0`, so no control carries a resting shadow or a focus ring out of the box.
Fields fill with `--input-bg` (the page background by default), so the border
alone defines them, and focus recolours that border to `--ring` rather than
drawing a ring. An app that wants elevation or rings sets those two knobs.

Every floating surface - dropdown menu, context menu, select content, popover -
caps its height at the Radix `--radix-*-content-available-height` and scrolls
with `overflow-y-auto`, so a long menu opened near the viewport edge scrolls
instead of clipping. A surface that sets `overflow-hidden` and a fixed
`max-h-*` silently loses items; do not reintroduce that.

`PasswordInput` wraps `Input` with a reveal toggle. `purpose="password"` (the
default) keeps the normal font and forwards `autoComplete`, so a password
manager sees `current-password`/`new-password`; `purpose="secret"` is for an
API key or token - monospace so character runs stay countable, `autoComplete`
forced off so nothing offers to save it. The toggle is deliberately left in
the tab order: a keyboard user has no other way to reveal the value.

Two consequences worth knowing:

- **`size` and density are different axes.** `size` picks which step of the
  scale a control uses; density decides how big that step is.
- **A literal utility opts out.** Writing `className="h-9"` on a `Button`
  pins it while every sibling rescales. Use the `size` prop.

See the `anbase-ui` skill for the full token contract and the rules for
adding one.

## What it exports

One file per component (or tightly-related compound group):

- `Button` (`variant`: solid/outline/ghost/secondary/destructive/link,
  `size`: xs/sm/md/lg/icon/icon-xs/icon-sm/icon-lg, `rounded`, `asChild` via
  `@anbase/primitives`' `Slot`). Renders `data-slot="button"`. The theme
  tokens `--button-sheen` (background-image) and `--button-shadow`
  (box-shadow) apply to solid/outline/secondary/destructive, never
  ghost/link; both default to no visible effect. `outline` reads its fill and
  border from `--button-outline-bg`/`--button-outline-border` (see
  `anbase-ui`)
- `Input`, `Textarea` (`variant`: outline/filled/ghost, `size`, `rounded`)
- `Select`, `SelectTrigger`, `SelectContent`, `SelectItem`, `SelectGroup`,
  `SelectLabel`, `SelectSeparator`, `SelectValue` - styled wrapper on
  `@anbase/primitives`' Select primitive
- `Checkbox`, `Switch` (`size`, no `variant` axis)
- `Badge` (`variant`: solid/outline/secondary/destructive, `tone`
  (`BADGE_TONES`: neutral/info/success/warning/destructive), `size`:
  default/compact, `rounded` - defaults to `"full"`, pill-shaped). `tone`
  crosses with `variant`: `solid` fills with the tone, `outline` tints the
  border and text, `secondary` is a light tint; `neutral` reads off `muted`.
  `variant="destructive"` is the older shorthand and ignores `tone`
- `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardAction`,
  `CardContent`, `CardFooter` (compound). `Card` takes `rounded`,
  `variant` (default/muted - `bg-muted/30`, no shadow) and `size`
  (default/sm - `sm` is two thirds of `--card-padding`/`--card-header-gap`,
  so it still follows density, passed to the parts via context). `CardTitle`
  takes `size` (default/sm). `CardAction` sits top-right in the header: a
  header containing one switches to a `grid-cols-[1fr_auto]` grid, the
  shadcn v4 card shape
- `Separator` (`orientation: "horizontal" | "vertical"`)
- `Tooltip` (ergonomic `content`/`children` wrapper, forwarding
  `side`/`align`/`sideOffset` so an icon-only control can put its label where
  it fits) plus the raw
  `TooltipProvider`/`TooltipRoot`/`TooltipTrigger`/`TooltipContent`/`TooltipArrow`
  parts for finer control
- `DialogRoot`/`DialogContent`/`DialogHeader`/`DialogFooter`/etc. - styled,
  centered modal. Content surface is `bg-popover`/`text-popover-foreground`
  (matches every other floating surface - `Popover`, `Tooltip`,
  `DropdownMenu`, `Select`); the scrim is its own `--overlay` token,
  `overlayClassName` on `DialogContent` restyles it without abandoning
  `DialogContent` for the raw primitives. `DialogHeader`/`DialogFooter` are
  plain `ComponentProps<"div">` layout wrappers (`flex flex-col gap-2
  text-center sm:text-left` / `flex flex-col-reverse gap-2 sm:flex-row
  sm:justify-end`) - no new configurable axis, matching shadcn's own fixed
  convention exactly. `DialogContent` also takes `showCloseButton` (default
  `true`; `false` drops the corner X, replacing the
  `[&>button:last-child]:hidden` class hack) and `maxHeight` (any CSS length,
  applied as an inline style): with it set the content is `overflow-hidden`
  and the children are wrapped in a `data-slot="dialog-body"` element
  (`min-h-0 flex-1 overflow-y-auto`), so the body scrolls while the close
  button stays pinned. The header and footer are ordinary children, so they
  scroll with the body - unless you pass a `DialogBody`:
- `DialogBody` (`DialogBodyProps`: `ComponentProps<"div">` + `scrollable`,
  default `true`) - put it as a **direct child** of a `maxHeight`
  `DialogContent`, between `DialogHeader` and `DialogFooter`: only the body
  scrolls, header/footer/close button stay pinned. With a direct `DialogBody`
  child the implicit wrapper is skipped; without one, behaviour is unchanged.
  `scrollable={false}` keeps the body layout without `overflow-y-auto`.
  `DialogContent`'s padding is the `--dialog-padding` token, and `DialogBody`
  bleeds through it (`-mx`/`px`) so its scrollbar reaches the edge.
  The corner close button sits `--dialog-close-offset` (1rem) from the top
  and right; `--dialog-close-top`/`--dialog-close-right` are undeclared and
  override one side each when set. Its X icon is sized by
  `--dialog-close-icon-size` (`--sheet-close-icon-size` on `SheetContent`)
- `AlertDialog`/`AlertDialogContent`/`AlertDialogHeader`/`AlertDialogFooter` -
  same surface/overlay tokens and `overlayClassName` seam as `Dialog`, same
  Header/Footer layout classes too. `AlertDialogContent`'s padding is
  `--dialog-padding` as well.
- `SheetRoot`/`SheetContent`/`SheetHeader`/`SheetFooter` (+ `side`:
  left/right/top/bottom, default `"right"`; `overlayClassName` as above) -
  same underlying Dialog primitive, styled to slide in instead.
  `SheetHeader`/`SheetFooter` use a **different** layout than
  `DialogHeader`/`DialogFooter` (`flex flex-col gap-1.5` /
  `mt-auto flex flex-col`, gaps `--sheet-header-gap`/`--sheet-footer-gap`,
  each padded by `--sheet-section-padding`, 1rem) on top of `SheetContent`'s own `--sheet-padding`; do not assume the
  two compound APIs share one Header/Footer shape. `--sheet-header-padding`/
  `--sheet-footer-padding` are undeclared and override one part each when
  set. The close button reads `--sheet-close-offset` (1rem) with the same
  undeclared `--sheet-close-top`/`--sheet-close-right` per-side overrides. `SheetContent` takes the same
  `showCloseButton` and `maxHeight` as `DialogContent` (body wrapper is
  `data-slot="sheet-body"`); `maxHeight` is mostly useful for `top`/`bottom`.
  `SheetBody` (`SheetBodyProps`, same `scrollable` prop) is the Sheet
  counterpart of `DialogBody`: a direct child of a `maxHeight` `SheetContent`
  scrolls alone while `SheetHeader`/`SheetFooter` stay pinned. Padding is
  the `--sheet-padding` token, bled through the same way.
- `Skeleton` (`rounded` only - pulsing placeholder)
- `Sidebar` compound API: `SidebarProvider` (writes the open state to
  `SIDEBAR_COOKIE_NAME`/`SIDEBAR_COOKIE_MAX_AGE_SECONDS`, switches to `Sheet`
  on mobile via `useMobile()` from `@anbase/hooks`), `useSidebar()` (the
  mobile `Sheet` has its own `openMobile`/`setOpenMobile`, shadcn's naming,
  separate from `open`: it always starts closed and is never written to the
  cookie, so an expanded desktop default never opens a drawer over the page
  on a phone; `toggle()` and `SidebarTrigger` route to whichever one
  `isMobile` selects; `open`/`onOpenChange` make it controlled, `railLabel`
  sets what the icon rail does with labels - see "Controlled open" and
  "Labels on the icon rail" below),
  `Sidebar` (`data-slot="sidebar"`, `data-state`, and a `group/sidebar`
  class for `group-data-[state=collapsed]/sidebar:*` styling), `SidebarInset`
  (the `<main>` beside the sidebar; under `variant="inset"` on desktop it is
  a raised panel - see "The inset variant" below), `SidebarTrigger`, `SidebarContent` (`overflow-auto`
  expanded; on the icon rail `overflow-x-hidden overflow-y-auto`, so a faded
  `SidebarGroupLabel` never gives the rail a horizontal scrollbar - drop any
  `overflow-hidden whitespace-nowrap` workaround on labels; it still renders
  without a `SidebarProvider`), `SidebarHeader`,
  `SidebarFooter`, `SidebarGroup`, `SidebarGroupLabel` (fades out on the icon
  rail), `SidebarGroupContent`, `SidebarMenu`, `SidebarMenuItem`,
  `SidebarMenuButton` (`size?: xs/sm/md/lg` via the shared control tokens,
  including the `--control-icon-*` step for a bare icon, which never shrinks,
  `tooltip?: ReactNode` shown only while the sidebar is an icon rail, wrapped
  in `TooltipPortal` since `Sidebar`'s root is `overflow-hidden` and would
  otherwise clip it; `icon?: ReactNode`, any node kept on the rail, and
  `railLabel?` overriding the provider's)
- `Accordion`/`AccordionItem`/`AccordionTrigger`/`AccordionContent` - single
  or multi-open, animated via `--animate-accordion-down/up` in
  `@anbase/ui`'s tokens.css
- `Alert`/`AlertTitle`/`AlertDescription` (`variant`:
  default/destructive/success/warning/info; `bleed` drops the corner radius
  and side borders for an edge-to-edge banner)
- `AlertDialog`/`AlertDialogTrigger`/`AlertDialogContent`/`AlertDialogTitle`/
  `AlertDialogDescription`/`AlertDialogAction`/`AlertDialogCancel` - same
  layout as `DialogContent`, Action/Cancel styled via `buttonVariants`
- `Avatar`/`AvatarImage`/`AvatarFallback` (`size`: sm/md/lg, square control
  tokens shared with the `icon` Button size)
- `Breadcrumb`/`BreadcrumbList`/`BreadcrumbItem`/`BreadcrumbLink`/
  `BreadcrumbPage`/`BreadcrumbSeparator`/`BreadcrumbEllipsis` - no Radix
  primitive, plain semantic nav/ol/li; `BreadcrumbPage` is `aria-current="page"`
  only, deliberately not a link
- `Collapsible`/`CollapsibleTrigger`/`CollapsibleContent` - unstyled
  passthrough, same as upstream shadcn
- `ContextMenu`/`DropdownMenu` (+ `*Content`/`*Group`/`*Item`/`*CheckboxItem`/
  `*RadioItem`/`*Label`/`*Separator`/`*Sub`/`*SubTrigger`/`*SubContent`;
  `*Group` is the unstyled Radix group) -
  near-identical shape, right-click vs. click-triggered. `*Content` takes
  `indicatorSide` ("left" | "right", default "left") - see below.
  `DropdownMenuItem` takes `variant?: "default" | "destructive"` (sets
  `data-variant`, styled via `data-[variant=destructive]:*`); pair it with the
  standalone `DropdownMenuShortcut` (a plain `<span data-slot="dropdown-menu-shortcut">`,
  no Radix part) for a right-aligned key-combo hint that recolors on the
  parent item's focus via the `group/dropdown-menu-item` class every
  `DropdownMenuItem` already carries. Every item and sub-trigger (dropdown and
  context menu) spaces its content with `--control-gap` and gives a bare icon
  the `sm` icon step and `text-muted-foreground`; an icon with its own `size-*`
  or `text-*` class keeps it.
- `HoverCard`/`HoverCardTrigger`/`HoverCardContent`
- `Label` - `peer-disabled:opacity-(--disabled-opacity)` (the
  `DISABLED_OPACITY_CLASSES.peerDisabled` token) dims it when its paired
  control is disabled
- `Popover`/`PopoverTrigger`/`PopoverAnchor`/`PopoverContent` - styled wrapper on
  `@anbase/primitives`' Popover primitive (which shipped unstyled before
  this). `PopoverAnchor` positions the content against an element other
  than the trigger (the registry combobox anchors to its whole input)
- `POPOVER_SURFACE_CLASSES` - the surface classes `PopoverContent` renders
  (radius, border, fill, text, shadow, `p-4`). Reuse it for a floating
  surface that must not take focus, such as `@anbase/block-editor`'s suggestion
  menu; override padding with `cn(POPOVER_SURFACE_CLASSES, "p-1")`
- The link policy, on the root entry so a consumer (and `@anbase/block-editor`)
  can use it without loading streamdown; `Markdown` runs the same functions:
  - `DEFAULT_LINK_POLICY` (`protocols`, `relativeLinks`, `rel`, `target`) -
    `Markdown`'s link defaults
  - `isAllowedHref(href, { protocols, relativeLinks }, allowed?)` - `true`
    for a `#fragment`, for a same-origin path (`/x`, `./x`, `../x`) when
    `relativeLinks` is on, and for an absolute URL whose scheme is in
    `protocols`. A path a browser resolves to another host (`/\evil.test`,
    `/<tab>/evil.test`, one with leading spaces or control characters) is
    refused even with `relativeLinks`. `allowed` is a precomputed
    `protocolSet(protocols)` for hot paths
  - `protocolSet(protocols)` (lower-cased, colon-suffixed `ReadonlySet`),
    `normalizeProtocols(protocols)` (lower-cased, no colon),
    `isAllowedAbsoluteUrl(url, allowed)`, `isSameOriginPath(href)`,
    `parseAbsoluteUrl(url)`, `RELATIVE_BASE_ORIGIN`
    (`https://relative.invalid`, the reserved origin relative URLs are
    resolved against), `type LinkPolicy`
  - `windowFeatures(rel)` - the `window.open` features string matching an
    anchor with that `rel` (`noopener` unless `rel` says `opener`, plus
    `noreferrer` when `rel` has it). Use it for any link you open from
    script so it gets the same opener protection as the anchor
  - `TEXT_DIRECTIONS`/`TextDirection` and `TEXT_DIRECTION` (`auto`/`ltr`/
    `rtl` by name, e.g. `TEXT_DIRECTION.auto`)
- The Markdown limits, also on the root entry, importable without loading
  streamdown: the linear pre-scan `Markdown` and `@anbase/block-editor`'s
  `fromMarkdown` both run. Use it before handing untrusted Markdown to any
  marked-based parser of your own:
  - `exceedsMarkdownLimits(markdown, limits?)` - `true` when the text is
    past any limit
  - `createMarkdownLimitsScanner(limits?)` - returns a `(markdown) =>
    boolean` (`MarkdownLimitsScanner`) that remembers the lines it read, for
    a text that only grows
  - `resolveMarkdownLimits(partial?)` - merges a `Partial<MarkdownLimits>`
    over the defaults. The two functions above take a full `MarkdownLimits`
    (default `DEFAULT_MARKDOWN_LIMITS`), so resolve a partial first
  - `DEFAULT_MARKDOWN_LIMITS` (`{ maxLength: 200_000, maxNesting: 64,
    maxInlineCost: 100_000_000, maxListItemCost: 10_000_000,
    maxBlocks: 5_000, maxTableCells: 25_000 }`), `type MarkdownLimits`,
    `type MarkdownLimitsScanner`. A hand-built `MarkdownLimits` object needs
    all six keys; build it with `resolveMarkdownLimits(partial)` instead
- `Progress` (`value` 0-100, indicator translateX-driven)
- `RadioGroup`/`RadioGroupItem`
- `ScrollArea`/`ScrollBar`
- `Slider` (`thumbLabels`: string | readonly string[] - aria-label doesn't
  cascade from Root to the actual `role="slider"` thumb, so a single-thumb
  slider needs one label and a range slider needs one per thumb in value
  order; thumb count is derived from `value`/`defaultValue`'s array length,
  so a range slider gets one `SliderThumb` per value automatically)
- `Tabs`/`TabsList`/`TabsTrigger`/`TabsContent` - `variant` (`TABS_VARIANTS`:
  default/line/pill) is set on `TabsList` and reaches the triggers via
  context. `pill` is the canonical name and the default; `default` is a
  deprecated alias with identical output, kept so existing call sites and
  `TABS_VARIANTS[0]` keep working. `line` is an underline strip with no pill
  background; its list gap is `--tabs-line-gap` and its trigger padding
  `--tabs-line-padding-x`/`--tabs-line-padding-y`. A `TabsTrigger`
  `variant` overrides the list's for that trigger. `rounded` works the same
  way: on `TabsList` it rounds the list and reaches every trigger via
  context, a trigger's own `rounded` overrides it. The `pill` look reads
  the `--tabs-*` tokens (track fill/height/padding, trigger padding, active
  fill, icon gap and bare-icon size - see `anbase-ui`), shared with
  `SectionTabs`'s `pill` variant (one `TABS_PILL_ACTIVE_CLASSES` set for the
  active pill, shadow `--tabs-active-shadow`) so in-page and route tabs
  cannot drift. A bare `svg` in a trigger gets `--tabs-icon-size` (falling
  back to `--control-icon-sm`) unless it has its own `size-*` class.
  `TAB_LOOKS` (`line`/`pill`, type `TabLook`) is the shared vocabulary;
  `SECTION_TABS_VARIANTS` is the same array. `Tabs`' `line` and
  `SectionTabs`' `line` differ on purpose: in-content tabs (hairline under
  the list, foreground underline) vs a route sub-nav bar (accent underline
  on the `--section-tabs-*` chrome)
- `Toggle` (`variant`: default/outline, `size`) + `toggleVariants` (exported
  so `ToggleGroupItem` can read the same classes)
- `ToggleGroup`/`ToggleGroupItem` - `variant`/`size` set once on the group,
  propagated to items via context

### This `Sidebar` is not shadcn's, and the gap is bigger than it looks

`src/sidebar.tsx` is a hand-rolled implementation, not a port of shadcn's
sidebar - it does not share shadcn's file layout or internals, only a
converging subset of its exports. As of 0.12.1 it exports `Sidebar`,
`SidebarInset`, `SidebarProvider`, `SidebarTrigger`, `SidebarContent`,
`SidebarHeader`, `SidebarFooter`, `SidebarGroup`, `SidebarGroupLabel`,
`SidebarGroupContent`, `SidebarMenu`, `SidebarMenuItem`, `SidebarMenuButton`,
`useSidebar`, `SIDEBAR_COOKIE_NAME`, `SIDEBAR_COOKIE_MAX_AGE_SECONDS`, the
`as const` sets `SIDEBAR_COLLAPSIBLE_MODES`/`SIDEBAR_VARIANTS`/`SIDEBAR_STATES`/
`SIDEBAR_RAIL_LABELS`, and their keyed forms `SIDEBAR_COLLAPSIBLE`,
`SIDEBAR_VARIANT`, `SIDEBAR_STATE`, `SIDEBAR_RAIL_LABEL` (e.g.
`variant={SIDEBAR_VARIANT.inset}`, `state === SIDEBAR_STATE.collapsed`), so
call sites never type the literals.

Shared with shadcn: `open`/`onOpenChange` on the provider, `data-state` on
the sidebar root, and `SidebarInset`'s inset look (gap on every side but the
sidebar's, rounded corners, `shadow-sm`). Different: the controlled provider
does not write the cookie (shadcn's does), the inset look comes from
`--sidebar-inset-*` tokens and adds a ring, and `data-collapsible` is always
the configured mode (shadcn clears it while expanded), so key rail styling on
`group-data-[state=collapsed]/sidebar:*` rather than shadcn's
`group-data-[collapsible=icon]:*`.

Since 0.4.0 it carries `collapsible` ("offcanvas" | "icon" | "none"),
`variant` ("sidebar" | "inset"), token-driven widths, and a `state` /
`isIconRail` on `useSidebar()`. **`collapsible` is a real breaking difference
from shadcn, not just a missing export**: shadcn puts it on `<Sidebar
collapsible="icon">` itself; here it lives on `<SidebarProvider
collapsible="icon">` instead, because descendants (`SidebarMenuButton`,
`SidebarGroup`) have to react to it too - see "Collapsing" below. A consumer
porting an existing shadcn-based sidebar has to move this prop to the
provider, not just change the import path.

Still absent, so do not plan against them: `SidebarRail`, `SidebarMenuSub`/
`SidebarMenuSubButton`/`SidebarMenuSubItem`, `SidebarMenuSkeleton`,
`SidebarMenuAction`, `SidebarMenuBadge`, `SidebarGroupAction`,
`SidebarSeparator`, `SidebarInput`, a `floating` variant, and the keyboard
shortcut. The cookie is `anbase-sidebar-state`, not shadcn's `sidebar_state`.

### It reads the sidebar colour roles and density tokens

`Sidebar` paints with `bg-sidebar` / `text-sidebar-foreground` /
`border-sidebar-border`, not the page canvas. All three default to their
`--background`/`--foreground`/`--border` equivalents, so nothing looks
different out of the box - but a consuming app that wants chrome distinct from
the page sets `--sidebar` alone and gets it, instead of re-deriving a local
`--nav-background` per project.

Its sub-components take spacing from `--sidebar-padding`, `--sidebar-gap` and
`--sidebar-item-padding-{x,y}`, all density-scaled, so `[data-density]`
reshapes the nav along with every other control. They previously carried
literal `p-2`/`gap-2`/`px-2 py-1.5`, which opted the whole sidebar out of
density.

### Collapsing: pick `collapsible` deliberately

```tsx
<SidebarProvider collapsible="icon" defaultOpen={defaultOpen}>
```

- **`offcanvas`** (the default) takes the sidebar to zero width. There is then
  no affordance left *inside* it to reopen it, so a `SidebarTrigger` has to
  live somewhere else in your chrome or the user is stuck.
- **`icon`** keeps a rail at `--sidebar-width-icon`. `SidebarMenuButton`
  centres its icon and visually hides everything else (`sr-only`, so the
  label still names the button for screen readers), and `SidebarGroup` drops
  its horizontal padding, so the same tree renders correctly in both states -
  you do not render a different one per state. See "Labels on the icon rail"
  for a labelled rail and non-svg icons.
- **`none`** never collapses.

It is set on the **provider**, not on `Sidebar`, because descendants have to
react to it. Read `isIconRail` (or `state`) from `useSidebar()` rather than
recomputing `!open && !isMobile`, which is the expression that drifts between
call sites. `isIconRail` is false on mobile, where the sidebar is a `Sheet`.

Widths come from `@anbase/ui`'s `--sidebar-width` / `--sidebar-width-icon`, so
narrowing the rail is a CSS override and does not force the caller to become a
client component to pick a width.

To style your own markup by rail state from CSS (no client hook), key on the
root's named group: `group-data-[state=collapsed]/sidebar:hidden`. Desktop
only: the mobile `Sheet` carries no `group/sidebar`.

### Labels on the icon rail: `railLabel` and `icon`

By default the rail keeps a bare `svg` child and visually hides every other
direct child. Two props change that:

| Prop | On | Type | Default | Effect |
|---|---|---|---|---|
| `railLabel` | `SidebarProvider` | `SidebarRailLabel` (`SIDEBAR_RAIL_LABELS`: `hidden`/`below`) | `"hidden"` | `hidden`: icon only, label `sr-only`. `below`: icon stacked over a small visible label, truncated to the rail width |
| `railLabel` | `SidebarMenuButton` | `SidebarRailLabel` | the provider's | Overrides it for one button |
| `icon` | `SidebarMenuButton` | `ReactNode` | unset | Rendered in a `span[data-slot="sidebar-menu-button-icon"]` that the rail never hides, so an `Avatar`, an icon inside a highlight tile, or any non-svg node stays visible. The slot is `aria-hidden="true"`: the label alone names the button, so an avatar's initials never read as part of it. With it set, `children` is the label, wrapped in `span[data-slot="sidebar-menu-button-label"]`. With `asChild` both land inside your child element (`<a>`, a router `Link`). On any icon rail the slot is a fixed `--sidebar-rail-icon-tile` box |
| `iconClassName` / `labelClassName` | `SidebarMenuButton` | `string` | unset | Merged through `cn` onto the icon slot / label wrapper (only rendered with `icon`), so you never need a descendant selector on the `data-slot` spans |
| `open` / `onOpenChange` | `SidebarProvider` | `boolean` / `(open) => void` | unset | See "Controlled open" |

```tsx
import { Avatar, AvatarFallback, SidebarMenuButton, SidebarProvider } from "@anbase/components";
import Link from "next/link";

// A labelled rail: icon over label, like Linear or Slack.
<SidebarProvider collapsible="icon" railLabel="below" defaultOpen={false}>
  ...
  <SidebarMenuButton asChild isActive={active} icon={<Inbox />}>
    <Link href="/inbox">Inbox</Link>
  </SidebarMenuButton>
  ...
  {/* The account menu: the avatar stays on the rail. */}
  <SidebarMenuButton icon={<Avatar size="sm"><AvatarFallback>AT</AvatarFallback></Avatar>}>
    Account
  </SidebarMenuButton>
</SidebarProvider>
```

On any icon rail the icon slot is a fixed `--sidebar-rail-icon-tile` box
(default `2rem`). With `railLabel="below"` the label uses
`--sidebar-rail-label-size` (`0.625rem`) and `--sidebar-rail-label-leading`
(`1.25`), with `--sidebar-rail-label-gap` (`0.25rem` at normal density,
density-scaled) above it, and the button grows to fit (`h-auto`). The
`tooltip` prop is suppressed there, since it would repeat the visible label;
it still shows on a `hidden`-label rail. The default `--sidebar-width-icon`
(`3rem`) is too narrow for most labels: raise it
(`:root { --sidebar-width-icon: 4.5rem; }`). A fixed-height class you pass
(`className="h-8"`) beats the labelled rail's `h-auto` and clips it; leave
heights off rail buttons, or apply them only while `isIconRail` is false.
To put the active highlight on the tile instead of the whole row, style your
icon node off the button's named group and clear the row's own fill:

```tsx
<SidebarMenuButton
  className="data-[active=true]:bg-transparent"
  isActive={active}
  icon={
    <span className="flex size-(--sidebar-rail-icon-tile) items-center justify-center rounded-md group-data-[active=true]/sidebar-menu-button:bg-sidebar-accent">
      <Inbox />
    </span>
  }
>
  Inbox
</SidebarMenuButton>
```

Without `icon`, children render exactly as before (no wrapper spans). Wrap a
bare-text label in a `span` there: CSS cannot hide a bare text node.

### Controlled open: lock a rail-only shell

`SidebarProvider` takes `open` and `onOpenChange` (shadcn's names). With
`open` set the provider renders that value, calls `onOpenChange` with every
requested change (trigger, `toggle()`, `setOpen()`), and **does not write the
cookie** - you own the state, so you persist it (write `SIDEBAR_COOKIE_NAME`
in your handler if you want the reload behaviour back). Uncontrolled, it
still writes the cookie and also calls `onOpenChange`.

`onOpenChange` follows Radix's controllable-state rule: it fires only when the
value would actually change, never for `setOpen(true)` on an open sidebar.
Two `toggle()` calls in one event cancel out, as a functional state update
would. Pick controlled or uncontrolled for the provider's lifetime: switching
`open` between a boolean and `undefined` logs a development-only warning.

```tsx
// Rail-only on desktop: triggers cannot expand it; a phone still opens the Sheet.
<SidebarProvider collapsible="icon" open={false}>

// Owned by your own state store.
const [open, setOpen] = useState(defaultOpen);
<SidebarProvider open={open} onOpenChange={setOpen}>
```

The mobile `Sheet` ignores `open`: it keeps its own `openMobile`, so a locked
desktop rail never locks the phone drawer closed.

### The inset variant: `SidebarInset` as a raised panel

```tsx
<SidebarProvider variant="inset">
  <Sidebar>...</Sidebar>
  <SidebarInset>
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">...</div>
  </SidebarInset>
</SidebarProvider>
```

Under `variant="inset"`, on desktop, `SidebarInset` gets a gap on the top,
bottom and far side (none on the side next to the sidebar, logical so `dir="rtl"`
flips it), rounded corners, a shadow and a ring, plus `min-h-0 min-w-0
overflow-auto` so content clips to the corners and still scrolls if it
outgrows the panel. The provider paints `bg-sidebar` behind it, so the gap
reads as sidebar chrome. When an `offcanvas` sidebar is collapsed to nothing
the near side gets the gap too. On mobile (the `Sheet` drawer) and with
`variant="sidebar"` the main area stays full-bleed, exactly as before. It
renders `data-variant` with the provider's variant.

| Token (`@anbase/ui`) | Default | Controls |
|---|---|---|
| `--sidebar-inset-gap` | `0.5rem` at normal density (`0.375rem` compact, `0.75rem` comfortable) | the margin around the panel |
| `--sidebar-inset-radius` | `calc(var(--radius) * 1.4)` (the `rounded-xl` step) | panel corners |
| `--sidebar-inset-shadow` | `shadow-sm`'s value, alpha through `--shadow-strength` (so flat by default) | panel shadow; never `none` (use `0 0 #0000`) |
| `--sidebar-inset-ring-width` | `var(--border-width)` | the edge, drawn as a ring so it takes no space |
| `--sidebar-inset-ring-color` | `var(--sidebar-border)` | its colour |
| `--sidebar-inset-start-gap` | `0px` | the margin on the side next to the sidebar (the collapsed-`offcanvas` gap still wins) |
| `--sidebar-inset-border-width` | `0px` | an edge drawn as a border instead (takes space, unlike the ring) |
| `--sidebar-inset-border-color` | `var(--sidebar-border)` | its colour |
| `--sidebar-inset-divider-width` | `0px` | the sidebar's own right divider beside the raised panel, in `--sidebar-border` |

`SidebarInset` also takes `raiseOnMobile` (`boolean`, default `false`): keep
the raised panel on mobile instead of going full-bleed.

```css
:root { --sidebar-inset-gap: 0.75rem; --sidebar-inset-radius: 1rem; --shadow-strength: 1; }
```

**This changes what an existing `variant="inset"` app renders.** Before, the
variant only dropped the sidebar's divider and `SidebarInset` stayed flat;
now it draws its own gap, corners, shadow and ring, and the provider paints
`bg-sidebar`. An app that already hand-rolls the panel on `SidebarInset`
(`md:m-3 md:rounded-2xl md:ring-1`, or a `border`) gets a **double edge** and
stacked margins. Pick one:

- Delete the hand-rolled margin/rounded/shadow/ring/border classes and set the
  `--sidebar-inset-*` tokens to the values you had.
- Keep your classes and turn the built-in edge off:
  `:root { --sidebar-inset-ring-width: 0; }`, plus `--sidebar-inset-gap: 0`
  and `--sidebar-inset-radius: 0` for the old flat main area.

`className` still wins over the defaults (`className="overflow-hidden"`).
`AppShell variant="inset"` renders its content panel through `SidebarInset`
too, but maps these tokens to its own `--app-shell-inset-*` set (see
`AppShell` below).

### Menu selection indicators: `indicatorSide` on the content

`DropdownMenuContent` and `ContextMenuContent` take `indicatorSide`
("left" | "right", default "left"). It controls where `*CheckboxItem` and
`*RadioItem` put their tick, and moves the row padding with it - set one and
the label would run underneath the other.

Set once on the content rather than per item, for two reasons: a menu whose
rows put the tick on different sides is worse than either consistent choice,
and the padding and the indicator have to be decided together.

Reach for `"right"` when a menu mixes selectable rows with plain
`DropdownMenuItem` actions that also carry leading icons - a switcher with a
"New environment" action under a separator is the usual case. With the tick on
the left, selectable rows start their icon at `pl-8` while the action row
starts at `px-2`, so the icons sit on two different vertical lines in one menu.

```tsx
<DropdownMenuContent indicatorSide="right">
```

### `SidebarProvider` writes the cookie; reading it back is yours

The provider persists every change to `SIDEBAR_COOKIE_NAME` but deliberately
never reads it. Reading a cookie on the client can only happen after mount, so
it renders `defaultOpen` first and corrects afterwards - a visible flash on
every reload for anyone who has collapsed the sidebar. This matches shadcn's
own `SidebarProvider`, which also only writes.

Resolve it server-side and pass the answer in:

```tsx
// app/layout.tsx - a Server Component
import { cookies } from "next/headers";
import { SIDEBAR_COOKIE_NAME, SidebarProvider } from "@anbase/components";

const store = await cookies();
const defaultOpen = store.get(SIDEBAR_COOKIE_NAME)?.value !== "false";

return <SidebarProvider defaultOpen={defaultOpen}>{children}</SidebarProvider>;
```

Import the constant rather than typing the cookie name - it is exported for
exactly this. `SIDEBAR_COOKIE_NAME`, `SIDEBAR_COOKIE_MAX_AGE_SECONDS` and the
collapsible/variant/state unions live in `./sidebar-constants`, a module with
no `"use client"` directive, precisely so this Server Component import works -
importing them from a client-directed module would hand a Server Component a
React client reference instead of the string.

### `defaultIsMobile` closes the same gap on the phone shape

`isMobile` comes from `useMobile()`, a media query unknown during SSR, and
`Sidebar` branches on it to decide whether to render the rail/panel or a
`Sheet` - not which state that shape is in, but which component it is. Left
unset, the server always renders the desktop shape and it swaps to `Sheet`
after mount on a phone, the same flash class `defaultOpen` exists to prevent
one level up.

```tsx
<SidebarProvider defaultIsMobile={isMobileUserAgent(headers().get("user-agent"))}>
```

Derive it from the request's `user-agent`, or a cookie the client wrote on a
previous visit. Left unset, behavior is unchanged - the desktop shape renders
until the client's `matchMedia` result settles, exactly as before this prop
existed.

### `--sidebar-width-icon`'s default is tight with the stock density padding

At the default density, the icon rail's own padding (`SidebarContent`'s
`--sidebar-padding`, 0.5rem each side) leaves roughly 2rem of the 3rem
default `--sidebar-width-icon` for the button itself - workable for a 1rem
icon, tight for anything larger once the button's own focus ring or border is
added. Measure the rendered rail before shipping one, and raise
`--sidebar-width-icon` rather than fighting the padding tokens if it clips.

### Generic composed feature components

Built on the primitives/tokens above, not on Radix directly - no new peer
dependency beyond what's already listed:

- `ConfirmDialog` - built on `AlertDialog`; `variant: "default" | "destructive"`,
  `pending`/`pendingLabel` block dismissal (Escape, overlay click) and disable
  both buttons while an async `onConfirm` is in flight, optional `error` shows
  an inline destructive `Alert`
- `FormDialog` - built on `Dialog`; the submit button targets the form via
  `form={formId}` from outside the `overflow-y-auto` body, so the footer
  stays visible on a tall form (the body bleeds through `--dialog-padding`;
  height capped at `--form-dialog-max-height`, default `90vh`);
  `maxWidth: "sm" | "md" | "lg" | "xl" | "2xl"`.
  `FormDialogProps` is a union: controlled (`open` + `onOpenChange`
  required) or uncontrolled (`trigger` required, no `open`, `onOpenChange`
  an optional notifier). `trigger` renders through `DialogTrigger asChild`,
  so it must be one ref-forwarding element such as a `Button`. Cancel is a
  `DialogClose`; `submitDisabled` disables submit independent of `pending`
  (e.g. while the form is invalid); `hideSubmit` drops the submit button
- `CopyButton` - `text`/`label`/`copiedLabel`/`iconOnly`, built on
  `@anbase/hooks`' `useCopyToClipboard`
- `GoogleIcon` (`src/icons/google.tsx`) - `{ className? }`-only SVG of
  Google's official multi-color "G" mark, vendored from n8n's
  `GoogleOAuth2Api` credential icon (`packages/nodes-base/credentials/icons/Google.svg`
  in `n8n-io/n8n` - the same unmodified path data Google publishes for its
  own OAuth flow). The CLI's `oauth-provider-row` registry item defaults to
  it for provider id `"google"` when the caller supplies no `icon`;
  `lucide-react`'s own `Apple` icon already covers `"apple"`, so no
  `AppleIcon` was added
- `EmptyState`/`ErrorState` - fill their parent (`h-full min-h-48`) rather
  than a fixed height, so they follow the space available; give them
  `h-full` from a container that actually knows the available space (a
  table's empty body, a `Card`). `ErrorState`'s `description` prop takes
  priority over deriving a message from `error` (`error.message` for an
  `Error`, a generic fallback otherwise). `EmptyState`'s `icon` is any
  `ComponentType<{ className?: string }>` (not only a lucide icon), and
  `illustration` (a `ReactNode`: custom SVG, image, snippet) renders in its
  place when given
- `StateRegion` - the piece between `layout("centered")` and state *content*:
  claims the leftover space in a flex-column parent and centers whatever is
  dropped into it - an `EmptyState`, an `ErrorState`, a spinner, an
  onboarding card. Knows nothing about its children, only positions them.
  `maxWidth: "sm" | "md" | "lg" | "none"` (default `"md"`),
  `padding: "none" | "sm" | "md"` (default `"sm"`),
  `align: "center" | "start"` (default `"center"`). This is the **page-scoped**
  shape - fills what's left of the screen - distinct from `EmptyState`'s own
  **card-scoped** shape (dashed border, sits inside a container that already
  has a size); reach for `StateRegion` wrapping a plain `EmptyState` (no
  border) when centering in the remaining space of a page, tab panel, or
  dialog body, not when filling a `Card` or a table's empty body
- `JsonCodeBlock` - read-only JSON viewer: syntax-colored (off `@anbase/ui`'s
  `success`/`info`/`primary`/`muted-foreground` tokens), line-numbered,
  fold/unfold any object or array line, copy-to-clipboard via `CopyButton`.
  Stops rendering past 2000 lines (`maxRenderedLines`, default
  `DEFAULT_JSON_MAX_RENDERED_LINES`) for huge payloads - copy still yields
  the whole document. The line-folding logic
  (`src/lib/json-highlight.ts`: `tokenizeJson`/`jsonLines`) derives depth
  from `JSON.stringify`'s own two-space indentation rather than parsing
  brackets, which only holds because the input is always that exact format.
  Long values are under the caller's control; every option is optional and
  the defaults render exactly what `<JsonCodeBlock value={v} />` always did:

  ```tsx
  import { JsonCodeBlock } from "@anbase/components";

  // Keep lines whole and scroll sideways; shorten long strings under
  // "final" and every message's "content"; click the value to see it whole.
  <JsonCodeBlock
    value={run}
    overflow="scroll"
    truncate={{ maxLength: 120, maxLines: 3, paths: ["final", "messages.*.content"], indicator: "both" }}
    reveal={{ trigger: "click", surface: "popover", maxHeight: "24rem" }}
  />

  // Fill a full-height panel instead of stopping at 32rem: lift the cap and
  // make the root a flex column that takes the parent's leftover space. The
  // scroller then fills it (it gets `min-h-0 flex-1` whenever `maxHeight` is set).
  <div className="flex h-full min-h-0 flex-col">
    <JsonCodeBlock value={run} maxHeight="none" className="flex min-h-0 flex-1 flex-col" />
  </div>

  // Edge-to-edge inside a card: square corners, no padding, copy button in the corner.
  <JsonCodeBlock
    value={run}
    rounded="none"
    scrollerClassName="p-0"
    footerClassName="px-0"
    copyButtonClassName="top-0 right-0"
  />

  // Cap at 24rem inside a flex column without stretching to fill it.
  <JsonCodeBlock value={run} maxHeight="24rem" fill={false} />
  ```

  | Prop | Type | Default | Effect |
  |---|---|---|---|
  | `maxHeight` | CSS length string | unset = `32rem` (`DEFAULT_JSON_MAX_HEIGHT`) | Tallest the scroller grows before it scrolls, applied as an inline `max-height`. Unless `fill={false}`, any value (`"24rem"`, `"none"`) also gives the scroller `min-h-0 flex-1`, so with `"none"` and a flex-column root (`className="flex min-h-0 flex-1 flex-col"`) it fills the parent and scrolls inside it. Passing `"32rem"` is not the same as leaving it unset: it switches to the inline style, plus the fill classes unless `fill={false}` |
  | `fill` | `boolean` | `maxHeight !== undefined` | Adds `min-h-0 flex-1` to the scroller so it takes a flex column root's leftover space. `false` with a `maxHeight` caps without filling (the scroller gets only the inline `max-height`); `true` without `maxHeight` fills and keeps the `32rem` class cap. Cap and fill are separate: `maxHeight` is how tall at most, `fill` is whether it stretches |
  | `rounded` | `Rounded` (`ROUNDED_STEPS`: none/sm/md/lg/xl/2xl/3xl/4xl/full) | `"lg"` (`DEFAULT_JSON_ROUNDED`) | Root corner radius on the shared `--radius` scale, same axis as `Card`'s `rounded` |
  | `scrollerClassName` | `string` | - | Merged through `cn` onto the scrolling element, whose default classes are `max-h-[32rem] overflow-auto p-3` (cap/fill classes per above). `p-0`/`p-2` replaces the padding; also the place for scrollbar or background classes |
  | `footerClassName` | `string` | - | Merged through `cn` onto the footer shown past `maxRenderedLines` (default `border-border border-t px-3 py-2 text-muted-foreground`), e.g. `px-0` to match a `p-0` scroller |
  | `copyButtonClassName` | `string` | - | Merged through `cn` onto the copy button (default position `absolute top-2 right-2`), e.g. `top-0 right-0` to sit in the corner of a `p-0` block |
  | `maxRenderedLines` | `number` | `2000` (`DEFAULT_JSON_MAX_RENDERED_LINES`) | Rows drawn before the rest is cut behind the `labels.moreLines` footer; copy still yields everything. Rounded down and never below `0`; `Infinity` draws every line with no footer; `NaN` falls back to the default. Lower it for many blocks on one page, raise it when rows are cheap |
  | `className`, `...props` | `ComponentProps<"div">` (minus `children`) | - | `className` merges onto the root through `cn`; every other prop (`id`, `data-*`, `aria-*`, `role`, `style`, handlers, `ref`) lands on the root `<div>`. The root has no role, so an `aria-label` needs one too (`role="region" aria-label="Payload"`) or screen readers ignore it |
  | `overflow` | `JsonOverflowMode` (`JSON_OVERFLOW_MODES`: `wrap`/`scroll`) | `"wrap"` (`DEFAULT_JSON_OVERFLOW`) | `wrap` breaks long lines inside the block; `scroll` keeps every line whole (`whitespace-pre`) and sizes the grid to its widest line (at least the full width) inside the block's existing scroller |
  | `truncate` | `JsonTruncateOptions \| false` | `false` | Shortens long **string** values in place; numbers, keys and structure are never shortened |
  | `truncate.maxLength` | `number` | unset | Keep at most this many characters of the decoded string (code points - an emoji is never split) |
  | `truncate.maxLines` | `number` | unset | Keep at most this many lines of a multi-line string (counted on real newlines, shown escaped as `\n`). With both limits, lines apply first. With neither, nothing is shortened |
  | `truncate.paths` | `string[]` | unset = every string | Only strings at these paths: dot-separated keys, array indexes as numbers (`items.0.name`), `*` = exactly one key or index (`messages.*.content`). The root value's path is `""` |
  | `truncate.indicator` | `JsonTruncateIndicator` (`JSON_TRUNCATE_INDICATORS`: `ellipsis`/`icon`/`both`) | `"ellipsis"` | `ellipsis` puts `…` before the closing quote; `icon` draws an info icon after the value (no `…`); `both` draws both |
  | `truncate.icon` | `ReactNode` | lucide `Info` | Replaces the icon of `icon`/`both` (always `aria-hidden`) |
  | `reveal` | `JsonRevealOptions` | see below (`DEFAULT_JSON_REVEAL`) | How a shortened value is shown whole. Read only when `truncate` is set |
  | `reveal.trigger` | `JsonRevealTrigger` (`JSON_REVEAL_TRIGGERS`: `hover`/`click`/`none`) | `"hover"` | `hover`: opens on pointer hover and on keyboard focus, `Escape` closes. `click`: opens on click/`Enter`/`Space`, `Escape` or an outside click closes. `none`: shortened with no way to reveal (the block copy button still has everything) |
  | `reveal.surface` | `JsonRevealSurface` (`JSON_REVEAL_SURFACES`: `tooltip`/`popover`/`inline`) | `"tooltip"` | `tooltip`: compact bubble (hover = a real `role="tooltip"`; click = a compact popover, the toggletip pattern). `popover`: a wider card that can hold controls. With `hover` it peeks on pointer hover (after `delay`) and on keyboard focus without taking focus; a press (click, `Enter`, `Space`) pins it open and moves focus to its first control (the copy button), `Escape` closes and returns focus to the value. With `click` it is a plain popover. `inline`: expands the value in its row with a "Show less" control; always a click disclosure (`aria-expanded`), whatever `trigger` says, except `none` |
  | `reveal.delay` | `number` (ms) | `700` | Hover open delay for the tooltip and the hover popover |
| `reveal.closeDelay` | `number` (ms) | `300` | How long the hover popover stays open after the pointer leaves the value and the popover |
  | `reveal.maxHeight` | CSS length string | `"20rem"` | Tallest the tooltip/popover value grows before it scrolls (applied as an inline style) |
  | `reveal.copyValue` | `boolean` | `true` | A "Copy value" button for the decoded value in the popover, click-opened tooltip and inline surfaces. Never in a hover tooltip: tooltip content must not be interactive |
  | `reveal.renderValue` | `(value: string, path: string) => ReactNode` | plain text | Draw the full value yourself (markdown, a diff, a link); `value` is the decoded string, `path` the dotted path |
  | `reveal.className` | `string` | - | Merged onto the tooltip/popover content (e.g. a wider `max-w-*`) |
  | `labels` | `Partial<JsonCodeBlockLabels>` | `DEFAULT_JSON_CODE_BLOCK_LABELS` | Strings: `copy` ("Copy JSON"), `copied` (unset = `CopyButton`'s own "Copied"), `reveal` ("Show full value"), `collapse` ("Show less"), `copyValue` ("Copy value"). Functions: `expandLine(n)` ("Expand line n"), `collapseLine(n)` ("Collapse line n"), `moreLines(hidden)` ("hidden more lines - use copy to take the whole payload", the footer past the `maxRenderedLines` cap). Each key falls back separately |

  Behaviour worth knowing: the block's copy button always copies the whole
  untruncated document; the reveal control is a real `<button>` wrapping the
  shortened text, whose accessible name is the visible text plus
  `labels.reveal` (e.g. `"abc…" Show full value`), so query it with a regex;
  the inline surface moves focus to "Show less" on expand and back to the
  value on collapse; which values are expanded inline is local state of the
  block, like line folding. Truncation is display-only - it never touches
  `value`
- `Page` - full-height page shell (`flex h-full flex-col`): an optional
  `PageHeader` then a `flex-1 min-h-0 overflow-auto` content area,
  `centered` to center a single form/empty-state in the remaining space
- `PageHeader` - larger stacked header (icon + title + description, actions
  right-aligned) for a list/index page
- `CompactPageHeader` - single-row, low-chrome header for a detail page:
  optional `back` link, `title`, `meta` entries pipe-separated, right-aligned
  `trailing`, `sticky` pins it to the nearest scroll container with a
  backdrop-blurred background. `size` (`COMPACT_PAGE_HEADER_SIZES`:
  default/comfortable - `comfortable` lets a long title or meta list wrap
  instead of clipping to one row) and `titleAs` (`HEADER_TITLE_ELEMENTS`:
  h1/h2/h3/span, default `h1`). Pair with `PageHeader` for list pages
- `IntroHeader` - `eyebrow` (mono uppercase, `text-primary-text`) over a
  `title` and optional `description`; `titleAs` as above, default `h1`
- `NavGroupLabel` - a nav group heading: `label`, optional `count`
  (tabular) and right-aligned `trailing` slot (an action button, a menu)
- Display atoms, all tiny and composable rather than one do-everything
  component: `DateDisplay` (relative time via `Intl.RelativeTimeFormat`,
  no date library), `DurationDisplay` (`seconds` -> `"1m 30s"`),
  `TextDisplay` (icon + text + optional subtext, `mono`), `SectionHeader`
  (optional icon + title + action), `DetailRow` (optional icon + label +
  children, a shaded row), `InfoField` (uppercase tracking-wide label over a
  value, div-based), `ReadOnlyField` (the same label/value pair,
  `dl`/`dt`/`dd`-based instead - pick whichever semantic shape fits the
  surrounding markup)
- Named text atoms, used instead of a generic `Text role=...` component so
  each call site says what it is: `MetaText` (mono muted `text-xs`
  tabular-nums span), `RowTitle` (`min-w-0 flex-1 truncate font-medium`
  span), `InlineCode` (a styled `<code>`)
- `StatusDot` - `tone` is any CSS colour, set as an inline background;
  `size` sm/md (`STATUS_DOT_SIZES`). Decorative (`aria-hidden`) unless
  `label` is given, then it is `role="img"` with that name
- `ExternalLink` - an anchor that always opens a new tab: `target` and
  `rel="noreferrer noopener"` are forced (not in its props), a leading icon
  (overridable via `icon`), and an sr-only `newTabHint` (default
  `"(opens in new tab)"`, `DEFAULT_NEW_TAB_HINT`). Forwards its ref, so it works under
  `Button asChild`
- `IconTile` - a small rounded square holding an icon: `icon` component,
  `size` sm/md, `tone` (classes that replace the muted default), `dashed`
- `DetailGrid` - a label/value grid: `columns` 2/3/4/`"responsive"`
  (2 then 4 from `md`), `density` default/compact
- `Timeline`/`TimelineItem` - an `<ol>` event list. Each item takes a
  `glyph` component, `tone` (classes for the glyph disc, default muted),
  `spin` (animates the glyph, off under `motion-reduce`), `title`, `badge`,
  `at` (right-aligned) and `note`. The connector line hides on the last item
- `ContentSurface` - the bordered mono surface under code views: `tone`
  default (`bg-card`) / muted (`bg-muted/30`), `maxHeight` (inline style,
  scrolls past it), `wrap`. Its border is `--border-width` wide (a 0.5px
  hairline by default; earlier releases drew a fixed 1px)
- `CodeBlock` - `code` on a `ContentSurface`: optional `filename` header
  holding the copy button, `showCopy` (default `true`, a `CopyButton`),
  `copyLabel` (the button's accessible name, default "Copy code",
  `DEFAULT_CODE_BLOCK_COPY_LABEL`), `maxHeight`, `wrap`, `headerClassName`
  (merged through `cn` onto the filename header,
  `data-slot="code-block-header"`). `className` and every other `div` prop
  (`id`, `data-*`, `aria-*`) land on the root.
  `language` only sets `data-language` on the `<code>`; there is no
  highlighter. The outer border and the filename header's rule follow
  `--border-width` like every other component border (a 0.5px hairline by
  default; earlier releases drew a fixed 1px). Set `--border-width: 1px` for
  the old weight everywhere, or on one block
  `className="border-[length:1px]" headerClassName="border-b-[length:1px]"`
  (the second only matters with a `filename`)
- `JsonEditor` - an editable, syntax-coloured JSON textarea (a
  transparent textarea over a highlighted `<pre>`, sharing `tokenizeJson`
  with `JsonCodeBlock`): `value`, `onChange`, `readOnly`, `invalid`,
  `minRows` (default 6), `aria-label`. Without `onChange` it is read-only.
  It does not parse or validate; set `invalid` yourself
- `wordDiff(before, after)` and `DiffText` - a single-hunk word diff (shared
  prefix and suffix are `same`, the middle is one `del` and one `add`,
  `DIFF_PART_TYPES`), and its inline rendering as `<del>`/`<ins>`. Not a
  general diff: two separate edits in one string come out as one hunk
- `KeyValueEditor` - inline key/value list editor for metadata/headers;
  UI-only, the caller owns the array via `entries`/`onChange`. Row keys come
  from a ref-backed counter, not the array index or the entry itself - an
  entry has no id field and an empty key (common mid-edit) makes
  index-as-key unsafe once a row is removed. `secret` masks every value
  (`type="password"`, `autoComplete="new-password"`, since browsers ignore
  `off` on a password input; keys get `autoComplete="off"`). Inputs are
  labelled `"Entry N key"`/`"Entry N value"` by default (they used to have
  only a placeholder, so a test querying by the name `"Key"` no longer
  matches); `rowAriaLabel(row, index)` replaces the `"Entry N"` part and
  also renames the remove button to `"Remove <label>"`, which otherwise stays
  `"Remove entry"`
- `Meter` - a labeled proportional bar row (`fraction` clamped to `[0, 1]`,
  fill defaults to `--primary`, `color` overrides it per-series)
- `StatTileGrid` - a row of KPI tiles from `tiles: StatTile[]`
  (`{ key, label, value, sub?, tone?, trend?, active? }`, `trend` from
  `STAT_TRENDS`: up/down, an arrow plus sr-only "Trending up/down"),
  `columns` (default 4, 2 below `md`). `tone` draws a `StatusDot` and colours
  the active ring. With `onSelect(key)` each tile is a `button` with
  `aria-pressed`; without it the tiles are plain divs
- `Toolbar` - a `shrink-0` bar with a bottom border: `children` on the left,
  `actions` pushed right. Deliberately not `role="toolbar"`, which promises
  arrow-key navigation it does not implement
- `FilterTrigger` - an outline `sm` `Button` for a filter popover/menu
  trigger: `open` (required; sets `data-state`/`aria-expanded` and rotates
  the chevron), `value`, optional `keyLabel`, `dot` (a `StatusDot` tone),
  `icon`, `meta`, `chevron`. It has no toggle handler of its own; put it
  under a Radix trigger with `asChild`, whose injected `data-state`/
  `aria-expanded` win over the `open` fallback
- `SplitLayout` - list/detail panes: `list`, `detail`, `listWidth`
  sm/md/lg (`SPLIT_LIST_WIDTHS`, default `DEFAULT_SPLIT_LIST_WIDTH` = `md`,
  shared with `ResizableSplitLayout`), `stackBelow` none/sm/md/lg
  (`SPLIT_STACK_BREAKPOINTS`, stacks the panes vertically below that
  breakpoint). Claims leftover space with `flex-1 min-h-0` like
  `StateRegion`, never a height of its own; each pane scrolls independently.
  For user-resizable panes use `ResizableSplitLayout` from the `/resizable`
  subpath instead
- `SelectableRow` (`selected`, `onClick`, `title`, `trailing`, `meta`) and
  `SelectableTile` (`selected`, `onClick`, `children`, `accentSide`
  left/top from `ACCENT_SIDES`) - buttons for picking the item that drives a
  detail view. Selected sets `aria-current="true"` (not `aria-pressed`:
  re-clicking does not unselect) and `data-selected`; the 2px accent bar
  changes colour, never width, so content does not shift; the focus ring is
  inset so a scroll pane does not clip it
- `ExpandableRow` - a controlled `Collapsible` row: `open`,
  `onOpenChange`, `header`, `children`, `disabled` (hides the chevron).
  `header` renders inside the trigger `<button>`, so keep it phrasing
  content (no block elements, no nested buttons)
- `AppShell` - the topbar+sidebar+content console shape: `brand`/`breadcrumb`/
  `actions`/`sidebarFooter`/`sectionNav` slots, `primaryNav: NavGroup[]`,
  `activeHref?: string` (your own router's current path - the shell longest-
  prefix-matches it against `primaryNav`, it never calls `usePathname()`
  itself), `defaultSidebarOpen`/`defaultIsMobile` (thread straight to
  `SidebarProvider`'s own props - resolve the cookie/UA hint server-side
  yourself), `variant: SidebarVariant` (`"sidebar" | "inset"`, reuses
  `Sidebar`'s own variant type rather than a second one), `linkComponent`
  (see `LinkComponent` below), `sidebarProviderProps` (see "AppShell's
  sidebar options" below). One composition,
  no variant catalogue - a different arrangement composes `Sidebar`'s
  compound API directly instead of a second shell. Each nav row is
  `h-(--control-height-sm)` (2rem at normal density, density-scaled; it was
  a literal `h-8`) and renders `NavItem.icon` in `SidebarMenuButton`'s
  decorative `icon` slot, so a row's accessible name is its label alone

  **AppShell's sidebar options.** `sidebarProviderProps`
  (`AppShellSidebarProviderProps`, every `SidebarProviderProps` key but
  `children`) is spread onto the shell's `SidebarProvider`, so every
  provider option reaches it, including ones added later. The named
  `variant`, `defaultSidebarOpen` and `defaultIsMobile` props are shorthands
  and win over the same key here.

  | Key | Default in `AppShell` | Effect |
  |---|---|---|
  | `railLabel` | `"hidden"` | `"below"` stacks each rail item's icon over its label (raise `--sidebar-width-icon` for it) |
  | `open` / `onOpenChange` | unset (uncontrolled, writes the cookie) | Controlled desktop state; `open={false}` locks the icon rail. See "Controlled open" |
  | `collapsible` | `"icon"` | `"offcanvas"` or `"none"` instead of the icon rail |
  | `variant`, `defaultOpen`, `defaultIsMobile` | from the named props | Used when the named prop is unset |
  | `className` | - | Merged after the shell's `min-w-0 flex-1 bg-sidebar` on the provider root |
  | any `<div>` attribute | - | `id`, `data-*`, `style`, handlers on the provider root |

  ```tsx
  <AppShell
    brand={<Logo />}
    primaryNav={nav}
    activeHref={pathname}
    linkComponent={Link}
    variant="inset"
    sidebarProviderProps={{ railLabel: "below", open: false }}
  >
    {children}
  </AppShell>
  ```

  **The panel and the content column.** `APP_SHELL_DEFAULTS`
  (`{ collapsible: "icon", variant: "sidebar" }`) holds the shell's defaults.

  | Prop | Type | Default | Effect |
  |---|---|---|---|
  | `mainProps` | `AppShellMainProps` (`HTMLAttributes<HTMLElement>`) | unset | Spread onto the content panel's `<main>`; `className` merges last, so `bg-muted` replaces `bg-background` |
  | `contentClassName` | `string` | unset | Merged onto the centred column inside the panel (`mx-auto flex min-h-full w-full max-w-6xl flex-col gap-4 p-4 md:p-6`), e.g. `max-w-none p-0` for a full-width canvas |

  **The inset panel.** `variant="inset"` renders the content panel through
  `SidebarInset` (with `raiseOnMobile`) and passes the variant to the
  provider. Inside the shell the `--sidebar-inset-*` tokens are set from
  `--app-shell-inset-*` ones, whose defaults reproduce the shell's original
  panel, so it looks exactly as before: a spacing-2 margin on every side
  including the sidebar's, the `rounded-xl` radius, a `--border-width`
  border in `--border`, no shadow, the sidebar's divider kept, and the panel
  kept on phones. Restyle it with those tokens:

  | Token (`@anbase/ui`) | Default | Feeds |
  |---|---|---|
  | `--app-shell-inset-gap` | `calc(var(--spacing) * 2)` | `--sidebar-inset-gap` (top, bottom, far side) |
  | `--app-shell-inset-start-gap` | `calc(var(--spacing) * 2)` | `--sidebar-inset-start-gap` (sidebar side) |
  | `--app-shell-inset-radius` | `calc(var(--radius) * 1.4)` | `--sidebar-inset-radius` |
  | `--app-shell-inset-shadow` | `0 0 #0000` | `--sidebar-inset-shadow` |
  | `--app-shell-inset-ring-width` | `0px` | `--sidebar-inset-ring-width` |
  | `--app-shell-inset-border-width` | `var(--border-width)` | `--sidebar-inset-border-width` |
  | `--app-shell-inset-border-color` | `var(--border)` | `--sidebar-inset-border-color` |
  | `--app-shell-inset-divider-width` | `var(--border-width)` | `--sidebar-inset-divider-width` |

  ```css
  /* The shadcn-style panel: no gap or divider on the sidebar's side, a ring, a shadow. */
  :root {
    --app-shell-inset-start-gap: 0px;
    --app-shell-inset-divider-width: 0px;
    --app-shell-inset-border-width: 0px;
    --app-shell-inset-ring-width: var(--border-width);
    --app-shell-inset-shadow: var(--sidebar-inset-shadow);
  }
  ```

  The look is unchanged, but the markup under `variant="inset"` is not, so
  a selector or test on the old classes breaks: the panel `<main>` now has
  `data-slot="sidebar-inset"` and `data-variant="inset"` and token classes
  instead of `m-2 rounded-xl border-...`; the sidebar has
  `data-variant="inset"` and its divider class is
  `border-r-(length:--sidebar-inset-divider-width)`; the provider root
  carries the token mappings. Select on `data-slot` rather than the class
  list. The default `variant="sidebar"` renders byte for byte as before
- `SectionTabs` - a horizontal sub-nav bar for one specific section (not the
  primary nav): `nav: SectionNav` (`{ title, groups }`, same `NavGroup`/
  `NavItem` shape as `AppShell`), `activeHref?: string`, same longest-
  prefix-match rule. Render it as your own path-aware client component
  passed into `AppShell`'s `sectionNav` slot - the shell is rendered above
  the section layouts that know which section is active, so it can't resolve
  that itself. Also takes `linkComponent`, `variant` (`SECTION_TABS_VARIANTS`,
  the same array as `TAB_LOOKS`: `line` default - the bordered sub-nav strip
  with an underline under the active tab; `pill` - the same `--tabs-*` track
  as `Tabs`' `pill`) and
  `rounded` (rounds the pill track and each tab; on `line` only the tabs).
  Each tab renders the item's `icon`, label and `badge`. `SectionTabsProps`
  extends `Omit<ComponentProps<"nav">, "children">`: every other prop spreads
  onto the `<nav>`, and `className` merges last. The `line` bar and its
  active underline read the `--section-tabs-*` tokens (see `anbase-ui`),
  including each tab's horizontal padding
  (`--section-tabs-item-padding-x`) and the underline's radius
  (`--section-tabs-indicator-radius`)
- `LinkComponent` - the seam for a router's client-side link on
  `AppShell`/`SectionTabs` (default: a plain `<a>`). Its props are
  `href`, `className?`, `aria-current?`, `onClick?`, `children`; it must
  render an anchor and pass every prop through (the shape `next/link` and
  react-router's `Link` are meant to fill). In `AppShell` it renders under `SidebarMenuButton
  asChild`, so it receives `data-active` and the ref. A nav tap on mobile
  closes the sheet via `setOpenMobile(false)`
- `NavItem { href, label, icon?, disabled?, badge? }` - `disabled` renders a
  non-interactive row; `badge` (a `ReactNode`, e.g. a count or a `Badge`
  reading "Soon") renders trailing the label, enabled or not (hidden on
  the `AppShell` icon rail). No copy of any kind is built in - supply your
  own `badge` node for a "coming soon" state instead of expecting one

### Field and InputGroup - layout primitives, not a Form* replacement

Ported from shadcn's current `field`/`input-group` registry items (checked
against `shadcn-ui/ui` - both exist and ship alongside the older
`form` item, not superseded by it; shadcn's own React Hook Form guide now
builds on `<Controller>` + `<Field>` directly rather than the
`FormItem`/`FormControl` chain). `@anbase/forms`' existing `FormField`/
`FormItem`/`FormControl`/`FormLabel`/`FormMessage` stack still matches
shadcn's current `form` item byte-for-byte in shape and is **not**
deprecated - `Field` is a second, framework-agnostic composition layer, not
a migration target. Use whichever fits the call site; don't rewrite existing
`Form*` usage to `Field` as a drive-by.

- `FieldSet`/`FieldLegend`/`FieldGroup`/`Field`/`FieldContent`/`FieldLabel`/
  `FieldTitle`/`FieldDescription`/`FieldSeparator`/`FieldError` - pure layout,
  no react-hook-form dependency at all. `Field`'s `orientation`
  (`"vertical" | "horizontal" | "responsive"`) and the `data-slot` attributes
  every part carries are load-bearing for the `has-[data-slot=...]` CSS
  selectors that drive spacing/borders - this is the one place in
  `@anbase/components` that introduces `data-slot`, deliberately, because the
  compound selectors need it to key off. `FieldGroup` takes `labelWidth`
  (any CSS length, set as `--field-label-width`): every horizontal `Field`
  in the group gives its `FieldLabel` that fixed width so the controls line
  up in one column.
- Wire it to react-hook-form with `<Controller>` directly (shadcn's own
  current recommended shape), not through `@anbase/forms`' `FormField`:
  `<Controller name="email" control={form.control} render={({ field, fieldState }) => (<Field data-invalid={fieldState.invalid}><FieldLabel>Email</FieldLabel><Input {...field} aria-invalid={fieldState.invalid} />{fieldState.invalid && <FieldError errors={[fieldState.error]} />}</Field>)} />`.
- `InputGroup`/`InputGroupAddon`/`InputGroupButton`/`InputGroupText`/
  `InputGroupInput`/`InputGroupTextarea` - one visual control assembled from
  an input/textarea plus leading/trailing addons (icon, button, text) sharing
  one border/focus ring; the inner `Input`/`Textarea` renders with its own
  border and ring stripped (`variant="outline"` overridden transparent) since
  the wrapper owns those states via `has-[[data-slot=input-group-control]:focus-visible]`.
  `InputGroupButton` sizes off `Button`'s own `sm`/`icon` steps rather than
  `xs`/`icon-xs` - both now exist on the shared `CONTROL_SIZES` scale (added
  in 0.12.1), but `InputGroupButton` does not use them.
- Both files use a handful of `role="group"` divs that trip Biome's
  `useSemanticElements` (which suggests `<fieldset>`) - verified against
  shadcn's own current source that `<div role="group">` is correct here
  (`Field`/`InputGroup` each wrap one control plus its decorations, not a
  fieldset-worthy set of independent controls; `FieldSet` already is a real
  `<fieldset>` one level up), so these carry a one-line `biome-ignore` with
  that reasoning rather than a semantic-element swap that would be wrong.

### Theme port + ThemeSwitcher

`src/theme/` - a deliberately React-flavored port (the factory-selected
adapter pattern other packages use doesn't fit JSX composition):
`ThemePort` (`theme`/`setTheme`/`resolvedTheme`/`systemTheme`, `theme` is
`"light" | "dark" | "system"`) + `useThemePort()` + `ThemeProvider`, the sole
adapter on `next-themes` (verified framework-agnostic - no `next` peer
dependency, works outside Next.js too). Always import anbase's own
`ThemeProvider`/`useThemePort`, never `next-themes` directly - that's the
seam that keeps a future library swap a one-file change; no second adapter
exists because none is needed yet.

- `ThemeProvider` defaults `attribute="class"` (matches `@anbase/ui`'s
  `.dark` class selector in `tokens.css`, not a `data-theme` attribute),
  `defaultTheme="system"`, `enableSystem` - all overridable via props.
- `ThemeSwitcher` - a 3-way light/dark/system control built on `ToggleGroup`/
  `ToggleGroupItem` (Sun/Monitor/Moon from `lucide-react`), not raw buttons.
  Renders with nothing selected until mounted (`theme` is `undefined` during
  SSR - next-themes cannot know the saved preference on the server) to avoid
  a hydration mismatch, the same guard next-themes' own docs call out.

#### An existing `next-themes` provider is not a substitute, and the error says so late

`ThemeSwitcher` and anything else calling `useThemePort()` need **this**
package's `ThemeProvider`, not a project's own `next-themes` wrapper. Both are
called `ThemeProvider`, which is the whole trap: a project that already wraps
`next-themes` looks like it has done the right thing.

It has not. `ThemeProvider` renders `NextThemesProvider` around a
`ThemePortBridge` that supplies `ThemePortContext`; a bare `next-themes`
provider supplies the next-themes context and nothing else, so `useThemePort()`
falls through to its guard and throws at render:

```
useThemePort must be used within a ThemeProvider
```

Runtime only - it typechecks and builds fine, so nothing catches it before the
page renders. The fix is to delete the local wrapper and use this one, which
also retires whatever local `THEME_MODES`-shaped constant it carried, since
`THEME_MODES` is exported here.

Peers on `react`, `react-dom`, `lucide-react` and `next-themes` (`^0.4.6`)
(`radix-ui` is `@anbase/primitives`' peer). `next-themes` is a peer, not a
dependency, because its provider and `useTheme` share one React context: with
a private copy inside `@anbase/components`, `ThemeSwitcher` would read a
different context than the app's own `next-themes` provider (the `theme`
module's) and see no theme. Bun installs a missing peer, so `bun add
@anbase/components` brings it in; a project that already has `next-themes`
keeps its own copy, which is then the only one.

### Optional-peer subpaths: toast, chart, input-otp, resizable, markdown

Five components wrap a heavier third-party library, so they live on their
own subpath entries, never the root. Each library is an **optional**
`peerDependency`: install it yourself to use that subpath. The root
`@anbase/components` entry never imports any of them.

| Subpath | Install | Exports |
|---|---|---|
| `@anbase/components/toast` | `sonner` (`^2.0.8`) | `Toaster`, `toast`, `type ExternalToast`, `type ToasterProps` |
| `@anbase/components/chart` | `recharts` (`^3.10.1`) | `ChartContainer`, `ChartConfigProvider`, `ChartTooltip`, `ChartTooltipContent`, `ChartLegend`, `ChartLegendContent`, `type ChartConfig`, `CHART_INDICATORS`, `type ChartIndicator` |
| `@anbase/components/input-otp` | `input-otp` (`^1.5.0`) | `InputOTP`, `InputOTPGroup`, `InputOTPSlot`, `InputOTPSeparator` |
| `@anbase/components/markdown` | `streamdown` (`^2.7.0`) | `Markdown`, `MarkdownLink`, `MarkdownImage`, `MarkdownPlainText` (+ `type MarkdownPlainTextProps`), `DEFAULT_MARKDOWN`, `DEFAULT_MARKDOWN_LABELS`, `MARKDOWN_ANY_ORIGIN`, `MARKDOWN_BLOCK_POLICIES`, `MARKDOWN_DIRECTIONS`, `MARKDOWN_IMAGE_PROTOCOLS`, `MARKDOWN_LINK_TARGETS` and their types, plus `type MarkdownProps`/`MarkdownComponents`/`MarkdownCodeBlockProps`/`MarkdownLinkComponent`/`MarkdownOpenLink`/`MarkdownHealOptions`/`MarkdownLabels`/`MarkdownPluginList`. See "Markdown" below |
| `@anbase/components/resizable` | `react-resizable-panels` (`^4.13.2`) | `ResizablePanelGroup`, `ResizablePanel`, `ResizableHandle`, `ResizableSplitLayout`, `type ResizableSplitLayoutProps`, `RESIZABLE_SPLIT_ORIENTATIONS`, `type ResizableSplitOrientation`, `RESIZABLE_SPLIT_LIST_PERCENT` |

- `Toaster` reads the theme from `ThemePortContext` (this package's
  `ThemeProvider`), never `next-themes` directly; without a `ThemeProvider`
  it falls back to `"system"`. Colours come from the popover tokens.
- `ChartTooltipContent` takes `indicator` from `CHART_INDICATORS`
  (line/dot/dashed, default dot). `ChartConfig` colours become
  `--color-<key>` variables scoped to the container.
- `ChartConfigProvider` (`config`, `children`) supplies the config
  `ChartTooltipContent`/`ChartLegendContent` read, for rendering them outside
  a live chart (a custom legend beside it, a test). `ChartContainer` uses it
  internally; either one must be an ancestor or the content components throw.
- `InputOTPSlot` takes `size` on the shared control scale (default `md`).
  `InputOTPSeparator` is decorative (`aria-hidden`).
- `ResizableHandle` takes `withHandle` to show a grip.
- `ResizableSplitLayout` - the resizable counterpart of `SplitLayout`:
  `list`, `detail`, `listWidth` sm/md/lg (the same `SplitListWidth`) mapped
  to a default list share via `RESIZABLE_SPLIT_LIST_PERCENT` (25/33/50,
  default `DEFAULT_SPLIT_LIST_WIDTH`), or `listDefaultPercent` to set it
  exactly; `defaultLayout` wins over both (e.g. a layout restored from
  storage), and `onLayoutChanged` passes through to the group;
  `listMinSize` (default `"15%"`), `listMaxSize`, `detailMinSize` (default
  `"30%"`), `detailMaxSize` - react-resizable-panels sizes, a bare number is
  pixels and a string is a percentage; `withHandle` (default `false`);
  `orientation` horizontal (default)/vertical; `className`/`listClassName`/
  `detailClassName`/`handleClassName`. `id` sets the group id and gives the
  panels stable ids `${id}-list`/`${id}-detail` (the keys of a saved layout;
  without it they come from `useId()`). To persist, pair it with the
  library's own `useDefaultLayout({ id })` and pass its `defaultLayout` and
  `onLayoutChanged` through. Fills its parent with `flex-1 min-h-0`. No
  `stackBelow`

The CLI's copy-source registry items for these (`sonner`, `chart`,
`input-otp`, `resizable` via `anbase component add`, see the `anbase-cli`
skill) still exist for a project that wants its own local copy to edit.

### Seen through shadcn's tooling

Each `export { ... } from "./<file>"` group of the root entry is also an
import-only item in the `@anbase` shadcn registry that `@anbase/cli` ships
(`button`, `sidebar`, `app-shell`, ...). `shadcn view` on one lists the
group's exports and the import line; adding one copies nothing and installs
nothing, since `anbase add ui` already installed this package. The subpath
entries (`/toast`, `/chart`, `/input-otp`, `/resizable`, `/markdown`) have no
item of their own. File paths, gotchas and the copy-source items: the
`anbase-cli` skill's "Component registry".

## Markdown (`@anbase/components/markdown`)

`Markdown` renders untrusted Markdown - a model's chat reply, a user's
message, a webhook payload - safely, and keeps rendering it well while it is
still streaming in. Reach for it instead of `whitespace-pre-wrap` (which
shows `**` and `#` literally) or a raw `react-markdown`/`Streamdown` (see
Common mistakes). For Markdown you author yourself (docs pages, MDX) use your
docs framework instead; this component is tuned for text you do not control.

```sh
bun add streamdown
```

```tsx
import { Markdown } from "@anbase/components/markdown";

// A streaming assistant reply inside a chat bubble.
<div className="max-w-[min(80%,56ch)] rounded-lg bg-muted px-3 py-2 text-sm">
  <Markdown text={reply.text} streaming={reply.status === "streaming"} />
</div>

// Links only to your own docs, in-app links through your router.
import Link from "next/link";

<Markdown
  text={message.body}
  linkOrigins={["https://docs.example.com"]}
  relativeLinks
  linkComponent={Link}
/>
```

It renders headings, paragraphs, emphasis, lists, task lists, block quotes,
rules, tables, footnotes, inline code and fenced code (through `CodeBlock`,
with its copy button). No syntax highlighting, math or diagrams.

| Prop | Type | Default | Effect |
|---|---|---|---|
| `text` | `string` | required | The Markdown source |
| `streaming` | `boolean` | `false` | The text is still arriving: unfinished syntax is healed (see `heal`), the last block re-renders alone, an open code fence hides its copy button until it closes, and the root gets `aria-busy="true"`. Set it back to `false` when the stream ends |
| `heal` | `false \| MarkdownHealOptions` | `{ linkMode: "text-only" }` | Applies **only while `streaming`**: closes unfinished syntax before parsing (`**bo` renders bold, a half link renders as its text). A finished message renders exactly as typed, so `2 ** 10` keeps its asterisks. Options merge over the default per key (remend's options: `bold`, `italic`, `inlineCode`, `links`, `images`, `linkMode`, ...). `false` never heals |
| `gfm` | `boolean` | `true` | GitHub Flavored Markdown: tables, task lists, strikethrough, autolinks, footnotes |
| `linkProtocols` | `readonly string[]` | `["http", "https", "mailto"]` | Protocols a link may use, any case, with or without the colon (`"https"`, `"https:"`, `"HTTPS"`). Anything else renders as plain text. `[]` blocks every link. `javascript:`, `data:`, `vbscript:` and `file:` are always blocked. Link schemes are matched case-insensitively (`HTTPS://x` works) |
| `linkOrigins` | `readonly string[]` | `["*"]` (`MARKDOWN_ANY_ORIGIN`) | Allowed http(s) link prefixes such as `"https://docs.example.com"`, compared on the parsed origin first (`https://docs.example.com.evil.net` does not match). `"*"` allows any http(s) origin. It restricts http(s) only: a `mailto:` or any other protocol you allow in `linkProtocols` is never checked against it |
| `relativeLinks` | `boolean` | `false` | Allow path-relative links (`/x`, `./x`, `../x`); they render through `linkComponent`, with no `target`, and keep the href exactly as written, so `./x` and `../x` resolve against the current page the way the browser would. Off, they render as text: a model has no idea what your routes are. A protocol-relative link (`//host/x`) and any path a browser would resolve to another host (`/\evil.test`, `/<tab>/evil.test`) is never a link, whatever this says: it renders as blocked text, the same rule `BlockEditor` and `isAllowedHref` apply. Bare `x` is never a link. Write an absolute `https://` URL for another host |
| `linkTarget` | `MarkdownLinkTarget` (`_blank`/`_self`/`_parent`/`_top`) | `"_blank"` | `target` of http(s) links. With `_blank` the link also gets a screen-reader-only `labels.newTabHint`. `mailto:` and other schemes get neither |
| `linkRel` | `string` | `"noopener noreferrer nofollow"` | `rel` of http(s) links, and the `window.open` features of the confirm dialog, matching what the same `rel` does on an anchor: `noopener` unless rel has `opener` without `noopener` or `noreferrer` (either one wins over `opener`), plus `noreferrer` when present. `opener` is an explicit opt-in that lets the opened page navigate your app's tab (reverse tabnabbing); leave it out for model output |
| `linkComponent` | `ComponentType<ComponentProps<"a"> & { href: string }> \| "a"` | `"a"` | Renders in-app links (relative paths and `#fragment` footnote links), so your router handles them without a full reload (`next/link`, react-router's `Link`). It receives every anchor prop and must render an anchor |
| `blockedLinks` | `MarkdownBlockPolicy` (`text-only`/`remove`) | `"text-only"` | A blocked link renders as its text in a `span[data-slot="markdown-blocked"]`, or is removed with its text |
| `imageOrigins` | `readonly string[]` | `[]` (images off) | Allowed image prefixes, same matching as `linkOrigins`; `["*"]` allows any image. Images get `loading="lazy"`, `decoding="async"` and `referrerpolicy="no-referrer"` |
| `imageProtocols` | `readonly string[]` | `["http", "https"]` (`MARKDOWN_IMAGE_PROTOCOLS`) | Schemes an image may use. `data:` is always removed from it, and a `data:` image is blocked by the allow-list step as well, so listing it never renders one |
| `blockedImages` | `MarkdownBlockPolicy` | `"text-only"` | A blocked image renders as its alt text, or is removed |
| `confirmExternalLinks` | `boolean` | `false` | Clicking (or middle-clicking) an http(s) link opens a `ConfirmDialog` showing the URL first; confirming calls `onOpenLink` |
| `onExternalLink` | `(url: string) => void` | - | Takes over an http(s) link click and middle-click instead of navigating (your own dialog, analytics, an in-app browser). Replaces `confirmExternalLinks`' dialog when both are set |
| `onOpenLink` | `(url, target) => void` | `window.open(url, target, features from linkRel)` | How the confirm dialog opens the URL |
| `components` | `MarkdownComponents` | anbase's element map | Per-element override, merged over the defaults: `{ strong: MyStrong }` changes only `strong`. `code` is the fenced-block renderer, `inlineCode` the inline one. A replaced `a`/`img` gets the already-checked `href`/`src`; to decorate rather than rebuild, wrap the exported `MarkdownLink`/`MarkdownImage` |
| `codeBlockProps` | `Partial<CodeBlockProps>` minus `code`/`language`/`copyLabel` | `{}` | Passed to every fenced block's `CodeBlock`: `maxHeight`, `wrap`, `showCopy`, `filename`, `className`, ... The copy button's name comes only from `labels.copyCode` |
| `remarkPlugins` / `rehypePlugins` | `MarkdownPluginList` | `[]` | Appended after the built-in remark plugins, and **before** the sanitize and allow-list steps, which always run last: a plugin cannot add a script, an event handler, a `javascript:` link or a disallowed origin. Options may hold functions and RegExps; keep them stable across renders (see Streaming) |
| `headingOffset` | `number` | `0` | Shift heading levels down (`2` renders `#` as `h3`), clamped at `h6`, so a reply does not add page-level `h1`s. Sizes follow the rendered level |
| `dir` | `MarkdownDirection` (`auto`/`ltr`/`rtl`) | `"auto"` | `auto` detects direction per block (Arabic and English paragraphs in one reply each get their own). The detected value is written out as `dir="ltr"` or `dir="rtl"` on each block's `data-prose-block` wrapper, computed in linear time; the plain-text fallback uses the same rule per paragraph. `ltr`/`rtl` are set on streamdown's inner root and every block; under `auto` that root has no `dir`, and the `data-prose` root never does. Code stays LTR in every mode: code blocks start at the left edge and scroll from their start, and inline code is an isolated LTR run, so `foo();` keeps its punctuation in an Arabic sentence. Change it with the `--prose-pre-direction` / `--prose-code-direction` tokens (see `anbase-ui`), or per call with `codeBlockProps={{ className: "[direction:rtl]" }}` |
| `idPrefix` | `string` | `"user-content-<instance>-"` | Prefix on every generated id (footnotes), so text cannot clobber a page global; in-page links follow it. The default is unique per instance, so two messages with `[^1]` never share an id. `""` throws: an empty prefix turns id clobbering off |
| `labels` | `Partial<MarkdownLabels>` | `DEFAULT_MARKDOWN_LABELS` | Every visible or announced string, each key falling back separately: `copyCode` ("Copy code"), `newTabHint` ("(opens in new tab)"), `confirmTitle` ("Open external link?"), `confirmDescription(url)` (the URL), `confirmOpen` ("Open link"), `confirmCancel` ("Cancel"), `footnotes` ("Footnotes"), `footnoteBack` ("Back to reference"), `table(index)` ("Table 1", "Table 2", ...: the name of each table's scroll region, so several tables in one reply are distinct landmarks; `index` is 1-based in document order within one `Markdown`, and a table keeps its number while the reply streams) |
| `limits` | `Partial<MarkdownLimits> \| false` | `DEFAULT_MARKDOWN_LIMITS` (`DEFAULT_MARKDOWN.limits`) | Text past any limit is never handed to the Markdown parser: it renders as plain text (see "Hostile size and shape"). Keys merge one by one over the defaults: `maxLength` (200,000 characters), `maxNesting` (64: the containers one line opens, each `>`, list marker and two columns of indentation, and the emphasis spans one paragraph could have open at once), `maxInlineCost` (100,000,000: the sum over paragraphs of inline syntax characters times paragraph length), `maxListItemCost` (10,000,000: for every line of a paragraph inside a list item, that paragraph's length so far in characters, ten times over once it passes 8,000 characters; plus, for every line with fewer `>` than the line before it and no blank line between, the open quote's length times its deepest level), `maxBlocks` (5,000: paragraphs, headings, rules, code blocks, HTML blocks, tables and table rows (also inside quotes and list items), list items and each quote or list a line opens), `maxTableCells` (25,000: every table's header cells plus, for each row, the header's cell count, however few cells the row writes, summed over the document, tables in quotes and list items included). `Infinity` turns one limit off; `false` turns the check off entirely |
| `renderFallback` | `(text: string) => ReactNode` | plain paragraphs (`MarkdownPlainText`) | What an over-limit text renders as, inside the `data-prose` root. Returned as is, so returning `null` renders nothing |
| `className`, `...props` | `ComponentProps<"div">` minus `children`/`dir` | - | Onto the root `<div data-prose>`. Your own `aria-busy` wins over the one `streaming` sets; `data-prose` is always set |

Also exported: `MarkdownLink`, `MarkdownImage` (the default `a`/`img`
renderers, for wrapping), `MarkdownPlainText` (the default
`renderFallback`), and the types `MarkdownProps`,
`MarkdownComponents`, `MarkdownCodeBlockProps`, `MarkdownLinkComponent`,
`MarkdownOpenLink`, `MarkdownHealOptions`, `MarkdownLabels`,
`MarkdownPluginList`.

**Security model.** Three layers, all on by default. Layers 2 and 3 cannot be
removed by a prop or a plugin; layer 1 holds unless you add `rehype-raw`
yourself:

1. Raw HTML renders as text: `<script>`, `<img onerror>` and `<b>` show as
   the literal text the author typed, including HTML a remark plugin emits.
   Adding `rehype-raw` to `rehypePlugins` turns HTML parsing back on (see
   Gotchas); the sanitize and allow-list steps below still run last either
   way.
2. A GitHub-style sanitize step (allowed elements and attributes, link
   protocols from `linkProtocols`, image protocols from `imageProtocols`,
   every id prefixed with `idPrefix`), then an origin allow-list step
   (`linkOrigins`, `imageOrigins`; dangerous protocols always blocked). Both
   run after your `rehypePlugins`.
3. A final URL check on the rendered `href`/`src` that enforces
   `linkProtocols`, `imageProtocols` and `relativeLinks` again.

http(s) links always get `rel` and `target` from the props above, whatever the
source said. The defaults render text and links; images need an explicit
`imageOrigins`.

**Hostile size and shape.** The figures in this paragraph were measured with
streamdown 2.6, which ran marked's full lexer on every block. streamdown 2.7
runs only marked's block lexer to split the reply (the 199,000-character
`![a](` input below splits in about 35 ms), but `@anbase/block-editor`'s
`fromMarkdown` still runs the full lexer and shares these limits, and
micromark's render cost per block and per cell is unchanged. marked's full
lexer takes seconds on some inputs well under a megabyte: 199,000 characters of repeated `![a](`
took 23 s, `[](` 19 s, `a_a_a` 12 s, `http` 6 s, and one paragraph of about
87,000 or more single-character lines hangs Safari's regex engine. Inside a
list item it re-reads the paragraph on every line: 20,000 characters of one
item's lazy lines (`1. a` then `a`, `a`, ...) took 18 s to render, and a
quoted list continued by unquoted lines (`> - a` / `b`, repeated) 8 s; two
levels of quote with such lines overflow the call stack. Rendering itself
costs about 0.12 ms per block, so 66,000 short paragraphs took 7 s.
A table row costs its header's width, not its own: marked pads every row to
the header's cell count, so 10 KB of a 1,000-column header over 2,000 rows of
`|1` took 20 s to render, and the same shape in a blockquote (`> ` on every
line) 9.6 s. Rendering costs about 3 to 10 µs per body cell and 25 µs (Bun)
to 40 µs (Node) per header cell.
`Markdown` scans the text in one linear pass first (a few milliseconds at
200,000 characters) and renders anything over `limits` as plain text: one
`<p>` per blank-line-separated block, `whitespace-pre-wrap` so line breaks
and spaces survive, every character escaped, and each paragraph gets the
direction its rendered block would get (see `dir`), so a reply crossing a
limit mid-stream keeps its direction. The one exception is a rendered block
that spans a blank line (a list or code block with an empty line inside):
it gets one direction, while the fallback detects each of its paragraphs
separately. No
link, image, heading or emphasis can come out of it. A paragraph of more than
50,000 lines is always plain text, even with every key at `Infinity`; only
`limits={false}` skips the scan. At the defaults the slowest input that still
passes lexes in under 0.4 s (Bun and Node) and renders in about 0.7 s in Bun
and 1.1 s in Node end to end (a 25,000-cell table header, the `maxTableCells`
edge; 5,000 short paragraphs, the `maxBlocks` edge, take 0.63 s and 0.69 s; a
plain 200,000-character reply takes about 0.07 s). While streaming,
the check reads only the lines added since the last render (about 6 µs per
20-character delta on multi-line text; a single 200,000-character line costs
about 1 ms per delta, against about 100 ms for streamdown's own render of
it). LF, CRLF and lone CR all end a line, and a CRLF split across two deltas
is still read as one break. A reply that crosses a limit mid-stream switches
to plain text and stays there as it grows.

The emphasis count is an upper bound on how many bold, italic and
strikethrough spans marked (streamdown's block splitter and the editor) or
micromark (streamdown's renderer) can have open at once. Each delimiter
character that can open counts one level (`**` two, `***` three: one `**`
run can open two nested spans), a closer that can only close takes its
characters back off, and a run that can both open and close is never taken
back. So ordinary emphasis never adds up: a paragraph with hundreds of
`**term**,` or `*word*` spans renders as Markdown. A `*` run straight
after another `*`, `_` or `~` (as in `_x_**y**`) may also close in
micromark, so CommonMark's "multiple of 3" rule can stop a later closer
from using it: such a closer takes back only what it can still close, and
a run of three or more `*` there is never taken back. Closers stop counting from
the first character that may start something hiding them (`[`, `<`, `\`, `$`,
`@`, `www.`, `http:`, `https:`, `ftp:`) to the end of that paragraph, so a
paragraph with a link and more than 64 delimiter characters that open (32
`**bold**` spans, 64 `*italic*`) renders as plain text. A code span is
skipped, and counting resumes after it, only when it opens and closes on one
line with no `|` inside (a table splits its cells first), closed by a
backtick run of the same length with none of those characters and no backtick
run of another length inside it; so ``**term** `code` `` repeated stays
Markdown. Any other code span (unclosed, spanning lines, holding a `|`, `[`,
`<`, `\` or an uneven backtick run) hides closers to the paragraph's end like
the characters above. Table rows count each line on
its own; a row may start with bold, inline code or a dash (`**key** | value`),
and only a line either parser reads as a new block (a list marker followed by
a space, a rule, a heading, a quote, a fence, indented code or HTML) ends the
table. A custom `remarkPlugins` syntax that can hide a closer is not
known to the scan; keep `limits.maxNesting` lower if you add one. A code
fence on the last line with no line break after it does not interrupt a
paragraph in marked, so it is counted as paragraph text until its line ends.

Direction detection is linear too: with `dir="auto"` each block's
direction is computed by `Markdown` itself in one pass over the block,
so even `limits={false}` on a 190,000-character run of `[` renders in
about the time a forced `dir="ltr"` takes (streamdown's own detection
took about 15 s on it). The rendered markup is unchanged: each block
still carries `dir="ltr"` or `dir="rtl"`.

```tsx
<Markdown text={reply} limits={{ maxLength: 500_000 }} />
<Markdown text={trustedDoc} limits={false} />
<Markdown
  text={reply}
  renderFallback={(text) => <CodeBlock code={text} wrap />}
/>
```

`MarkdownPlainText` is the default fallback, exported for wrapping. It splits
`text` into one `<p className="whitespace-pre-wrap">` per blank-line block,
after turning CRLF and lone CR line endings into LF (so CR-only text keeps its
line breaks). The paragraphs sit in one transparent
`<div data-prose-block="">` (`display: contents`, the same wrapper every
rendered Markdown block uses), so prose spacing is unchanged.

| Prop | Type | Default | Effect |
|---|---|---|---|
| `text` | `string` | required | The raw text, shown as its own characters: nothing is read as syntax |
| `dir` | `MarkdownDirection` (`auto`/`ltr`/`rtl`) | unset | Unset: no `dir` attribute, paragraphs inherit. `ltr`/`rtl`: set on every paragraph. `auto`: each paragraph gets `ltr` or `rtl` by the same rule `Markdown` uses per rendered block (more right-to-left letters than left-to-right ones wins; a tie goes to the first letter; code, link URLs and markup characters do not count; no letters reads `ltr`), not the browser's `dir="auto"`, which looks at the first strong letter only |
| `className` | `string` | - | Merged through `cn` onto every paragraph |
| `...props` | `<div>` props (`id`, `aria-*`, `data-*`, `role`, handlers) | - | Land once, on the wrapper, so an `id` is never duplicated. The wrapper is `display: contents`, so box styles (padding, border) on it do nothing: wrap it in your own element for those |

**Streaming.** Pass the growing text on every token with `streaming`. Only the
last block re-parses, so earlier code blocks and tables do not re-render. An
inline `components={{ ... }}` or `rehypePlugins={[[plugin, { a: 1 }]]}` is
recognised as unchanged while it is equal: plain data in tuple options is
compared as JSON, and functions, RegExps and other non-plain objects by
identity. So hoist plugin functions and any function or RegExp inside their
options to module scope (or `useMemo`): an inline `{ map: (v) => ... }` is a
new function on every render and remounts the tree each time. The processor
cache behind it is capped (100 entries, least recently used evicted), so this
costs renders, not memory. Two messages whose plugin options differ only by a
function or RegExp each get their own processor. Changing a plugin,
`components`, `linkProtocols`, the origins, `idPrefix` or `heal` after mount
remounts the rendered tree; `linkTarget`, `linkRel`, `linkComponent`,
`labels`, `headingOffset` and `codeBlockProps` update in place. Table
numbering (`labels.table`) costs O(1) per block while rendering and
streaming: a reply of tens of thousands of blocks renders in about the time
plain Streamdown takes.

**Styling.** Typography comes from `@anbase/ui`'s `[data-prose]` scope and
its `--prose-*` tokens (see the `anbase-ui` skill), not from classes on each
element, so an editor that renders its own HTML shares it. Set the font size
on the bubble; everything inside is `em`-based. Each streamed block sits in a
`display: contents` `[data-prose-block]` wrapper that the spacing rules step
through. Nothing overflows the bubble: code blocks scroll inside themselves,
tables in a focusable, labelled scroll region (`section[data-slot="markdown-table"]`),
and long words break. No `@source` line for `streamdown` is needed: every
element it renders is replaced, and the classes left on its wrapper have no
effect. Its wrapper's `whitespace-normal` in particular is overridden to
inherit, so a `white-space` set on the bubble (`whitespace-pre-wrap`) still
reaches the text even when your build scans streamdown. The usual `@source`
for `@anbase/components/dist` is still required.

Gotchas:

- A function or RegExp created inline in plugin options (or an inline plugin
  function) is a new value every render, and a changed one remounts the
  rendered tree. Define them once at module scope or in `useMemo`.
- `rehypePlugins` containing `rehype-raw` turns HTML parsing back on. It is
  still sanitized, but the "HTML renders as text" guarantee is then yours.
- A replaced `a`, `img` or `code` loses the built-in behaviour (the new-tab
  hint, the confirm dialog, the blocked-image text, `CodeBlock`) unless it
  wraps `MarkdownLink`/`MarkdownImage`.
- A footnote definition with no text (`[^2]:` still streaming, or left empty
  in a finished reply) is left out, and its reference renders as the plain
  superscript number instead of a link, so no `href` or `aria-describedby`
  points at a missing id. It becomes a link again once the note has text.

## Usage

```tsx
import { Button, Input, Badge } from "@anbase/components";

<Button variant="outline" size="lg" rounded="full">Get started</Button>
<Input variant="filled" size="sm" placeholder="Search..." />
<Badge variant="destructive">3 errors</Badge>
```

Sidebar (from `packages/components/tests/sidebar.test.tsx`'s own usage shape):

```tsx
import { SidebarProvider, Sidebar, SidebarTrigger, SidebarContent } from "@anbase/components";

<SidebarProvider>
  <Sidebar>
    <SidebarContent>...</SidebarContent>
  </Sidebar>
  <SidebarTrigger />
</SidebarProvider>
```

A `Button` that renders as a link instead of a `<button>`, via `asChild`:

```tsx
<Button asChild variant="link">
  <a href="/docs">Read the docs</a>
</Button>
```

## Common mistakes

| Mistake | Fix |
|---|---|
| Hand-rolling a new `Input`/`Textarea` variant union per project | `FIELD_VARIANTS`/`FIELD_VARIANT_CLASSES` in `src/lib/variants.ts` is the single source Input, Textarea, and Select's trigger all share |
| Hardcoding a `rounded-lg`/`rounded-full` class instead of the `rounded` prop | Every component's `rounded` axis reads off `@anbase/ui`'s token scale - set the prop, don't hand-write the class, so a project-wide `--radius` override (e.g. sharp corners) actually takes effect |
| Forcing `JsonCodeBlock` to full height with `[&>div]:max-h-none` or a copied component | `maxHeight="none"` plus `className="flex min-h-0 flex-1 flex-col"` on the block; `maxHeight="24rem"` for any other cap, with `fill={false}` if it must not stretch |
| Removing `JsonCodeBlock`'s padding or radius with `[&_.overflow-auto]:p-0` / `rounded-none!` | `scrollerClassName="p-0"` (and `footerClassName="px-0"`), `rounded="none"` |
| Overriding `JsonCodeBlock`'s internals (`[&_.grid]:w-max [&_.whitespace-pre-wrap]:whitespace-pre`) to stop long values wrapping into a narrow column | `overflow="scroll"`; to shorten long strings use `truncate={{ maxLength }}` with `reveal` - internal class names are not API and change without notice |
| Hardcoding `h-9`/`px-4`/`border`/`focus-visible:ring-2` inside a component here | All of those are tokens now. A literal silently opts that element out of `[data-density]`, `--border-width` or `--ring-width` |
| Adding a size step by writing its class string inline | Add it to the map in `src/lib/variants.ts` and the matching token to `tokens.css`. `Record<ComponentSize, string>` keeps the map exhaustive against the closed set |
| Building a class by prefixing an interpolated constant, e.g. `` `[&_tr]:${BORDER_WIDTH_CLASSES.bottom}` `` | Tailwind only generates candidates it finds verbatim in file text, so that class is never generated and silently does nothing. Write the whole class as a literal. `tests/variants.test.ts` greps for `:${` and fails on it |
| Building a mobile nav drawer from scratch | `Sidebar` already switches to `Sheet` on mobile via `useMobile()`, writes the open state to a cookie, and uses the same compound shape as shadcn's sidebar. Seed it with `defaultOpen` - it does not read the cookie back |
| Styling a focusable control with the `focus` trigger instead of `focusVisible` | `:focus` matches programmatic focus, and Radix returns focus to the trigger when a `Select`/`Dialog`/`Sheet` closes - correct behaviour that screen-reader users rely on. With `focus:` a mouse user who just closed a menu is left with a ring they never asked for. Use `RING_WIDTH_CLASSES.focusVisible` / `FOCUS_BORDER_CLASSES.focusVisible`, and keep the trigger consistent across every focus class on the control |
| Wrapping `@anbase/primitives`' Dialog directly for a new modal-shaped component | Check whether `Dialog` or `Sheet` here already covers it first - both are already styled wrappers on the same primitive |
| Dropping to `@anbase/primitives`' raw Dialog just to restyle the scrim | Pass `overlayClassName` to `DialogContent`/`AlertDialogContent`/`SheetContent` instead - it forwards straight to the internal `*Overlay`, no need to abandon the styled wrapper |
| Passing an `asChild` child that isn't a single element | `asChild` uses `Slot` under the hood, which requires exactly one child element to merge props onto |
| Dropping to the Tooltip primitives just to place a tooltip | `Tooltip` forwards `side`/`align`/`sideOffset` since 0.4.0. Reach for the primitives only when you need a shared `TooltipProvider` or a custom trigger arrangement |
| Every component renders completely unstyled - no error, no warning, page renders fine | Missing `@source "../../node_modules/@anbase/components/dist";` in the consuming project's global stylesheet after the `@anbase/ui/tokens.css` import - Tailwind v4 excludes `node_modules` from class scanning by default, so it never sees this package's class strings. See the `anbase-ui` skill's "Design tokens" section for the exact line and why the design tokens still resolve correctly even though this fails, which is what makes it confusing |
| Giving `EmptyState`/`ErrorState` a fixed height (`h-64`, `p-12`) | Clips or leaves a gap when content/viewport changes. Both fill `h-full` from their parent instead; size the parent, not these |
| Hand-rolling `<div className="flex flex-1 min-h-0 items-center justify-center">` around an `EmptyState`/spinner/onboarding card to center it on a page | That's `StateRegion` - it already composes `layout("centered")` with a configurable max-width/padding/align inner box |
| Calling `usePathname()` inside a nav item component to compute its own active state | Pass the pathname down as `activeHref` on `AppShell`/`SectionTabs` instead - they longest-prefix-match it against `primaryNav`/`nav` themselves. A component in this package never calls a router hook directly; it has zero dependency on `next` anywhere, and a hook like that would be the first |
| Forking a `NavItem`-driven nav row just to use `next/link` | Pass the router's `Link` as `linkComponent` on `AppShell`/`SectionTabs`. Without it they render a plain `<a>`, matching `BreadcrumbLink`'s own default; the package never imports a router itself |
| Hiding a dialog's close button with `[&>button:last-child]:hidden` | `showCloseButton={false}` on `DialogContent`/`SheetContent` |
| `variant="default"` on `TabsList`/`TabsTrigger` | Write `variant="pill"`. `default` is a deprecated alias with the same output |
| `overflow-hidden whitespace-nowrap` on a `SidebarGroupLabel` to stop the icon rail scrolling sideways | Remove it. `SidebarContent` clips horizontally on the rail itself |
| Hand-rolling a rail item (link, active state, focus, mobile close) because the rail hid your label, avatar or icon tile | `railLabel="below"` on the provider for icon-over-label, and `icon={...}` on `SidebarMenuButton` for any non-svg node the rail must keep |
| `defaultOpen={false}` and no trigger to fake a rail-only shell | `open={false}` on `SidebarProvider` locks the desktop rail; the phone `Sheet` still opens |
| `md:m-3 md:ml-0 md:rounded-2xl md:shadow-* md:ring-*` on `SidebarInset` | `variant="inset"` on the provider draws it; tune `--sidebar-inset-*` |
| Overriding `AppShell`'s panel or column with `[&>main]:*` / `[&_main>div]:max-w-none` selectors | `mainProps={{ className }}` for the panel, `contentClassName` for the column, `--app-shell-inset-*` for the inset look |
| `group-data-[collapsible=icon]:*` copied from shadcn to style the rail | Here `data-collapsible` is set while expanded too. Use `group-data-[state=collapsed]/sidebar:*` |
| Querying a rail button's label as removed (`display: none`) | It is `sr-only` now, so the button keeps its accessible name; assert on visibility classes, not absence |
| Querying `KeyValueEditor` inputs by the accessible name `"Key"`/`"Value"` | Inputs are now named `"Entry N key"`/`"Entry N value"` (or your `rowAriaLabel`); the placeholder is no longer the name |
| Importing `Toaster`/`ChartContainer`/`InputOTP`/`ResizablePanelGroup`/`Markdown` from `@anbase/components` | They are only on the `/toast`, `/chart`, `/input-otp`, `/resizable`, `/markdown` subpaths, and need their optional peer installed |
| Rendering model or user output with `whitespace-pre-wrap`, or with a raw `react-markdown`/`Streamdown` | Use `Markdown` from `/markdown`. Pre-wrap shows `**` and `#` literally; raw react-markdown re-parses the whole reply per token and has no healing; raw `Streamdown` renders HTML and allows every link and image origin by default |
| A model reply renders as raw text with visible `**`, `#` and `[..](..)` | It crossed `Markdown`'s `limits` (for example one paragraph with a link or an unclosed code span and more than 32 bold or 64 italic phrases, a table whose header width times its row count passes 25,000 cells, a single paragraph of tens of thousands of characters dense with `[`, `` ` ``, `*`, `_` or `<`, one list item with thousands of continuation lines, more than 5,000 blocks, or text over 200,000 characters). Raise that key for trusted text: `limits={{ maxNesting: 128 }}`, `limits={{ maxBlocks: 20_000 }}`, `limits={{ maxTableCells: 100_000 }}` |
| Expecting `dir="auto"` in the DOM from `Markdown` or `MarkdownPlainText` with `dir="auto"` | Both resolve it per block/paragraph to `ltr` or `rtl` by letter count. Query `[dir="rtl"]`, not `[dir="auto"]` |
| Wrapping `Markdown` in a length check or a Web Worker timeout against hostile input | Built in: `limits` keeps parser-costly text away from streamdown. Tune it instead |
| Passing `id`/`aria-label` to `MarkdownPlainText` and expecting it on each paragraph | Props other than `text`/`dir`/`className` land once on the transparent block wrapper. Style the paragraphs with `className` |
| Expecting `[a](//cdn.example/x)` to render as a link with `relativeLinks` on | A protocol-relative URL points at another host, so it is blocked in both modes (it used to render as `/x`, a wrong link on your own site). Write `https://cdn.example/x` and allow the scheme and origin with `linkProtocols`/`linkOrigins` |
| Hand-writing an `href` allowlist (or `window.open(url, "_blank")`) next to `Markdown` or `@anbase/block-editor` | `isAllowedHref(href, DEFAULT_LINK_POLICY)` and `window.open(url, target, windowFeatures(rel))` from the root entry - the same rules both renderers use, including the `/\host` trap |
| Hardcoding "Soon"/"Coming soon" text for a `disabled` nav item | `NavItem.badge` is a `ReactNode` slot for exactly this - supply your own copy. No component here bakes in English text |

## Don't hand-roll this

Don't hand-write a `cva`-based Button/Input/Badge/etc. per project, and don't
copy a shadcn component's source directly - this package already ships the
same shape with anbase's own token-driven `rounded` axis and shared
`FIELD_VARIANT_CLASSES`, so every component stays visually consistent and
configurable from one place (`@anbase/ui`'s tokens) instead of drifting
per-component the way plain shadcn copies do.

Don't hand-roll a console topbar+sidebar+content shell either - four separate
projects had already converged on the same shape by the time `AppShell`
landed, each re-deriving the same frame-stability, independent-scroll and
SSR-safe-mobile details from scratch.
