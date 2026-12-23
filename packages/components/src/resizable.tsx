"use client";

import { cn } from "@anbase/ui";
import { GripVertical } from "lucide-react";
import { type ReactNode, useId } from "react";
import * as ResizablePrimitive from "react-resizable-panels";
import { DEFAULT_SPLIT_LIST_WIDTH, type SplitListWidth } from "./split-layout";

export type ResizablePanelGroupProps = ResizablePrimitive.GroupProps;
export type ResizablePanelProps = ResizablePrimitive.PanelProps;
export type ResizableHandleProps = ResizablePrimitive.SeparatorProps & {
  withHandle?: boolean;
};

export function ResizablePanelGroup({
  className,
  ...props
}: ResizablePanelGroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn(
        "flex h-full w-full aria-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}
    />
  );
}

export function ResizablePanel(props: ResizablePanelProps) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />;
}

export function ResizableHandle({
  withHandle,
  className,
  ...props
}: ResizableHandleProps) {
  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      className={cn(
        "relative flex w-px items-center justify-center bg-border after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:left-0 aria-[orientation=horizontal]:after:h-1 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2 [&[aria-orientation=horizontal]>div]:rotate-90",
        className,
      )}
      {...props}
    >
      {withHandle && (
        <div className="z-10 flex h-4 w-3 items-center justify-center rounded-xs border bg-border">
          <GripVertical className="size-2.5" />
        </div>
      )}
    </ResizablePrimitive.Separator>
  );
}

export const RESIZABLE_SPLIT_ORIENTATIONS = ["horizontal", "vertical"] as const;
export type ResizableSplitOrientation =
  (typeof RESIZABLE_SPLIT_ORIENTATIONS)[number];

export const RESIZABLE_SPLIT_LIST_PERCENT: Record<SplitListWidth, number> = {
  sm: 25,
  md: 33,
  lg: 50,
};

const DEFAULT_ORIENTATION: ResizableSplitOrientation = "horizontal";
const DEFAULT_LIST_MIN_SIZE = "15%";
const DEFAULT_DETAIL_MIN_SIZE = "30%";
const FULL_PERCENT = 100;

type PanelSize = ResizablePanelProps["minSize"];

export interface ResizableSplitLayoutProps {
  list: ReactNode;
  detail: ReactNode;
  /** Group id; the panels are `${id}-list` and `${id}-detail`, the keys of a saved layout. Defaults to a `useId()` value. */
  id?: string;
  /** Wins over `listWidth` and `listDefaultPercent`, e.g. a layout restored from storage. */
  defaultLayout?: ResizablePanelGroupProps["defaultLayout"];
  onLayoutChanged?: ResizablePanelGroupProps["onLayoutChanged"];
  listWidth?: SplitListWidth;
  listDefaultPercent?: number;
  listMinSize?: PanelSize;
  listMaxSize?: PanelSize;
  detailMinSize?: PanelSize;
  detailMaxSize?: PanelSize;
  withHandle?: boolean;
  orientation?: ResizableSplitOrientation;
  className?: string;
  listClassName?: string;
  detailClassName?: string;
  handleClassName?: string;
}

/**
 * Min/max sizes follow react-resizable-panels: a bare number is pixels, a
 * unitless or `%` string is a percentage.
 */
export function ResizableSplitLayout({
  list,
  detail,
  id,
  defaultLayout,
  onLayoutChanged,
  listWidth = DEFAULT_SPLIT_LIST_WIDTH,
  listDefaultPercent,
  listMinSize = DEFAULT_LIST_MIN_SIZE,
  listMaxSize,
  detailMinSize = DEFAULT_DETAIL_MIN_SIZE,
  detailMaxSize,
  withHandle = false,
  orientation = DEFAULT_ORIENTATION,
  className,
  listClassName,
  detailClassName,
  handleClassName,
}: ResizableSplitLayoutProps) {
  const generatedId = useId();
  const groupId = id ?? generatedId;
  const listId = `${groupId}-list`;
  const detailId = `${groupId}-detail`;
  const listPercent =
    listDefaultPercent ?? RESIZABLE_SPLIT_LIST_PERCENT[listWidth];
  const sizedLayout = {
    [listId]: listPercent,
    [detailId]: FULL_PERCENT - listPercent,
  };
  return (
    <ResizablePanelGroup
      data-slot="resizable-split-layout"
      id={id}
      orientation={orientation}
      defaultLayout={defaultLayout ?? sizedLayout}
      onLayoutChanged={onLayoutChanged}
      className={cn("min-h-0 min-w-0 flex-1", className)}
    >
      <ResizablePanel
        id={listId}
        data-slot="resizable-split-layout-list"
        minSize={listMinSize}
        maxSize={listMaxSize}
        className={cn("flex min-h-0 min-w-0 flex-col bg-card", listClassName)}
      >
        {list}
      </ResizablePanel>
      <ResizableHandle withHandle={withHandle} className={handleClassName} />
      <ResizablePanel
        id={detailId}
        data-slot="resizable-split-layout-detail"
        minSize={detailMinSize}
        maxSize={detailMaxSize}
        className={cn("flex min-h-0 min-w-0 flex-col", detailClassName)}
      >
        {detail}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
