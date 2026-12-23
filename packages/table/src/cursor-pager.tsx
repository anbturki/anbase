"use client";

import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@anbase/components";
import { BORDER_WIDTH_CLASSES } from "@anbase/ui";
import { ChevronLeft, ChevronRight } from "lucide-react";

export interface CursorPagerProps {
  rangeStart: number;
  rangeEnd: number;
  /** Total within the current filter scope, for "1-30 of 248". Omit when no faithful count is available. */
  total?: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  onPrevious: () => void;
  onNext: () => void;
  /** Pass both `pageSize` and `pageSizeOptions` to render the per-page size selector. */
  pageSize?: number;
  pageSizeOptions?: readonly number[];
  onPageSizeChange?: (size: number) => void;
  prevLabel?: string;
  nextLabel?: string;
}

const DEFAULT_PREV_LABEL = "Previous page";
const DEFAULT_NEXT_LABEL = "Next page";

/**
 * Separate from `DataTable`'s offset-based pagination footer - a keyset
 * cursor structurally has no knowable total page count, so a shared
 * prev/next interface would force one shape to fake the other's capability.
 */
export function CursorPager({
  rangeStart,
  rangeEnd,
  total,
  hasPreviousPage,
  hasNextPage,
  onPrevious,
  onNext,
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
  prevLabel = DEFAULT_PREV_LABEL,
  nextLabel = DEFAULT_NEXT_LABEL,
}: CursorPagerProps) {
  if (rangeEnd === 0) {
    return null;
  }

  return (
    <div
      className={`flex items-center justify-end gap-3 ${BORDER_WIDTH_CLASSES.top} border-border px-2 py-3`}
    >
      <span className="text-sm text-muted-foreground">
        {rangeStart}-{rangeEnd}
        {total !== undefined ? ` of ${total.toLocaleString()}` : null}
      </span>
      {pageSize !== undefined && pageSizeOptions && onPageSizeChange ? (
        <Select
          value={String(pageSize)}
          onValueChange={(value) => onPageSizeChange(Number(value))}
        >
          <SelectTrigger
            size="sm"
            aria-label="Rows per page"
            className="w-auto"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {pageSizeOptions.map((size) => (
              <SelectItem key={size} value={String(size)}>
                {size} / page
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <div className="flex gap-1">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={prevLabel}
          disabled={!hasPreviousPage}
          onClick={onPrevious}
        >
          <ChevronLeft />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={nextLabel}
          disabled={!hasNextPage}
          onClick={onNext}
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
