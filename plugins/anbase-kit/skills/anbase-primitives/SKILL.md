---
name: anbase-primitives
description: Use `@anbase/primitives` for headless, zero-styling-opinion Radix UI wrappers - Slot (asChild), Dialog, Popover, Select (base), Checkbox, Switch, Tooltip. Load when building a new styled component that needs Radix behavior underneath, or when asked for an unstyled/headless primitive - this package is the layer `@anbase/components` is built on, and should be imported, never re-wrapped from `radix-ui` directly in a project.
---

# @anbase/primitives

Headless Radix UI wrappers: Slot, Dialog, Popover, Select (base), Checkbox,
Switch, Tooltip. Zero styling opinion - no default className, no `cva`, no
Tailwind classes. This is the layer `@anbase/components` styles;
projects normally want `@anbase/components` instead, not this package directly.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports

One file per primitive under `src/`, each a thin re-export of the matching
`radix-ui` part with an anbase-prefixed name (avoids collisions once several
primitives all expose generic names like `Root`/`Trigger`/`Content`):

- `Slot`, `SlotProps` - the `asChild` pattern: renders its single child
  directly instead of an extra wrapping DOM node.
- `Slottable` - Radix's companion to `Slot`, for a component that adds its
  own nodes around an `asChild` child. Pass the child as `child` and a render
  function as `children`; the function receives the child's own content and
  its result becomes the child's new content, so the added nodes land
  *inside* the slotted element:

  ```tsx
  <Slot className="row">
    <Slottable child={<a href="/x">Label</a>}>
      {(content) => (
        <>
          <Icon />
          <span>{content}</span>
        </>
      )}
    </Slottable>
  </Slot>
  // -> <a href="/x" class="row"><svg/><span>Label</span></a>
  ```

  `@anbase/components`' `SidebarMenuButton` uses it for `icon` with
  `asChild`.
- Dialog (`dialog.tsx`): `DialogRoot`, `DialogTrigger`, `DialogPortal`,
  `DialogOverlay`, `DialogContent`, `DialogTitle`, `DialogDescription`,
  `DialogClose` (+ a `<Part>Props` type per part).
- Popover (`popover.tsx`): `PopoverRoot`, `PopoverAnchor`, `PopoverTrigger`,
  `PopoverPortal`, `PopoverContent`, `PopoverClose`, `PopoverArrow`.
- Select (`select.tsx`, base/unstyled): `SelectRoot`, `SelectTrigger`,
  `SelectValue`, `SelectIcon`, `SelectPortal`, `SelectContent`,
  `SelectViewport`, `SelectGroup`, `SelectLabel`, `SelectItem`,
  `SelectItemText`, `SelectItemIndicator`, `SelectScrollUpButton`,
  `SelectScrollDownButton`, `SelectSeparator`, `SelectArrow`.
- Checkbox (`checkbox.tsx`): `CheckboxRoot`, `CheckboxIndicator`,
  `CheckedState` (the domain type, kept unprefixed).
- Switch (`switch.tsx`): `SwitchRoot`, `SwitchThumb`.
- Tooltip (`tooltip.tsx`): `TooltipProvider`, `TooltipRoot`,
  `TooltipTrigger`, `TooltipPortal`, `TooltipContent`, `TooltipArrow`.

Peers on `react`, `react-dom`, `radix-ui`. Depends on `@anbase/ui` for `cn()`,
though most primitives here don't need it (no structural className to merge).

## Usage

Direct use (rare - normally `@anbase/components` wraps these):

```tsx
import { Slot } from "@anbase/primitives";

function MyButton({ asChild, ...props }: { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  return <Comp {...props} />;
}
```

Composing a new styled component the way `@anbase/components`' `Button` does
(from `packages/components/src/button.tsx`):

```tsx
import { Slot } from "@anbase/primitives";

const Comp = asChild ? Slot : "button";
<Comp ref={ref} className={...} {...props} />
```

## Common mistakes

| Mistake | Fix |
|---|---|
| Importing `radix-ui` directly in a project to build a new headless component | Check this package first - Dialog/Popover/Select/Checkbox/Switch/Tooltip are already wrapped here |
| Adding a default className or Tailwind classes to a primitive here | This package is deliberately zero-styling-opinion - styling belongs in `@anbase/components`, not here |
| Using bare generic names (`Root`/`Trigger`/`Content`) when composing multiple primitives in one file | Every export here is already prefixed (`DialogRoot`, `PopoverRoot`, etc.) precisely to avoid this collision |
| Reaching for this package to build a *styled* component from scratch | Check `@anbase/components` first - it already wraps most of these primitives with anbase's variant system |

## Don't hand-roll this

Don't `import * as Dialog from "radix-ui"` (or the individual
`@radix-ui/react-*` packages) directly in a project to build a new
modal/select/tooltip - this package already wraps the seven primitives most
components need, prefixed to avoid name collisions, with one file per
primitive to keep each swap/extension small.
