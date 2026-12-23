"use client";

import { BORDER_WIDTH_CLASSES, cn } from "@anbase/ui";
import { PanelLeft } from "lucide-react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { useContext } from "react";
import { Button } from "./button";
import { SheetContent, SheetRoot, SheetTitle } from "./sheet";
import {
  SIDEBAR_COLLAPSIBLE,
  SIDEBAR_RAIL_LABEL,
  SIDEBAR_STATE,
  SIDEBAR_VARIANT,
  type SidebarCollapsible,
  type SidebarRailLabel,
  type SidebarVariant,
} from "./sidebar-constants";
import { SidebarContext, useSidebar } from "./sidebar-context";
import { useSidebarContextValue } from "./use-sidebar-context-value";

export { useSidebar } from "./sidebar-context";
export {
  SidebarMenuButton,
  type SidebarMenuButtonProps,
} from "./sidebar-menu-button";

export type SidebarProviderProps = HTMLAttributes<HTMLDivElement> & {
  /**
   * The collapse state to render on first paint. The provider persists changes
   * to `SIDEBAR_COOKIE_NAME` but deliberately never reads that cookie back:
   * doing so on the client renders the default first and corrects it after
   * mount, which is a visible flash on every reload for anyone who has
   * collapsed the sidebar. Read the cookie server-side and pass the resolved
   * value here instead.
   */
  defaultOpen?: boolean;
  /**
   * Controls the desktop collapse state. With it set the provider no longer
   * writes the cookie: whoever owns the state owns persisting it. `open={false}`
   * without `onOpenChange` locks a rail-only shell; the mobile Sheet keeps its
   * own `openMobile` either way.
   */
  open?: boolean;
  /** Called when the desktop state would change, controlled or not; never for a no-op. */
  onOpenChange?: (open: boolean) => void;
  /**
   * Same reasoning as `defaultOpen`, one level up: not which state the
   * sidebar is in, but which component it is. `isMobile` comes from a media
   * query, unknown during SSR, so `Sidebar` always renders its desktop shape
   * (the rail or panel) first and swaps to the `Sheet` after mount on a phone.
   * Pass a value derived from the request's `user-agent`, or a cookie the
   * client wrote on a previous visit, to settle it on the first paint.
   */
  defaultIsMobile?: boolean;
  /**
   * What collapsing does. `offcanvas` removes the sidebar entirely, which
   * leaves no way back from inside it - pair it with a `SidebarTrigger` in
   * your own chrome. `icon` keeps a rail of icons that stays reachable.
   *
   * Set here rather than on `Sidebar` because descendants have to react to it:
   * a menu button hides its label on the rail and a group drops its padding.
   * One place to set it, one place to read it.
   */
  collapsible?: SidebarCollapsible;
  /**
   * `inset` drops the sidebar's own divider and raises `SidebarInset` into a
   * panel, whose edge then separates the two.
   */
  variant?: SidebarVariant;
  /**
   * What a `SidebarMenuButton` does with its label on the icon rail: `hidden`
   * keeps only the icon (the label stays readable to screen readers), `below`
   * stacks the icon over a small label. A button's own `railLabel` wins.
   */
  railLabel?: SidebarRailLabel;
};

export function SidebarProvider({
  defaultOpen = true,
  open,
  onOpenChange,
  defaultIsMobile,
  collapsible = SIDEBAR_COLLAPSIBLE.offcanvas,
  variant = SIDEBAR_VARIANT.sidebar,
  railLabel = SIDEBAR_RAIL_LABEL.hidden,
  className,
  children,
  ...props
}: SidebarProviderProps) {
  const value = useSidebarContextValue({
    defaultOpen,
    open,
    onOpenChange,
    defaultIsMobile,
    collapsible,
    variant,
    railLabel,
  });

  return (
    <SidebarContext.Provider value={value}>
      <div
        className={cn(
          "flex h-full w-full",
          variant === SIDEBAR_VARIANT.inset && "bg-sidebar",
          className,
        )}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  );
}

export type SidebarProps = HTMLAttributes<HTMLDivElement>;

/**
 * Written as whole literals rather than composed, because Tailwind only
 * generates candidates it finds verbatim in file text.
 */
const COLLAPSED_WIDTH_CLASSES = {
  expanded: "w-(--sidebar-width)",
  offcanvas: "w-0",
  icon: "w-(--sidebar-width-icon)",
  none: "w-(--sidebar-width)",
} as const;

/** Beside a raised inset panel the divider is off unless its token is set. */
const SIDEBAR_DIVIDER_CLASSES: Record<SidebarVariant, string> = {
  sidebar: `${BORDER_WIDTH_CLASSES.right} border-sidebar-border`,
  inset:
    "border-r-(length:--sidebar-inset-divider-width) border-sidebar-border",
};

export function Sidebar({ className, children, ...props }: SidebarProps) {
  const { openMobile, setOpenMobile, isMobile, state, collapsible, variant } =
    useSidebar();

  if (isMobile) {
    return (
      <SheetRoot open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          side="left"
          className={cn("w-3/4 p-0 sm:max-w-xs", className)}
        >
          <SheetTitle className="sr-only">Sidebar</SheetTitle>
          {children}
        </SheetContent>
      </SheetRoot>
    );
  }

  return (
    <div
      data-slot="sidebar"
      data-state={state}
      data-collapsible={collapsible}
      data-variant={variant}
      className={cn(
        "group/sidebar flex h-full flex-col overflow-hidden bg-sidebar text-sidebar-foreground transition-[width] duration-200",
        SIDEBAR_DIVIDER_CLASSES[variant],
        COLLAPSED_WIDTH_CLASSES[
          state === "expanded" ? "expanded" : collapsible
        ],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export type SidebarInsetProps = HTMLAttributes<HTMLElement> & {
  /** Keep the raised panel on mobile too, where it is full-bleed by default. */
  raiseOnMobile?: boolean;
};

/**
 * Logical margins, so the side next to the sidebar (`--sidebar-inset-start-gap`,
 * 0 by default) follows `dir="rtl"`. Overflow other than visible clips
 * children to the rounded corners; `auto` keeps content taller than the panel
 * reachable.
 */
const INSET_RAISED_CLASSES =
  "min-h-0 min-w-0 overflow-auto my-(--sidebar-inset-gap) me-(--sidebar-inset-gap) ms-(--sidebar-inset-start-gap) rounded-(--sidebar-inset-radius) shadow-(--sidebar-inset-shadow) ring-(length:--sidebar-inset-ring-width) ring-(--sidebar-inset-ring-color) border-(length:--sidebar-inset-border-width) border-(--sidebar-inset-border-color)";
const INSET_DETACHED_CLASS = "ms-(--sidebar-inset-gap)";

/**
 * The `<main>` beside the sidebar. Under `variant="inset"` on desktop it is a
 * raised panel read off the `--sidebar-inset-*` tokens; on mobile (unless
 * `raiseOnMobile`), and outside a provider, it stays full-bleed.
 */
export function SidebarInset({
  className,
  raiseOnMobile = false,
  ...props
}: SidebarInsetProps) {
  const sidebar = useContext(SidebarContext);
  const shownAsPanel = raiseOnMobile || !sidebar?.isMobile;
  const raised = sidebar?.variant === SIDEBAR_VARIANT.inset && shownAsPanel;
  const sidebarHasNoWidth =
    sidebar?.state === SIDEBAR_STATE.collapsed &&
    sidebar.collapsible === SIDEBAR_COLLAPSIBLE.offcanvas;

  return (
    <main
      data-slot="sidebar-inset"
      data-variant={sidebar?.variant}
      className={cn(
        "relative flex w-full flex-1 flex-col bg-background",
        raised && INSET_RAISED_CLASSES,
        raised && sidebarHasNoWidth && INSET_DETACHED_CLASS,
        className,
      )}
      {...props}
    />
  );
}

export type SidebarTriggerProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function SidebarTrigger({
  className,
  onClick,
  ...props
}: SidebarTriggerProps) {
  const { toggle } = useSidebar();

  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn("h-7 w-7", className)}
      onClick={(event) => {
        onClick?.(event);
        toggle();
      }}
      {...props}
    >
      <PanelLeft className="h-4 w-4" />
      <span className="sr-only">Toggle sidebar</span>
    </Button>
  );
}

export type SidebarContentProps = HTMLAttributes<HTMLDivElement>;

/**
 * The rail clips sideways instead of scrolling: a `SidebarGroupLabel` only
 * fades there, so its text still overflows the rail column and would give an
 * `overflow-auto` container a horizontal scrollbar. Clipping at this box, not
 * the label's, keeps the collapse transition exactly as it was.
 */
const CONTENT_OVERFLOW_CLASSES = {
  panel: "overflow-auto",
  rail: "overflow-x-hidden overflow-y-auto",
} as const;

export function SidebarContent({ className, ...props }: SidebarContentProps) {
  const isIconRail = useContext(SidebarContext)?.isIconRail === true;
  return (
    <div
      className={cn(
        "flex flex-1 flex-col gap-(--sidebar-gap) p-(--sidebar-padding)",
        CONTENT_OVERFLOW_CLASSES[isIconRail ? "rail" : "panel"],
        className,
      )}
      {...props}
    />
  );
}

export type SidebarHeaderProps = HTMLAttributes<HTMLDivElement>;

export function SidebarHeader({ className, ...props }: SidebarHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-(--sidebar-gap) p-(--sidebar-padding)",
        className,
      )}
      {...props}
    />
  );
}

export type SidebarFooterProps = HTMLAttributes<HTMLDivElement>;

export function SidebarFooter({ className, ...props }: SidebarFooterProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-(--sidebar-gap) p-(--sidebar-padding)",
        className,
      )}
      {...props}
    />
  );
}

export type SidebarGroupProps = HTMLAttributes<HTMLDivElement>;

export function SidebarGroup({ className, ...props }: SidebarGroupProps) {
  const { isIconRail } = useSidebar();
  return (
    <div
      className={cn(
        "flex w-full min-w-0 flex-col gap-1 p-(--sidebar-padding)",
        isIconRail && "px-0",
        className,
      )}
      {...props}
    />
  );
}

export type SidebarGroupLabelProps = HTMLAttributes<HTMLDivElement>;

export function SidebarGroupLabel({
  className,
  ...props
}: SidebarGroupLabelProps) {
  const { isIconRail } = useSidebar();
  return (
    <div
      data-slot="sidebar-group-label"
      className={cn(
        "flex h-8 shrink-0 items-center rounded-md px-4 text-xs font-medium text-sidebar-foreground/70 transition-[margin,opacity] duration-200 ease-linear",
        isIconRail && "-mt-8 opacity-0",
        className,
      )}
      {...props}
    />
  );
}

export type SidebarGroupContentProps = HTMLAttributes<HTMLDivElement>;

export function SidebarGroupContent({
  className,
  ...props
}: SidebarGroupContentProps) {
  return (
    <div
      data-slot="sidebar-group-content"
      className={cn("w-full text-sm", className)}
      {...props}
    />
  );
}

export type SidebarMenuProps = HTMLAttributes<HTMLUListElement>;

export function SidebarMenu({ className, ...props }: SidebarMenuProps) {
  return (
    <ul
      className={cn("flex w-full min-w-0 flex-col gap-1", className)}
      {...props}
    />
  );
}

export type SidebarMenuItemProps = HTMLAttributes<HTMLLIElement>;

export function SidebarMenuItem({ className, ...props }: SidebarMenuItemProps) {
  return <li className={cn("relative", className)} {...props} />;
}
