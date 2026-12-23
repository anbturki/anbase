/**
 * Shared by `Tabs` and `SectionTabs` so in-page tabs and route tabs read the
 * same tokens and cannot drift into two looks.
 */

/**
 * The two tab looks, one vocabulary for `Tabs` and `SectionTabs`. `pill` is
 * the same raised pill on the `--tabs-*` track in both. `line` marks the
 * active tab with an underline in both, but the chrome differs by role:
 * `Tabs` draws a hairline under the list and a foreground underline, while
 * `SectionTabs` is a route sub-nav bar (`--section-tabs-*`) with an accent
 * underline, so it reads as page chrome rather than in-content tabs.
 */
export const TAB_LOOKS = ["line", "pill"] as const;
export type TabLook = (typeof TAB_LOOKS)[number];

/*
 * --tabs-gap and --tabs-icon-size are read with a fallback instead of being
 * declared per density block: a density redeclaration would shadow a :root
 * override inside SectionTabs' compact subtree.
 */
export const TAB_ICON_CLASSES =
  "gap-[var(--tabs-gap,var(--control-gap))] [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[var(--tabs-icon-size,var(--control-icon-sm))]";

export const TABS_PILL_TRACK_CLASSES =
  "h-(--tabs-list-height) rounded-lg bg-(--tabs-list-bg) p-(--tabs-list-padding) text-muted-foreground";

export const TABS_PILL_ITEM_CLASSES =
  "rounded-md px-(--tabs-trigger-padding-x) py-(--tabs-trigger-padding-y)";

/**
 * The raised active pill, spelled out per selector because Tailwind only emits
 * class names it sees verbatim: `current` for a tab rendered active
 * (SectionTabs' current route), `state` for a Radix trigger.
 */
export const TABS_PILL_ACTIVE_CLASSES = {
  current:
    "bg-(--tabs-active-bg) text-foreground shadow-(--tabs-active-shadow)",
  state:
    "data-[state=active]:bg-(--tabs-active-bg) data-[state=active]:text-foreground data-[state=active]:shadow-(--tabs-active-shadow)",
} as const;
