---
name: anbase-forms
description: Use `@anbase/forms` for anbase's own react-hook-form + zod wrapper - useZodForm, and the FormProvider/FormField/FormItem/FormLabel/FormControl/FormDescription/FormMessage compound API (the canonical shadcn Form pattern, ported to anbase's own primitives/components) for correctly wired aria attributes, plus one-line FormInputField/FormTextareaField/FormSelectField composed fields. Load when building any form in a React project that uses anbase, or before wiring react-hook-form's Controller by hand - this is an opinionated layer, not a thin RHF re-export.
---

# @anbase/forms

react-hook-form + zod, with anbase's own field-component ergonomics - an
intentional opinionated layer over react-hook-form's raw `Controller`
boilerplate, not a thin re-export. Built on `@anbase/components` (`Input`,
`Textarea`, etc.) and `@anbase/primitives` (`Slot`, for prop-merging).

See the `anbase` skill for how to install it and how to propose changes.

## `useZodForm`

```ts
function useZodForm<TShape extends z.ZodRawShape>(
  schema: z.ZodObject<TShape>,
  options?: Omit<UseFormProps<z.input<z.ZodObject<TShape>>, unknown, z.output<z.ZodObject<TShape>>>, "resolver">,
): UseFormReturn<z.input<z.ZodObject<TShape>>, unknown, z.output<z.ZodObject<TShape>>>
```

Wraps `useForm` with `zodResolver` pre-wired. Generic over the schema's
*shape*, splitting the *input* type (what the user types - relevant when the
schema has `.transform()`/coercion) from the *output* type (the validated
result) via `z.input`/`z.output` rather than collapsing both to one
`z.infer` - this is the real distinction react-hook-form's own
`useForm<TFieldValues, TContext, TTransformedValues>` generics care about.

## The compound `Field` API

The canonical shadcn Form pattern over react-hook-form, on anbase's own
primitives and components:

- `FormProvider` - thin re-export of react-hook-form's own.
- `FormField` - wraps `Controller`, provides field `name` via context.
  Generic over `TFieldValues`, `TName` and `TTransformedValues` (defaulting
  to `TFieldValues`), so it accepts the `control` from a `useZodForm` whose
  schema transforms (output type differs from input type).
- `FormItem` - one `useId()` call shared by the label/control/description/
  message for correct `htmlFor`/`aria-describedby` linking. Takes
  `hasDescription?: boolean` (default `false`): pass it when the item
  renders a `FormDescription`, so the server-rendered first paint already
  links it (the mount registration below only runs on the client). The
  composed fields set it automatically when `description` is given.
- `FormLabel` - styled `<label>`, colors itself with the `destructive` token
  when the field is invalid.
- `FormControl` - injects `id`/`aria-invalid`/`aria-describedby` onto its
  single child via `@anbase/primitives`' `Slot` (no extra DOM node).
  `aria-describedby` names only ids that exist: the description id while a
  `FormDescription` is mounted in the same `FormItem` (or `hasDescription`
  is set), the message id while the field has an error, and the attribute is
  omitted when neither applies. A field with no description and an error
  points at the message id alone.
- `FormDescription` - helper text, linked via `aria-describedby`. Registers
  itself with its `FormItem` on mount (`useLayoutEffect`) and unregisters on
  unmount.
- `FormMessage` - renders the field's actual validation error if one exists,
  otherwise its `children` (static helper text) or nothing.
- `useFormField()` - the underlying id/error lookup, exported for building
  bespoke field layouts beyond the standard `FormItem` composition.

## Composed fields: `FormInputField`, `FormTextareaField`, `FormSelectField`

One-line fields for the common case, each rendering the full
`FormField`/`FormItem`/`FormLabel`/`FormControl`/`FormMessage` stack, plus
`FormDescription` when `description` is given. All three take `name`, `control`,
`rules?`, `label` and `description?`, and share `FormField`'s three
generics.

- `FormInputField` / `FormTextareaField` - every other prop is forwarded to
  `@anbase/components`' `Input` / `Textarea` (`variant`, `size`, `type`,
  `placeholder`, ...), except the field-bound ones (`name`, `value`,
  `defaultValue`, `onChange`, `onBlur`), which come from the controller.
  A non-string/number field value renders as `""`.
- `FormSelectField` - `options: readonly FormSelectOption[]`
  (`{ value: string; label: ReactNode }`), `placeholder?`, `disabled?`, and
  the trigger's `variant`/`size`/`rounded`/`className`. A non-string value
  renders as no selection.
- `disabled` on any of them ORs with the controller's own `field.disabled`.

```tsx
<FormInputField control={form.control} name="email" label="Email" type="email" />
<FormSelectField
  control={form.control}
  name="role"
  label="Role"
  placeholder="Pick a role"
  options={[{ value: "admin", label: "Admin" }, { value: "member", label: "Member" }]}
/>
```

Anything that does not fit (a checkbox, an `InputGroup`, custom layout)
still composes `FormField` + `FormItem` directly.

## Usage

From `packages/forms/tests/form.test.tsx`'s own usage shape:

```tsx
import { Input } from "@anbase/components";
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage, FormProvider, useZodForm } from "@anbase/forms";
import { z } from "zod";

const schema = z.object({ email: z.email("Invalid email") });

function EmailForm() {
  const form = useZodForm(schema, { defaultValues: { email: "" } });

  return (
    <FormProvider {...form}>
      <form onSubmit={form.handleSubmit((values) => submit(values))}>
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Email</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
              <FormDescription>We will never share your email.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <button type="submit">Submit</button>
      </form>
    </FormProvider>
  );
}
```

A schema with a real input/output split (a string the user types, coerced to
a number):

```ts
const schema = z.object({
  age: z.string().transform(Number).pipe(z.number().min(0)),
});
// useZodForm's field value is a string while typing, the parsed number after validation
```

## Common mistakes

| Mistake | Fix |
|---|---|
| Wiring react-hook-form's `Controller` by hand for every field | Use `FormField`/`FormItem`/`FormControl` - they already handle the id/aria wiring `Controller` alone doesn't |
| Using `z.infer<T>` for `useZodForm`'s generic when the schema has `.transform()`/coercion | `z.infer` doesn't distinguish input from output - `useZodForm` already splits them via `z.input`/`z.output` |
| Passing more than one child into `FormControl` | It uses `Slot` under the hood - exactly one child element, same constraint as `@anbase/primitives`' `Slot` generally |
| Manually setting `aria-invalid`/`aria-describedby` on a form input | `FormControl` already derives and injects both from the field's real validation state - don't duplicate it |
| Assuming `FormMessage` needs children to render an error | It renders the schema's real error message automatically once validation fails; `children` is only the fallback static text shown while the field is valid |
| `useFormContext()` in your own component returns `null` inside an anbase `FormProvider` | `react-hook-form` is a peer (`^7.85.0`): `FormProvider` and your `useFormContext` must come from one copy. Keep a single `react-hook-form` in the app (`bun why react-hook-form` lists one version); Bun installs the peer if the app has none. Two copies mean two React contexts |
| Every form field renders completely unstyled - no error, no warning, page renders fine | Missing `@source "../../node_modules/@anbase/forms/dist";` in the consuming project's global stylesheet after the `@anbase/ui/tokens.css` import - Tailwind v4 excludes `node_modules` from class scanning by default. See the `anbase-ui` skill's "Design tokens" section for the exact line |

## Field/InputGroup live in `@anbase/components`, not here

The `Field`/`FieldGroup`/`FieldSet` family and `InputGroup` are layout
primitives with no react-hook-form dependency at all, so they ship in
`@anbase/components`. What is where:

- One-line fields per input type are here: `FormInputField`,
  `FormTextareaField` and `FormSelectField` (see above), built on this
  package's own `FormField`/`FormItem`/`FormControl` rather than a second
  stack.
- `Field` and its siblings are a second composition layer alongside `form`,
  not a migration off this package's `Form*` stack: shadcn's React Hook Form
  guide shows `<Controller>` + `<Field>` directly. See `anbase-components`'
  "Field and InputGroup" section for the shape and the RHF wiring example.
- `useZodForm` is the `useForm` + `zodResolver` wrapper; there is no second
  one.

## Don't hand-roll this

Don't wire `useForm` + `zodResolver` + a bespoke `Controller`/label/error
pattern per form - this package is the shadcn compound-component
shape with anbase's own
primitives/components underneath instead of raw Radix Slot and shadcn's
`Label`.
