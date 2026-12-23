---
name: anbase-table
description: Use `@anbase/table` for a generic DataTable<TData> on TanStack Table, plus semantic table primitives (Table/TableHeader/TableBody/TableRow/TableHead/TableCell) and a standalone CursorPager for keyset/cursor-paginated lists. Handles loading (skeleton rows), empty (EmptyState), and error (ErrorState) states, a filters slot, row-selection with bulk actions, inline row expansion, row click with an externally selected row, compact density, a sticky header, plus manual (server-driven) offset pagination with built-in Previous/Next controls. Load when building a data grid/list view in React - kept as a separate package from `@anbase/components` because `@tanstack/react-table` is a genuinely optional heavier dependency.
---

# @anbase/table

Semantic table primitives plus a generic `DataTable<TData>` shell on
`@tanstack/react-table`. Deliberately kept out of `@anbase/components`
because TanStack Table is a real optional dependency, not every consumer of
the component kit wants it.

See the `anbase` skill for how to install it and how to propose changes.

## A real API note: TanStack Table v9's legacy layer

The version resolved for this package, `@tanstack/react-table@9.1.2`,
dropped `useReactTable` and the single-generic `ColumnDef<TData>` in favor of
a new atom-based `useTable`+`features` API - a breaking change from v8.
`@anbase/table` uses TanStack's own still-shipped `/legacy` compatibility
subpath (`useLegacyTable`, `LegacyColumnDef`, imported from
`@tanstack/react-table/legacy`) to get the familiar v8-shaped API. That
subpath carries a `@deprecated` JSDoc tag - functional today, but worth
re-checking against TanStack's current docs before assuming it's still the
right import in a new consumer, since this is an intentional trade-off, not
an oversight.

## What it exports

- Primitives (`table.tsx`): `Table`, `TableHeader`, `TableBody`,
  `TableFooter`, `TableRow`, `TableHead`, `TableCell`, `TableCaption` - thin
  `cn()`-merged wrappers over the native elements, no `cva` (a table doesn't
  need size/variant/rounded axes).
- `DataTable<TData>` (`data-table.tsx`) - props: `columns`, `data`,
  `isLoading?`, `error?`, `emptyTitle?`, `emptyMessage?`, `errorTitle?`,
  `errorMessage?`, `manualPagination?`, `pageCount?`, `pageIndex?`,
  `pageSize?`, `onPaginationChange?`, `actions?: TableAction<TData>[]`,
  `filters?: ReactNode`, `enableRowSelection?`, `rowSelection?`,
  `onRowSelectionChange?`, `getRowId?`, `bulkActions?: BulkAction[]`,
  `renderExpanded?`, `onRowClick?`, `selectedKey?`, `density?`,
  `stickyHeader?`, `containerClassName?`.
  - Loading: renders `Skeleton`-based placeholder rows (from
    `@anbase/components`) matching the column count.
  - Empty (no rows, not loading, no error): `@anbase/components`' `EmptyState`
    - `emptyTitle` (default `"No results."`) is the bold title,
    `emptyMessage` is the optional description underneath.
  - Error: `@anbase/components`' `ErrorState` - `errorTitle` (default
    `"Something went wrong."`) carries the `text-destructive` styling now,
    not the message; `errorMessage` is the description, falling back to
    `error.message` when omitted. Don't assume the message itself is
    destructive-colored - that changed when this moved off ad hoc markup.
  - `filters` renders above everything else (and above the bulk-actions bar)
    - a search input, filter `Select`s, whatever the caller needs. Not
    rendered on the error path.
  - Row selection: `enableRowSelection` plus `getRowId` (required to key the
    selection - it's a plain `Record<string, boolean>`, not TanStack's own
    row-selection feature, so it works unmodified under the `/legacy` layer).
    Renders a manually-placed checkbox column (like `actions`, not a real
    `ColumnDef` - keeps it out of `columnCount`'s off-by-one risk and out of
    TanStack's column model entirely). The header checkbox reflects
    all/some-selected only across the *currently visible* (paginated) rows,
    matching TanStack's `getIsAllPageRowsSelected` semantics. `bulkActions` (`{ label, icon?, onClick(), variant? }` -
    no row argument, since it acts on the whole selection) render as a bar
    above the table only once `selectedCount > 0`.
  - Pagination: pass both `pageIndex` and `pageSize` to get built-in
    Previous/Next controls wired to `onPaginationChange` - `manualPagination`
    is TanStack's own term for server-driven pagination, the intended mode
    for real datasets. This is **offset** pagination (knows a total page
    count) - for keyset/cursor pagination, use `CursorPager` instead, not a
    unified interface (see below for why).
  - Row expansion: `renderExpanded(row)` makes every row a toggleable
    inline disclosure (chevron column, `aria-expanded`, Enter/Space on the
    focused row) and renders its return value in a full-width row beneath.
    Mutually exclusive with the two props below: while it is set,
    `onRowClick` and `selectedKey` are ignored.
  - `onRowClick(row)` makes rows focusable and clickable (Enter/Space too)
    for a master-detail layout; the checkbox and action cells stop the
    click from reaching it.
  - `selectedKey` highlights (`data-state="selected"`) the row whose
    `getRowId` matches, independent of the checkbox selection and of
    `onRowClick`. `aria-selected` is only set when `onRowClick` is also
    given. Needs `getRowId`.
  - `density`: `DATA_TABLE_DENSITIES` default/compact. `default` inherits
    the surrounding `data-density`; `compact` sets `data-density="compact"`
    on the table so its rows are compact regardless.
  - `stickyHeader` pins the header while the rows scroll. The table's scroll
    container becomes `min-h-0 flex-1`, so it only works inside a
    height-bounded flex column parent. The header's separator is an inset
    `box-shadow` on each header cell, not the row border: under
    `border-collapse` the border belongs to the shared grid line and stays
    behind when rows scroll under the header. Themed through
    `--table-sticky-header-bg` (fallback `--color-background`),
    `--table-sticky-header-separator-width` (fallback `--border-width`) and
    `--table-sticky-header-separator-color` (fallback `--color-border`); none
    is declared in `tokens.css`, set them only to override. A non-sticky
    header is unchanged.
  - `containerClassName` styles the table's own scroll container (the
    `Table` primitive now takes the same prop).
  - `TableAction<TData>`: `{ label, icon?, onClick(row), variant? }` -
    `variant` reuses `@anbase/components`' own `ButtonVariant` type, not a
    parallel union.
- `ColumnDef<TData>` - re-exported alias of TanStack's `LegacyColumnDef`.
- `CursorPager` (`cursor-pager.tsx`) - a **separate** component from
  `DataTable`'s own offset pagination footer, deliberately not unified under
  one interface: offset pagination needs a knowable total page count and
  cursor pagination structurally doesn't (a keyset cursor only knows
  "is there a next/previous page", never "page 4 of 9"), so one shared shape
  would force one to fake the other's capability. Props: `rangeStart`,
  `rangeEnd`, `total?` (renders "1-30 of 248"; omit `total` when no faithful
  count exists and only the range shows), `hasPreviousPage`, `hasNextPage`,
  `onPrevious()`, `onNext()`, and an optional `pageSize`/`pageSizeOptions`/
  `onPageSizeChange` trio (all three must be given together, or the page-size
  `Select` doesn't render at all), plus `prevLabel`/`nextLabel` for the two
  icon buttons' accessible names (default `"Previous page"`/`"Next page"`).
  Renders nothing when `rangeEnd === 0`. Use
  it standalone below your own list/table, not wired into `DataTable`.

## Usage

```tsx
import { DataTable, type ColumnDef } from "@anbase/table";

type User = { id: string; name: string; email: string };

const columns: ColumnDef<User>[] = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "email", header: "Email" },
];

function UsersTable() {
  const [pageIndex, setPageIndex] = useState(0);
  const { data, isLoading, error } = useApiQuery({ queryKey: [...], queryFn: ... });

  return (
    <DataTable
      columns={columns}
      data={data?.items ?? []}
      isLoading={isLoading}
      error={error}
      pageIndex={pageIndex}
      pageSize={20}
      pageCount={data?.pageCount}
      onPaginationChange={(updater) => {
        const next = typeof updater === "function" ? updater({ pageIndex, pageSize: 20 }) : updater;
        setPageIndex(next.pageIndex);
      }}
      actions={[{ label: "Edit", onClick: (row) => router.push(`/users/${row.id}`) }]}
    />
  );
}
```

## Common mistakes

| Mistake | Fix |
|---|---|
| Importing `useReactTable`/a bare `ColumnDef<TData>` from `@tanstack/react-table`'s main entry | v9's main entry uses a different atom-based API - `@anbase/table` already imports from the `/legacy` subpath and re-exports the familiar shape as `ColumnDef` |
| Building a second table abstraction alongside this one for "simpler" cases | Two competing table components drift apart - pick one abstraction and extend `DataTable` rather than forking a second one |
| Omitting `pageIndex`/`pageSize` and expecting pagination controls to show | Controls only render when *both* are passed (controlled pagination) - without them, `DataTable` renders every row with no pager |
| Passing client-loaded, in-memory data through `manualPagination: true` | `manualPagination` means the caller does the paging (server-side) - leave it `false`/omitted for small, fully-loaded datasets |
| Setting `enableRowSelection` without `getRowId` | The checkbox column renders but stays permanently disabled - selection is keyed by `getRowId(row)`, there's no fallback to a row index |
| Wiring `DataTable` into a cursor/keyset-paginated endpoint via `pageIndex`/`pageSize` | Those are TanStack's offset-pagination state - a keyset API has no page index. Render `CursorPager` below the table instead and drive it from your own `hasNextPage`/`hasPreviousPage`/cursor state |
| Passing `renderExpanded` together with `onRowClick`/`selectedKey` | Expansion wins and the other two are silently ignored - pick one row interaction per table |
| Setting `stickyHeader` on a table whose parent has no bounded height | The header only sticks inside the table's own scroll container, which needs a height-bounded flex column parent to scroll at all |
| Reading the error message's color to confirm `error` is set | `errorTitle`, not the message, carries `text-destructive` since the move to `ErrorState` - assert on the title if a test needs the destructive styling |

## Don't hand-roll this

Don't wire `useReactTable`/`getCoreRowModel` by hand per feature, and don't
build a second table shell "because this one doesn't fit" - extend
`DataTable`'s props instead, the way its `actions`/`manualPagination` options
do.
