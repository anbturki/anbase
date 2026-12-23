"use client";

import {
  TabsContent as TabsContentPrimitive,
  type TabsContentProps,
  TabsList as TabsListPrimitive,
  type TabsListProps as TabsListPrimitiveProps,
  TabsRoot,
  TabsTrigger as TabsTriggerPrimitive,
  type TabsTriggerProps as TabsTriggerPrimitiveProps,
} from "@anbase/primitives";
import {
  BORDER_WIDTH_CLASSES,
  cn,
  DISABLED_OPACITY_CLASSES,
  FOCUS_OUTLINE_CLASS,
  RING_WIDTH_CLASSES,
} from "@anbase/ui";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { createContext, forwardRef, useContext } from "react";
import {
  TAB_ICON_CLASSES,
  TAB_LOOKS,
  TABS_PILL_ACTIVE_CLASSES,
  TABS_PILL_ITEM_CLASSES,
  TABS_PILL_TRACK_CLASSES,
  type TabLook,
} from "./lib/tabs-classes";
import { type Rounded, roundedVariantMap } from "./lib/variants";

export { TabsRoot as Tabs };

/**
 * `line` and `pill` are the looks shared with `SectionTabs` (`TAB_LOOKS`).
 * `default` is a deprecated alias of `pill`, kept so existing call sites and
 * the `TABS_VARIANTS[0]` index keep working; write `pill` instead.
 */
export const TABS_VARIANTS = ["default", ...TAB_LOOKS] as const;
export type TabsVariant = (typeof TABS_VARIANTS)[number];

const [DEPRECATED_PILL_ALIAS, LINE_LOOK, PILL_LOOK] = TABS_VARIANTS;

const TABS_VARIANT_LOOKS: Record<TabsVariant, TabLook> = {
  [DEPRECATED_PILL_ALIAS]: PILL_LOOK,
  [LINE_LOOK]: LINE_LOOK,
  [PILL_LOOK]: PILL_LOOK,
};

interface TabsListStyle {
  variant: TabsVariant;
  rounded?: Rounded;
}

const TabsVariantContext = createContext<TabsListStyle>({
  variant: PILL_LOOK,
});

const ROUNDED_CLASSES = roundedVariantMap();

const TABS_LIST_LOOK_CLASSES: Record<TabLook, string> = {
  pill: `inline-flex items-center justify-center ${TABS_PILL_TRACK_CLASSES}`,
  line: `inline-flex items-center justify-start gap-[var(--tabs-line-gap,calc(var(--spacing)*2))] ${BORDER_WIDTH_CLASSES.bottom} border-border bg-transparent text-muted-foreground`,
};

const TABS_TRIGGER_LOOK_CLASSES: Record<TabLook, string> = {
  pill: `${TABS_PILL_ITEM_CLASSES} ${TABS_PILL_ACTIVE_CLASSES.state}`,
  line: "-mb-px rounded-none border-b-2 border-transparent bg-transparent px-[var(--tabs-line-padding-x,calc(var(--spacing)*3))] py-[var(--tabs-line-padding-y,calc(var(--spacing)*2))] hover:text-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground",
};

export type TabsListProps = TabsListPrimitiveProps & {
  variant?: TabsVariant;
  rounded?: Rounded;
};
export type TabsTriggerProps = TabsTriggerPrimitiveProps & {
  variant?: TabsVariant;
  rounded?: Rounded;
};

export const TabsList: ForwardRefExoticComponent<
  TabsListProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, TabsListProps>(
  ({ className, variant = PILL_LOOK, rounded, ...props }, ref) => (
    <TabsVariantContext.Provider value={{ variant, rounded }}>
      <TabsListPrimitive
        ref={ref}
        className={cn(
          TABS_LIST_LOOK_CLASSES[TABS_VARIANT_LOOKS[variant]],
          rounded && ROUNDED_CLASSES[rounded],
          className,
        )}
        {...props}
      />
    </TabsVariantContext.Provider>
  ),
);
TabsList.displayName = "TabsList";

export const TabsTrigger: ForwardRefExoticComponent<
  TabsTriggerProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, TabsTriggerProps>(
  ({ className, variant, rounded, ...props }, ref) => {
    const list = useContext(TabsVariantContext);
    const resolved = variant ?? list.variant;
    const inheritedRounded = rounded ?? list.rounded;
    return (
      <TabsTriggerPrimitive
        ref={ref}
        className={cn(
          `inline-flex items-center justify-center ${TAB_ICON_CLASSES} whitespace-nowrap text-sm font-medium transition-all ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_OUTLINE_CLASS} disabled:pointer-events-none ${DISABLED_OPACITY_CLASSES.disabled}`,
          TABS_TRIGGER_LOOK_CLASSES[TABS_VARIANT_LOOKS[resolved]],
          inheritedRounded && ROUNDED_CLASSES[inheritedRounded],
          className,
        )}
        {...props}
      />
    );
  },
);
TabsTrigger.displayName = "TabsTrigger";

export const TabsContent: ForwardRefExoticComponent<
  TabsContentProps & RefAttributes<HTMLDivElement>
> = forwardRef<HTMLDivElement, TabsContentProps>(
  ({ className, ...props }, ref) => (
    <TabsContentPrimitive
      ref={ref}
      className={cn(
        `mt-2 ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_OUTLINE_CLASS}`,
        className,
      )}
      {...props}
    />
  ),
);
TabsContent.displayName = "TabsContent";
