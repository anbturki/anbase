"use client";

import {
  Button,
  type ButtonVariant,
  Checkbox,
  EmptyState,
  ErrorState,
  Skeleton,
} from "@anbase/components";
import {
  BORDER_WIDTH_CLASSES,
  cn,
  DENSITY_ATTRIBUTE,
  type DensityLevel,
  layout,
} from "@anbase/ui";
import {
  flexRender,
  type OnChangeFn,
  type PaginationState,
  type RowData,
} from "@tanstack/react-table";
import {
  getCoreRowModel,
  getPaginationRowModel,
  type LegacyColumnDef,
  type LegacyReactTable,
  useLegacyTable,
} from "@tanstack/react-table/legacy";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, type KeyboardEvent, type ReactNode, useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";

export type ColumnDef<TData extends RowData> = LegacyColumnDef<TData>;

export type TableAction<TData> = {
  label: string;
  icon?: ReactNode;
  onClick: (row: TData) => void;
  variant?: ButtonVariant;
};

/** Acts on the whole current selection rather than one row - read `rowSelection` to know which. */
export type BulkAction = {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  variant?: ButtonVariant;
};

export type RowSelectionState = Readonly<Record<string, boolean>>;

export const DATA_TABLE_DENSITIES = ["default", "compact"] as const;
export type DataTableDensity = (typeof DATA_TABLE_DENSITIES)[number];

const DENSITY_LEVEL_BY_TABLE_DENSITY: Record<
  DataTableDensity,
  DensityLevel | undefined
> = {
  default: undefined,
  compact: "compact",
};

export type DataTableProps<TData extends RowData> = {
  columns: ColumnDef<TData>[];
  data: TData[];
  isLoading?: boolean;
  error?: unknown;
  emptyTitle?: string;
  emptyMessage?: string;
  errorTitle?: string;
  errorMessage?: string;
  manualPagination?: boolean;
  pageCount?: number;
  pageIndex?: number;
  pageSize?: number;
  onPaginationChange?: OnChangeFn<PaginationState>;
  actions?: TableAction<TData>[];
  /** Rendered above the table - search input, filter selects, etc. */
  filters?: ReactNode;
  /** Requires `getRowId` to key the selection by something stable. */
  enableRowSelection?: boolean;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: (next: RowSelectionState) => void;
  getRowId?: (row: TData) => string;
  bulkActions?: BulkAction[];
  /**
   * Row becomes a toggleable inline disclosure rendering this beneath it.
   * Mutually exclusive with onRowClick/selectedKey - see `expandable`.
   */
  renderExpanded?: (row: TData) => ReactNode;
  /**
   * Highlights the row whose `getRowId` matches, independent of the checkbox
   * selection and of `onRowClick`. Ignored while `renderExpanded` is set.
   */
  selectedKey?: string | null;
  /** Fires when a row is clicked, ignored while `renderExpanded` is set. */
  onRowClick?: (row: TData) => void;
  /** `default` inherits the surrounding `data-density`; `compact` forces compact rows. */
  density?: DataTableDensity;
  /** Pins the header while the rows scroll; needs a height-bounded parent. */
  stickyHeader?: boolean;
  /** Classes for the table's own scroll container. */
  containerClassName?: string;
};

// Under border-collapse the separator belongs to the shared grid line, not to
// the sticky thead, so it can stay behind when rows scroll under the header.
// An inset shadow is painted on each th's own box and travels with it.
const STICKY_HEADER_CLASSES =
  "sticky top-0 z-10 bg-[var(--table-sticky-header-bg,var(--color-background))] [&_tr]:border-b-0 [&_th]:shadow-[inset_0_calc(-1*var(--table-sticky-header-separator-width,var(--border-width)))_0_var(--table-sticky-header-separator-color,var(--color-border))]";

const DEFAULT_EMPTY_TITLE = "No results.";
const DEFAULT_ERROR_TITLE = "Something went wrong.";
const LOADING_SKELETON_ROW_IDS = [
  "skeleton-row-0",
  "skeleton-row-1",
  "skeleton-row-2",
  "skeleton-row-3",
  "skeleton-row-4",
] as const;

export function DataTable<TData extends RowData>({
  columns,
  data,
  isLoading = false,
  error,
  emptyTitle = DEFAULT_EMPTY_TITLE,
  emptyMessage,
  errorTitle = DEFAULT_ERROR_TITLE,
  errorMessage,
  manualPagination = false,
  pageCount,
  pageIndex,
  pageSize,
  onPaginationChange,
  actions,
  filters,
  enableRowSelection = false,
  rowSelection = {},
  onRowSelectionChange,
  getRowId,
  bulkActions,
  renderExpanded,
  selectedKey,
  onRowClick,
  density = "default",
  stickyHeader = false,
  containerClassName,
}: DataTableProps<TData>) {
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const expandable = renderExpanded !== undefined;
  const selectable = onRowClick !== undefined && !expandable;

  function toggleExpanded(key: string) {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  const hasControlledPagination =
    pageIndex !== undefined && pageSize !== undefined;
  const pagination = hasControlledPagination
    ? { pageIndex, pageSize }
    : undefined;

  const table = useLegacyTable<TData>({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    manualPagination,
    pageCount,
    onPaginationChange,
    state: { pagination },
  });

  const columnCount =
    columns.length +
    (actions ? 1 : 0) +
    (enableRowSelection ? 1 : 0) +
    (expandable ? 1 : 0);
  const selectedCount = Object.values(rowSelection).filter(Boolean).length;
  const densityAttributes = {
    [DENSITY_ATTRIBUTE]: DENSITY_LEVEL_BY_TABLE_DENSITY[density],
  };
  const visibleRows = table.getRowModel().rows;

  function setRowSelected(id: string, selected: boolean) {
    if (!onRowSelectionChange) return;
    const next = { ...rowSelection };
    if (selected) {
      next[id] = true;
    } else {
      delete next[id];
    }
    onRowSelectionChange(next);
  }

  function setAllVisibleSelected(selected: boolean) {
    if (!onRowSelectionChange || !getRowId) return;
    const next = { ...rowSelection };
    for (const row of visibleRows) {
      const id = getRowId(row.original);
      if (selected) {
        next[id] = true;
      } else {
        delete next[id];
      }
    }
    onRowSelectionChange(next);
  }

  if (error) {
    return (
      <ErrorState
        className="h-full"
        title={errorTitle}
        description={errorMessage}
        error={error}
      />
    );
  }

  const allVisibleSelected =
    visibleRows.length > 0 &&
    getRowId !== undefined &&
    visibleRows.every((row) => rowSelection[getRowId(row.original)]);
  const someVisibleSelected =
    !allVisibleSelected &&
    getRowId !== undefined &&
    visibleRows.some((row) => rowSelection[getRowId(row.original)]);

  return (
    <div className={cn(layout("fill"), layout("column"))}>
      {filters}
      {enableRowSelection && selectedCount > 0 && bulkActions ? (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 p-2">
          <span className="px-2 text-sm text-muted-foreground">
            {selectedCount} selected
          </span>
          <div className="flex gap-1">
            {bulkActions.map((action) => (
              <Button
                key={action.label}
                type="button"
                variant={action.variant ?? "outline"}
                size="sm"
                onClick={action.onClick}
              >
                {action.icon}
                {action.label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      <Table
        {...densityAttributes}
        containerClassName={cn(
          stickyHeader && "min-h-0 flex-1",
          containerClassName,
        )}
      >
        <TableHeader className={cn(stickyHeader && STICKY_HEADER_CLASSES)}>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id}>
              {expandable ? <TableHead className="w-6" /> : null}
              {enableRowSelection ? (
                <TableHead className="w-px">
                  <Checkbox
                    checked={
                      someVisibleSelected ? "indeterminate" : allVisibleSelected
                    }
                    onCheckedChange={(checked) =>
                      setAllVisibleSelected(checked === true)
                    }
                    aria-label="Select all rows on this page"
                  />
                </TableHead>
              ) : null}
              {headerGroup.headers.map((header) => (
                <TableHead key={header.id}>
                  {header.isPlaceholder
                    ? null
                    : flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )}
                </TableHead>
              ))}
              {actions ? (
                <TableHead className="text-right">Actions</TableHead>
              ) : null}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          <DataTableBody
            table={table}
            isLoading={isLoading}
            columnCount={columnCount}
            emptyTitle={emptyTitle}
            emptyMessage={emptyMessage}
            actions={actions}
            enableRowSelection={enableRowSelection}
            rowSelection={rowSelection}
            getRowId={getRowId}
            onRowSelected={setRowSelected}
            expandable={expandable}
            selectable={selectable}
            renderExpanded={renderExpanded}
            expandedKeys={expandedKeys}
            onToggleExpanded={toggleExpanded}
            selectedKey={selectedKey}
            onRowClick={onRowClick}
          />
        </TableBody>
      </Table>
      {hasControlledPagination ? <DataTablePagination table={table} /> : null}
    </div>
  );
}

function DataTableBody<TData extends RowData>({
  table,
  isLoading,
  columnCount,
  emptyTitle,
  emptyMessage,
  actions,
  enableRowSelection,
  rowSelection,
  getRowId,
  onRowSelected,
  expandable,
  selectable,
  renderExpanded,
  expandedKeys,
  onToggleExpanded,
  selectedKey,
  onRowClick,
}: {
  table: LegacyReactTable<TData>;
  isLoading: boolean;
  columnCount: number;
  emptyTitle: string;
  emptyMessage: string | undefined;
  actions?: TableAction<TData>[];
  enableRowSelection: boolean;
  rowSelection: RowSelectionState;
  getRowId?: (row: TData) => string;
  onRowSelected: (id: string, selected: boolean) => void;
  expandable: boolean;
  selectable: boolean;
  renderExpanded?: (row: TData) => ReactNode;
  expandedKeys: ReadonlySet<string>;
  onToggleExpanded: (key: string) => void;
  selectedKey?: string | null;
  onRowClick?: (row: TData) => void;
}) {
  if (isLoading) {
    return <LoadingRows columnCount={columnCount} />;
  }

  const rows = table.getRowModel().rows;

  if (rows.length === 0) {
    return (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={columnCount} className="p-0">
          <EmptyState
            className="h-full min-h-48"
            title={emptyTitle}
            description={emptyMessage}
          />
        </TableCell>
      </TableRow>
    );
  }

  return (
    <>
      {rows.map((row) => {
        const id = getRowId?.(row.original);
        const bulkSelected = id !== undefined && Boolean(rowSelection[id]);
        const expandKey = id ?? row.id;
        const isOpen = expandable && expandedKeys.has(expandKey);
        const isExternallySelected =
          !expandable && id !== undefined && id === selectedKey;
        const isInteractive = expandable || selectable;

        function handleActivate() {
          if (expandable) {
            onToggleExpanded(expandKey);
          } else if (selectable && onRowClick) {
            onRowClick(row.original);
          }
        }

        function handleKeyDown(event: KeyboardEvent<HTMLTableRowElement>) {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          handleActivate();
        }

        return (
          <Fragment key={row.id}>
            <TableRow
              data-state={
                bulkSelected || isExternallySelected ? "selected" : undefined
              }
              className={isInteractive ? "cursor-pointer" : undefined}
              tabIndex={isInteractive ? 0 : undefined}
              onClick={isInteractive ? handleActivate : undefined}
              onKeyDown={isInteractive ? handleKeyDown : undefined}
              aria-expanded={expandable ? isOpen : undefined}
              aria-selected={selectable ? isExternallySelected : undefined}
            >
              {expandable ? (
                <TableCell className="w-6 text-muted-foreground">
                  {isOpen ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                </TableCell>
              ) : null}
              {enableRowSelection ? (
                <TableCell onClick={(event) => event.stopPropagation()}>
                  <Checkbox
                    checked={bulkSelected}
                    disabled={id === undefined}
                    onCheckedChange={(checked) =>
                      id !== undefined && onRowSelected(id, checked === true)
                    }
                    aria-label="Select row"
                  />
                </TableCell>
              ) : null}
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
              {actions ? (
                <TableCell onClick={(event) => event.stopPropagation()}>
                  <div className="flex items-center justify-end gap-2">
                    {actions.map((action) => (
                      <Button
                        key={action.label}
                        type="button"
                        variant={action.variant ?? "ghost"}
                        size="sm"
                        onClick={() => action.onClick(row.original)}
                      >
                        {action.icon}
                        {action.label}
                      </Button>
                    ))}
                  </div>
                </TableCell>
              ) : null}
            </TableRow>
            {isOpen && renderExpanded ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columnCount} className="p-3 align-top">
                  {renderExpanded(row.original)}
                </TableCell>
              </TableRow>
            ) : null}
          </Fragment>
        );
      })}
    </>
  );
}

function LoadingRows({ columnCount }: { columnCount: number }) {
  const columnIds = Array.from(
    { length: columnCount },
    (_, index) => `skeleton-column-${index}`,
  );

  return (
    <>
      {LOADING_SKELETON_ROW_IDS.map((rowId) => (
        <TableRow key={rowId} className="hover:bg-transparent">
          {columnIds.map((columnId) => (
            <TableCell key={columnId}>
              <Skeleton className="h-4 w-full" />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

function DataTablePagination<TData extends RowData>({
  table,
}: {
  table: LegacyReactTable<TData>;
}) {
  const { pageIndex } = table.state.pagination;
  const pageCount = table.getPageCount();

  return (
    <div
      className={`flex items-center justify-end gap-3 ${BORDER_WIDTH_CLASSES.top} border-border px-2 py-3`}
    >
      <span className="text-sm text-muted-foreground">
        Page {pageIndex + 1} of {pageCount}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => table.previousPage()}
        disabled={!table.getCanPreviousPage()}
      >
        Previous
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => table.nextPage()}
        disabled={!table.getCanNextPage()}
      >
        Next
      </Button>
    </div>
  );
}
